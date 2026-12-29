import { migrateLedger } from '@/services/database/ledgerMigration';
import { SCHEMAS } from '@/services/database/schemas';
import { TransactionQueries, type Transaction } from '@/services/database/schemas/Transaction';
import { undoImport, readActivity, validateEntry, type Entry } from '@/services/business/ledger';
import { reviewItems } from '@/services/business/inbox';
import { WebDatabase } from '@/services/database/web/WebDatabase';
import { TransactionRepository } from '@/services/database/repositories/TransactionRepository';
import { TransactionsApi } from '@/web/api/endpoints';
import type { QueryExecutor } from '@/services/database/types';
import { databaseService } from '@/services/database/DatabaseService';

jest.mock('@/web/api/ApiClient', () => ({ getApiClient: () => ({}) }));
const sqlite = process.getBuiltinModule?.('node:sqlite') as typeof import('node:sqlite') | undefined;
const entry: Entry = {
  type: 'transfer', name: '取现', description: null, amount: 500, fee: 1.5, categoryId: null,
  budgetId: null, accountId: 2, toAccountId: 1, date: '2026-02-28 12:30:00', paymentMethod: '银行卡',
};

it('requires two different accounts and excludes transfer principal in Web Mode', async () => {
  expect(() => validateEntry({ ...entry, accountId: 1 })).toThrow();
  expect(() => validateEntry({ ...entry, categoryId: 1 })).toThrow();
  expect(() => validateEntry({ ...entry, fee: -1 })).toThrow();
  const row = { ...entry, id: 9, createdAt: '', updatedAt: '' };
  const save = jest.spyOn(TransactionsApi, 'create').mockResolvedValue(row);
  jest.spyOn(TransactionsApi, 'list').mockResolvedValue([row]);
  const repository = new TransactionRepository(new WebDatabase());
  await repository.create(entry);
  expect(save).toHaveBeenCalledWith(expect.objectContaining(entry));
  expect(await repository.getTotalExpense()).toBe(1.5);
  expect(await repository.getTotalIncome()).toBe(0);
  expect(await repository.findByAccountId(1)).toEqual([row]);
  jest.restoreAllMocks();
});

it('keeps concurrent writes outside a rolled-back transaction and reports only committed changes', async () => {
  const commands: string[] = [];
  const handle = {
    execAsync: async (sql: string) => commands.push(sql),
    runAsync: async (sql: string) => { commands.push(sql); return { changes: 1 }; },
    closeAsync: jest.fn(),
  };
  databaseService.initialize(handle);
  const events: string[] = [];
  databaseService.on('transaction_updated', () => events.push(commands[commands.length - 1]));
  const save = databaseService.transaction(async tx => {
    await tx.executeQuery('UPDATE transactions SET amount=42');
    throw new Error('cancelled');
  });
  const separate = databaseService.executeQuery('DELETE FROM transactions WHERE id=1');
  await expect(save).rejects.toThrow('cancelled');
  await separate;
  expect(commands).toEqual(['BEGIN IMMEDIATE', 'UPDATE transactions SET amount=42', 'ROLLBACK',
    'DELETE FROM transactions WHERE id=1']);
  await databaseService.executeTransaction([{ query: 'UPDATE transactions SET amount=43' }]);
  expect(events).toEqual(['DELETE FROM transactions WHERE id=1', 'COMMIT']);
  await databaseService.close();
});

it('checks short-month reminders and flags repeated purchases without removing them', () => {
  const prefs = { merchantRules: [], reminders: [{ name: '房租', day: 31, type: 'expense' as const }] };
  const rent = { ...entry, name: '房租', type: 'expense' } as Transaction;
  const lastDay = new Date(2026, 1, 28);
  expect(reviewItems([], prefs, 2026, 2, new Date(2026, 1, 27)).reminders).toHaveLength(0);
  expect(reviewItems([], prefs, 2026, 2, lastDay).reminders).toHaveLength(1);
  expect(reviewItems([rent, rent], prefs, 2026, 2, lastDay)).toEqual({
    duplicates: [[rent, rent]], unplanned: 2, reminders: [],
  });
});

(sqlite ? describe : describe.skip)('v6 in-memory SQLite upgrade', () => {
  let db: import('node:sqlite').DatabaseSync;
  let adapter: QueryExecutor & Parameters<typeof migrateLedger>[0];
  beforeEach(() => {
    db = new sqlite!.DatabaseSync(':memory:');
    adapter = {
      execAsync: async sql => db.exec(sql),
      getAllAsync: async <T>(sql: string) => db.prepare(sql).all() as T[],
      executeQuery: async <T>(sql: string, args: any[] = []) => {
        const stmt = db.prepare(sql);
        const rows = sql.trim().startsWith('SELECT') ? stmt.all(...args) : null;
        const result = rows ? null : stmt.run(...args);
        return { rows: { _array: (rows ?? []) as T[], length: rows?.length ?? 0 },
          changes: Number(result?.changes), insertId: Number(result?.lastInsertRowid) };
      },
      transaction: async fn => fn(adapter),
    };
    db.exec(`CREATE TABLE schema_version(version INTEGER PRIMARY KEY);
      INSERT INTO schema_version VALUES(5);
      CREATE TABLE accounts(id INTEGER PRIMARY KEY, type TEXT, balance REAL);
      INSERT INTO accounts VALUES (1,'cash',0),(2,'bank',3500);
      CREATE TABLE account_monthly_balances(accountId, openingBalance, closingBalance);
      INSERT INTO account_monthly_balances VALUES (2,1000,0);
      CREATE TABLE budgets(id INTEGER PRIMARY KEY, categoryId INTEGER, amount REAL);
      INSERT INTO budgets VALUES (12,3,700);
      CREATE TABLE categories(id INTEGER PRIMARY KEY,type TEXT);
      INSERT INTO categories VALUES (3,'expense');
      CREATE TABLE transactions(id INTEGER PRIMARY KEY, name, description, amount, categoryId, budgetId, accountId, date, type, createdAt, updatedAt);
      INSERT INTO transactions VALUES(77,'早餐',NULL,20,3,12,2,'2024-02-29 10:00:00','expense','then','then');`);
  });
  afterEach(() => db.close());

  it('preserves historical fields, confirmed zero and original budgets; edits leave measurements intact', async () => {
    await migrateLedger(adapter);
    const repo = new TransactionRepository(adapter);
    expect(await repo.findById(77)).toMatchObject({ name: '早餐', date: '2024-02-29 10:00:00', updatedAt: 'then',
      paymentMethod: null, source: 'legacy', budgetId: 12, accountId: 2 });
    await repo.update(77, { amount: 23 });
    expect(db.prepare('SELECT * FROM accounts WHERE id=2').get()).toMatchObject({ trackingEnabled: 1, balance: 3500 });
    expect(db.prepare('SELECT * FROM account_monthly_balances').get()).toMatchObject({ closingBalance: 0, closingConfirmed: 1 });
    db.exec('UPDATE budgets SET amount=900; INSERT INTO budgets(id,categoryId,amount) VALUES(13,3,100)');
    expect(db.prepare('SELECT originalAmount FROM budgets').all()).toEqual([{originalAmount:700},{originalAmount:100}]);
    expect(db.prepare('SELECT oldAmount,newAmount FROM budget_revisions').all()).toEqual([
      {oldAmount:700,newAmount:900},{oldAmount:null,newAmount:100},
    ]);
    expect(await repo.getTotalExpense()).toBe(23);
    await repo.create(entry);
    expect(await repo.getTotalExpense()).toBe(24.5);
    await expect(repo.create({ ...entry, toAccountId: 2 })).rejects.toThrow();
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('rolls back DDL and version if migration fails', async () => {
    db.exec('CREATE TABLE ledger_activity(dummy)');
    await expect(migrateLedger(adapter)).rejects.toThrow();
    expect(db.prepare('SELECT * FROM schema_version').all()).toEqual([{version:5}]);
    expect(db.prepare('SELECT * FROM transactions').get()).toMatchObject({ id:77 });
    expect(() => db.prepare('SELECT originalAmount FROM budgets')).toThrow();
  });

  it('protects accounts with manually recorded balances even without linked transactions', async () => {
    await migrateLedger(adapter);
    db.exec('DELETE FROM transactions');
    expect(() => db.exec('DELETE FROM accounts WHERE id=2')).toThrow(/历史余额/);
    db.exec('DELETE FROM accounts WHERE id=1');
    expect(db.prepare('SELECT id FROM accounts').all()).toEqual([{ id: 2 }]);
  });

  it('deduplicates retries and atomically undoes only complete unedited imports', async () => {
    await migrateLedger(adapter);
    const repo = new TransactionRepository(adapter);
    const row = { ...entry, source: 'image', batchId: 'first', externalId: 'a' };
    await repo.create(row);
    await expect(repo.create(row)).rejects.toThrow();
    await repo.create({ ...row, externalId: 'b' });
    await expect(undoImport(adapter, 'first', 1)).rejects.toThrow();
    await undoImport(adapter, 'first', 2);
    expect(await repo.count()).toBe(1);
    const saved = await repo.create({ ...row, batchId: 'next', externalId: 'c' });
    await repo.update(saved.id, { name: 'changed' });
    await expect(undoImport(adapter, 'next', 1)).rejects.toThrow();
    expect((await readActivity(adapter)).map(a => a.action)).toEqual(['UPDATE','INSERT','DELETE','DELETE','INSERT','INSERT']);
  });

  it('accepts fresh install schemas and unbudgeted purchases without a funding account', async () => {
    db.exec('DROP TABLE transactions; DROP TABLE accounts; DROP TABLE account_monthly_balances; DROP TABLE budgets;');
    db.exec([SCHEMAS.accounts, SCHEMAS.budgets, SCHEMAS.account_monthly_balances, TransactionQueries.CREATE_TABLE].join(';'));
    await migrateLedger(adapter);
    await new TransactionRepository(adapter).create({ ...entry, type: 'expense', fee: 0, accountId: null, toAccountId: null, categoryId: 3 });
  });
});
