import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { useBudgetService, BudgetLinkedError } from '@/services/business/BudgetService';
import { useBudgetDefaultService } from '@/services/business/BudgetDefaultService';
import { createBudgetAlertService } from '@/services/business/BudgetAlertService';
import type { DatabaseServiceType } from '@/services/database/DatabaseService';
import type { QueryExecutor } from '@/services/database/types';
import { migrateLedger } from '@/services/database/ledgerMigration';
import { SCHEMAS } from '@/services/database/schemas';
import { BudgetQueries } from '@/services/database/schemas/Budget';
import { budgetPeriod, budgetRange } from '@/utils/budgetDates';

const plan = {
  name: '餐饮', description: '备注', categoryId: 71, accountId: null, amount: 100,
  period: 'monthly' as const, isRegular: false, isBudgetExceeded: false,
  ...budgetPeriod(new Date(2024, 1, 29), 'monthly'),
};

it('assigns inclusive local dates across leap days, year boundaries and old rolling months', () => {
  expect(plan).toMatchObject({ startDate: '2024-02-01', endDate: '2024-02-29', month: '2024-02' });
  expect(budgetRange({ ...plan, startDate: '2024-02-14T12:00:00Z', endDate: '2024-03-14T12:00:00Z' }))
    .toEqual({ month: '2024-02', startDate: '2024-02-01', endDate: '2024-02-29' });
  const date = new Date(2024, 11, 31, 23, 59);
  expect(budgetPeriod(date, 'daily')).toEqual({ month: '2024-12', startDate: '2024-12-31', endDate: '2024-12-31' });
  expect(budgetPeriod(date, 'weekly')).toEqual({ month: '2024-12', startDate: '2024-12-31', endDate: '2025-01-06' });
  expect(budgetPeriod(date, 'yearly')).toEqual({ month: '2024-12', startDate: '2024-12-01', endDate: '2025-11-30' });
});

// Use Node's built-in SQLite when available. Metro/Expo still run on older Node releases.
const sqlite = process.getBuiltinModule?.('node:sqlite');
(sqlite ? describe : describe.skip)('SQLite budget records', () => {
  let db: DatabaseSync;
  let service: ReturnType<typeof useBudgetService>;
  let defaults: ReturnType<typeof useBudgetDefaultService>;
  let alerts: ReturnType<typeof createBudgetAlertService>;

  beforeEach(async () => {
    db = new sqlite.DatabaseSync(':memory:');
    db.exec(Object.values(SCHEMAS).join(';'));
    db.exec(`CREATE TABLE schema_version(version INTEGER);
      INSERT INTO categories(id, name, icon, type) VALUES (71, '餐饮', '', 'expense'), (1, '收入', '', 'income');`);
    const connection: QueryExecutor = {
      async executeQuery<T>(sql: string, params: SQLInputValue[] = []) {
        const statement = db.prepare(sql);
        if (/^\s*SELECT/i.test(sql)) {
          const rows = statement.all(...params) as T[];
          return { rows: { _array: rows, length: rows.length } };
        }
        const result = statement.run(...params);
        return { changes: Number(result.changes), insertId: Number(result.lastInsertRowid), rows: { _array: [], length: 0 } };
      },
      async transaction<T>(run: (tx: QueryExecutor) => Promise<T>) { return run(connection); },
    };
    const database = connection as DatabaseServiceType;
    service = useBudgetService(database);
    defaults = useBudgetDefaultService(database);
    alerts = createBudgetAlertService(database);
    // This row predates history. The migration should initialize its baseline
    // without inventing a creation event.
    await service.createBudget({ ...plan, name: '已有预算' });
    await migrateLedger({
      execAsync: async sql => db.exec(sql),
      getAllAsync: async <T>(sql: string) => db.prepare(sql).all() as T[],
    });
  });

  afterEach(() => db.close());

  it('preserves original amounts and records only real amount changes, newest first', async () => {
    expect((await service.getBudgetById(1))?.originalAmount).toBe(100);
    expect(await service.getBudgetRevisions(1)).toEqual([]);
    await service.updateBudget(1, { amount: 50 });
    expect(await service.getBudgetRevisions(1)).toMatchObject([{ oldAmount: 100, newAmount: 50 }]);

    const { id, originalAmount } = await service.createBudget({ ...plan, originalAmount: 999 });
    expect(originalAmount).toBe(100);
    await service.updateBudget(id, { name: '新名称', description: null, originalAmount: 555 });
    await service.updateBudget(id, { amount: 100 });
    await service.updateBudget(id, { amount: 125 });
    await service.updateBudget(id, { amount: 100 });
    expect(await service.getBudgetRevisions(id)).toMatchObject([
      { oldAmount: 125, newAmount: 100 },
      { oldAmount: 100, newAmount: 125 },
      { oldAmount: null, newAmount: 100 },
    ]);
    expect(await service.getBudgetById(id)).toMatchObject({ originalAmount: 100, name: '新名称', description: null });
  });

  it('keeps linked transactions safe and uses exact dates, direction and cents in spending and health', async () => {
    const income = await service.createBudget({ ...plan, categoryId: 1, name: '工资' });
    const empty = await service.createBudget(plan);
    const add = db.prepare(`INSERT INTO transactions(name, categoryId, budgetId, type, amount, date)
      VALUES ('交易', ?, ?, ?, ?, ?)`);
    add.run(71, 1, 'expense', 500, '2024-01-31 23:59:59');
    add.run(71, 1, 'expense', 80.1, new Date(2024, 1, 1).toISOString());
    add.run(71, 1, 'expense', 0.2, '2024-02-29 23:59:59');
    add.run(71, 1, 'expense', 500, new Date(2024, 2, 1).toISOString());
    add.run(71, null, 'expense', 1000, '2024-02-15');
    add.run(1, income.id, 'income', 2000, '2024-02-15');
    expect(await service.getBudgetWithCategory(1)).toMatchObject({ spent: 80.3, isBudgetExceeded: false });
    expect(await service.getBudgetWithCategory(income.id)).toMatchObject({ spent: 2000, isBudgetExceeded: false });
    expect(await alerts.calculateBudgetHealth('2024-02')).toEqual({ total: 2, healthy: 1, warning: 1, exceeded: 0 });
    expect(await alerts.getAllBudgetAlerts()).toMatchObject([{ budgetId: 1, threshold: 80, currentSpending: 80.3 }]);
    await service.updateBudget(1, { amount: 70 });
    expect(await alerts.checkBudgetSpending(1)).toMatchObject({ isExceeded: true, threshold: 100 });
    await expect(service.updateBudget(1, { categoryId: 1 })).rejects.toBeInstanceOf(BudgetLinkedError);
    expect(await service.deleteBudget(1)).toBe(false);
    expect(db.prepare(BudgetQueries.DELETE).run(1).changes).toBe(0);
    expect(await service.deleteBudget(empty.id)).toBe(true);
    expect(db.prepare('SELECT COUNT(*) AS count FROM transactions').get()).toMatchObject({ count: 6 });
  });

  it('updates and removes the persisted default by ID, skipping existing plans', async () => {
    const expense = await defaults.updateDefault(71, 60);
    const income = await defaults.updateDefault(1, 1000);
    expect(expense.id).toBe(1);
    await defaults.updateDefault(1, 1200);
    expect((await defaults.getDefaultByCategoryId(71))?.amount).toBe(60);
    expect(await defaults.createMonthlyBudgetsFromDefaults(2024, 2)).toMatchObject([
      { categoryId: 1, amount: 1200, originalAmount: 1200, endDate: '2024-02-29' },
    ]);
    expect(await defaults.createMonthlyBudgetsFromDefaults(2024, 2)).toEqual([]);
    await defaults.saveMonthlyDefaults([
      { categoryId: 1, id: income.id, amount: 0 },
      { categoryId: 71, id: expense.id, amount: 90 },
    ]);
    expect(await defaults.getAllDefaults()).toMatchObject([{ id: expense.id, categoryId: 71, amount: 90 }]);
    expect(await service.getBudgetsByMonth(2024, 2)).toHaveLength(2);
  });
});
