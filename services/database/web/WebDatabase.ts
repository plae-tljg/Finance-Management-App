import {
  ApiClient,
  ApiError,
  getApiClient,
} from '@/web/api/ApiClient';
import {
  AccountsApi,
  BudgetDefaultsApi,
  BudgetsApi,
  CategoriesApi,
  GoalsApi,
  AccountMonthlyBalancesApi,
  TransactionsApi,
  BudgetWithCategory,
  TransactionWithCategory,
} from '@/web/api/endpoints';
import type {
  DatabaseQueryResult,
  BalanceEdit,
  DefaultEdit,
  QueryExecutor,
} from '@/services/database/types';
import { expenseAmount, type Transaction } from '@/services/database/schemas/Transaction';
import { activityQuery, undoQuery } from '@/services/business/ledger';
import type { Budget } from '@/services/database/schemas/Budget';
import type { Category } from '@/services/database/schemas/Category';
import type { Account } from '@/services/database/schemas/Account';
import type { Goal } from '@/services/database/schemas/Goal';
import type { AccountMonthlyBalance } from '@/services/database/schemas/AccountMonthlyBalance';
import type { BudgetDefault } from '@/services/database/schemas/BudgetDefault';

export type DatabaseEvent =
  | 'transaction_updated'
  | 'budget_updated'
  | 'category_updated'
  | 'schema_updated';

interface SchemaSnapshot {
  tables: Record<string, string[]>;
}

const okResult = <T>(rows: T[]): DatabaseQueryResult<T> => ({
  rows: { _array: rows, length: rows.length },
});

const mutationResult = (
  changes: number,
  insertId?: number,
): DatabaseQueryResult<never> => ({
  rows: { _array: [], length: 0 },
  changes,
  insertId,
});

const toBoolInt = (v: unknown): 0 | 1 => (v ? 1 : 0);

const normalizeRow = (row: any): any => {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row ?? {})) {
    if (typeof value === 'boolean') {
      out[key] = value ? 1 : 0;
    } else {
      out[key] = value;
    }
  }
  return out;
};

const normalizeRows = (rows: any[]): any[] => rows.map(normalizeRow);

const paramToValue = (p: unknown): unknown => {
  if (p === undefined) return null;
  if (p === null) return null;
  if (typeof p === 'boolean') return p ? 1 : 0;
  return p;
};

class WebDatabase implements QueryExecutor {
  private static _instance: WebDatabase | null = null;
  private client: ApiClient;
  private listeners: Map<DatabaseEvent, Set<() => void>> = new Map();
  private schemaCache: SchemaSnapshot | null = null;
  private connected = true;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor(client: ApiClient = getApiClient()) {
    this.client = client;
  }

  static getInstance(): WebDatabase {
    if (!WebDatabase._instance) {
      WebDatabase._instance = new WebDatabase();
    }
    return WebDatabase._instance;
  }

  setClient(client: ApiClient) {
    this.client = client;
  }

  async connect(baseUrl?: string, token?: string): Promise<void> {
    if (baseUrl) this.client.setBaseUrl(baseUrl);
    if (token) this.client.setToken(token);
    await this.refreshSchema();
    this.connected = await this.client.ping();
    if (!this.connected) {
      throw new ApiError(
        `Unable to reach finance API at ${this.client.getBaseUrl()}`,
        0,
        null,
      );
    }
  }

  disconnect(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.schemaCache = null;
  }

  isConnected(): boolean {
    return this.connected;
  }

  // ---------------- Event API (matches DatabaseService) ----------------
  public on(event: DatabaseEvent, callback: () => void): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback);
    return () => {
      this.listeners.get(event)?.delete(callback);
    };
  }

  public emit(event: DatabaseEvent): void {
    this.listeners.get(event)?.forEach((cb) => {
      try {
        cb();
      } catch (err) {
        console.warn('WebDatabase listener error:', err);
      }
    });
  }

  // Compatibility with the native DatabaseService.initialize signature.
  public initialize(_db?: unknown): void {
    // No-op: WebDatabase talks to a remote REST API, no SQLite handle needed.
  }

  // Compatibility for executeTransaction / executeBatch from native service.
  async executeTransaction<T>(
    queries: Array<{ query: string; params?: any[] }>,
  ): Promise<T[]> {
    if (!queries.length) return [];
    throw new Error('Web 模式的多步写入需要使用服务端事务');
  }

  async executeBatch<T>(
    query: string,
    paramsList: any[][],
  ): Promise<DatabaseQueryResult<T>[]> {
    const out: DatabaseQueryResult<T>[] = [];
    for (const params of paramsList) {
      out.push(await this.executeQuery<T>(query, params));
    }
    return out;
  }

  // ---------------- Query executor ----------------
  async executeQuery<T = unknown>(
    query: string,
    params: unknown[] = [],
  ): Promise<DatabaseQueryResult<T>> {
    const trimmed = query.trim();
    const upper = trimmed.toUpperCase();

    if (upper.startsWith('BEGIN') || upper.startsWith('COMMIT') || upper.startsWith('ROLLBACK')) {
      throw new Error('Web 模式的多步写入需要使用服务端事务');
    }
    if (upper.startsWith('PRAGMA')) {
      return okResult([]);
    }
    if (upper.startsWith('CREATE TABLE') || upper.startsWith('CREATE INDEX')) {
      await this.refreshSchema();
      this.emit('schema_updated');
      return mutationResult(0);
    }
    if (upper.startsWith('DROP TABLE')) {
      await this.refreshSchema();
      this.emit('schema_updated');
      return mutationResult(0);
    }
    if (upper.startsWith('ALTER TABLE')) {
      await this.refreshSchema();
      this.emit('schema_updated');
      return mutationResult(0);
    }
    if (upper.startsWith('INSERT') || upper.startsWith('REPLACE')) {
      return this.handleInsert(trimmed, params);
    }
    if (upper.startsWith('UPDATE')) {
      return this.handleUpdate(trimmed, params);
    }
    if (upper.startsWith('DELETE')) {
      return this.handleDelete(trimmed, params);
    }
    if (upper.startsWith('SELECT')) {
      return this.handleSelect<T>(trimmed, params);
    }

    throw new Error(`WebDatabase: unsupported SQL: ${trimmed.slice(0, 80)}`);
  }

  async transaction<T>(_callback: (tx: QueryExecutor) => Promise<T>): Promise<T> {
    throw new Error('Web 模式的多步写入需要使用服务端事务');
  }

  async saveBalanceEdits(year: number, month: number, edits: BalanceEdit[]) {
    await this.client.post('/api/monthly-edits', { year, month, balances: edits });
  }

  async saveMonthlyDefaults(changes: DefaultEdit[]) {
    await this.client.post('/api/monthly-edits', { defaults: changes });
    this.emit('budget_updated');
  }

  // ---------------- Helpers ----------------
  async tableExists(tableName: string): Promise<boolean> {
    if (!this.schemaCache) await this.refreshSchema();
    return Boolean(this.schemaCache?.tables[tableName]);
  }

  async columnExists(tableName: string, columnName: string): Promise<boolean> {
    if (!this.schemaCache) await this.refreshSchema();
    const cols = this.schemaCache?.tables[tableName] ?? [];
    return cols.includes(columnName);
  }

  async getTableSchema(_tableName: string): Promise<string> {
    return '';
  }

  async reset(): Promise<void> {
    throw new Error('请在手机上管理账本和备份');
  }

  async close(): Promise<void> {
    this.disconnect();
    this.listeners.clear();
  }

  private async refreshSchema(): Promise<void> {
    try {
      const status = await this.client.get<{
        schemaVersion: number;
        tables: Record<string, string[]>;
      }>('/api/schema/status');
      this.schemaCache = { tables: status.tables ?? {} };
    } catch (err) {
      // Soft-fail; assume empty schema if backend unreachable.
      this.schemaCache = { tables: {} };
    }
  }

  // ---------------- Handlers ----------------
  private async handleInsert(
    sql: string,
    params: unknown[],
  ): Promise<DatabaseQueryResult<any>> {
    const values = params.map(paramToValue);
    const upper = sql.toUpperCase();

    if (upper.includes('INTO TRANSACTIONS')) {
      const created = await TransactionsApi.create(
        this.extractInsertValues(sql, params) as Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>);
      this.emit('transaction_updated');
      return mutationResult(1, created.id);
    }

    if (upper.includes('INTO CATEGORIES')) {
      const [name, icon, type, sortOrder, isDefault, isActive] = values as [
        string,
        string,
        'income' | 'expense',
        number,
        number | undefined,
        number | undefined,
      ];
      const created = await CategoriesApi.create({
        name,
        icon,
        type,
        sortOrder: sortOrder ?? 0,
        isDefault: Boolean(isDefault),
        isActive: isActive === undefined ? true : Boolean(isActive),
      });
      this.emit('category_updated');
      return mutationResult(1, created.id);
    }

    if (upper.includes('INTO BUDGETS')) {
      const fields = this.extractInsertValues(sql, params);
      const created = await BudgetsApi.create({
        name: fields.name as string,
        description: (fields.description as string | null | undefined) ?? null,
        categoryId: fields.categoryId as number,
        accountId: (fields.accountId as number | null | undefined) ?? null,
        amount: fields.amount as number,
        period: fields.period as string,
        startDate: fields.startDate as string,
        endDate: fields.endDate as string,
        // `month` is NOT NULL in the budgets table (no default). Derive
        // it from `startDate` if the form didn't supply one.
        month: (fields.month as string | undefined) ??
          (fields.startDate ? String(fields.startDate).slice(0, 7) : null),
        isRegular: Boolean(fields.isRegular),
        isBudgetExceeded: Boolean(fields.isBudgetExceeded),
      } as unknown as Omit<Budget, 'id' | 'createdAt' | 'updatedAt'>);
      this.emit('budget_updated');
      return mutationResult(1, created.id);
    }

    if (upper.includes('INTO BUDGET_DEFAULTS')) {
      const fields = this.extractInsertValues(sql, params);
      const created = await BudgetDefaultsApi.upsert(fields as Partial<BudgetDefault> & {
        categoryId: number;
      });
      this.emit('budget_updated');
      return mutationResult(1, created.id);
    }

    if (upper.includes('INTO ACCOUNTS')) {
      const fields = this.extractInsertValues(sql, params);
      const created = await AccountsApi.create(fields as Omit<Account, 'id' | 'createdAt' | 'updatedAt'>);
      return mutationResult(1, created.id);
    }

    if (upper.includes('INTO GOALS')) {
      const fields = this.extractInsertValues(sql, params);
      const created = await GoalsApi.create(fields as Omit<Goal, 'id' | 'createdAt' | 'updatedAt'>);
      return mutationResult(1, created.id);
    }

    if (upper.includes('INTO ACCOUNT_MONTHLY_BALANCES')) {
      const fields = this.extractInsertValues(sql, params);
      if (upper.includes('INSERT OR IGNORE')) {
        const result = await this.client.post<{id?: number; ignored?: boolean}>(
          '/api/account-monthly-balances', { ...fields, onlyIfMissing: true }
        );
        return mutationResult(result.ignored ? 0 : 1, result.id);
      }
      const created = await AccountMonthlyBalancesApi.upsert(
        fields as Omit<AccountMonthlyBalance, 'id' | 'createdAt' | 'updatedAt'> &
          Partial<Pick<AccountMonthlyBalance, 'id'>>,
      );
      return mutationResult(1, created.id);
    }

    if (upper.includes('INTO SCHEMA_VERSION')) {
      // No-op: server manages schema version.
      return mutationResult(1);
    }

    throw new Error(`WebDatabase: unsupported INSERT: ${sql.slice(0, 80)}`);
  }

  private extractInsertValues(sql: string, params: unknown[]): Record<string, unknown> {
    // Pull column list from the SQL: INSERT INTO <table> (col1, col2) VALUES (?, ?, ?)
    const m = sql.match(/INSERT\s+(?:OR\s+\w+\s+)?INTO\s+\w+\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i);
    if (!m) {
      // Best-effort: use params in order
      const obj: Record<string, unknown> = {};
      params.forEach((v, i) => (obj[`p${i}`] = paramToValue(v)));
      return obj;
    }
    const cols = m[1].split(',').map((c) => c.trim());
    const obj: Record<string, unknown> = {};
    cols.forEach((c, i) => {
      obj[c] = paramToValue(params[i]);
    });
    return obj;
  }

  private async handleUpdate(
    sql: string,
    params: unknown[],
  ): Promise<DatabaseQueryResult<any>> {
    const upper = sql.toUpperCase();
    const id = this.extractWhereId(sql, params);

    if (upper.includes('UPDATE TRANSACTIONS')) {
      const fields = this.extractSetClause(sql, params);
      const updated = await TransactionsApi.update(id, fields as Partial<Transaction>);
      this.emit('transaction_updated');
      return mutationResult(updated ? 1 : 0);
    }
    if (upper.includes('UPDATE CATEGORIES')) {
      const fields = this.extractSetClause(sql, params);
      const updated = await CategoriesApi.update(id, fields as Partial<Category>);
      this.emit('category_updated');
      return mutationResult(updated ? 1 : 0);
    }
    if (upper.includes('UPDATE BUDGET_DEFAULTS')) {
      const updated = await this.client.put(`/api/budget-defaults/${id}`, this.extractSetClause(sql, params));
      this.emit('budget_updated');
      return mutationResult(updated ? 1 : 0);
    }
    if (upper.includes('UPDATE BUDGETS')) {
      const fields = this.extractSetClause(sql, params);
      const updated = await BudgetsApi.update(id, fields as Partial<Budget>);
      this.emit('budget_updated');
      return mutationResult(updated ? 1 : 0);
    }
    if (upper.includes('UPDATE ACCOUNTS')) {
      const fields = this.extractSetClause(sql, params);
      const updated = await AccountsApi.update(id, fields as Partial<Account>);
      return mutationResult(updated ? 1 : 0);
    }
    if (upper.includes('UPDATE GOALS')) {
      const fields = this.extractSetClause(sql, params);
      const updated = await GoalsApi.update(id, fields as Partial<Goal>);
      return mutationResult(updated ? 1 : 0);
    }
    if (upper.includes('UPDATE ACCOUNT_MONTHLY_BALANCES')) {
      const fields = this.extractSetClause(sql, params);
      const updated = await this.client.put(`/api/account-monthly-balances/${id}`, fields);
      return mutationResult(updated ? 1 : 0);
    }

    throw new Error(`WebDatabase: unsupported UPDATE: ${sql.slice(0, 80)}`);
  }

  private extractSetClause(sql: string, params: unknown[]): Record<string, unknown> {
    const m = sql.match(/SET\s+([\s\S]+?)\s+WHERE/i);
    if (!m) throw new Error('Missing SET clause');
    // Ignore commas inside COALESCE(?, column) and count only bound values.
    const assignments = m[1].split(/,(?![^()]*\))/);
    const out: Record<string, unknown> = {};
    let index = 0;
    for (const assign of assignments) {
      const [col, ...parts] = assign.trim().split(/\s*=\s*/);
      const expr = parts.join('=');
      if (expr === 'CURRENT_TIMESTAMP') continue;
      if (expr === '?') {
        out[col] = paramToValue(params[index++]);
      } else if (/^COALESCE\(\s*\?\s*,\s*\w+\)$/i.test(expr)) {
        const value = paramToValue(params[index++]);
        if (value != null) out[col] = value;
      } else {
        throw new Error(`Unsupported assignment for ${col}`);
      }
    }
    if (index !== params.length - 1) throw new Error('Unexpected UPDATE parameter count');
    return out;
  }

  private async handleDelete(
    sql: string,
    params: unknown[],
  ): Promise<DatabaseQueryResult<any>> {
    const id = this.extractWhereId(sql, params);
    const upper = sql.toUpperCase();

    if (sql === undoQuery) {
      const result = await this.client.post<{changes: number}>('/api/undo-import', { batch: params[0], count: params[3] });
      this.emit('transaction_updated');
      return mutationResult(result.changes);
    }
    if (id < 1) throw new Error('无效的删除请求');
    if (upper.startsWith('DELETE FROM TRANSACTIONS ')) {
      await TransactionsApi.remove(id);
      this.emit('transaction_updated');
      return mutationResult(1);
    }
    if (upper.startsWith('DELETE FROM CATEGORIES ')) {
      await CategoriesApi.remove(id);
      this.emit('category_updated');
      return mutationResult(1);
    }
    if (upper.startsWith('DELETE FROM BUDGETS ')) {
      await BudgetsApi.remove(id);
      this.emit('budget_updated');
      return mutationResult(1);
    }
    if (upper.startsWith('DELETE FROM ACCOUNTS ')) {
      await AccountsApi.remove(id);
      return mutationResult(1);
    }
    if (upper.startsWith('DELETE FROM GOALS ')) {
      await GoalsApi.remove(id);
      return mutationResult(1);
    }
    if (upper.startsWith('DELETE FROM BUDGET_DEFAULTS ')) {
      await BudgetDefaultsApi.remove(id);
      return mutationResult(1);
    }
    if (upper.startsWith('DELETE FROM ACCOUNT_MONTHLY_BALANCES ')) {
      await AccountMonthlyBalancesApi.remove(id);
      return mutationResult(1);
    }

    throw new Error(`WebDatabase: unsupported DELETE: ${sql.slice(0, 80)}`);
  }

  private extractWhereId(sql: string, params: unknown[]): number {
    const m = sql.match(/WHERE\s+id\s*=\s*\?/i);
    if (!m) return -1;
    return Number(params[params.length - 1]);
  }

  private async handleSelect<T>(
    sql: string,
    params: unknown[],
  ): Promise<DatabaseQueryResult<T>> {
    const upper = sql.toUpperCase();

    // Special-case meta queries first.
    if (upper.includes('FROM SQLITE_MASTER')) {
      const tables = Object.keys(this.schemaCache?.tables ?? {});
      return okResult(
        tables.map((name) => ({ name, type: 'table' })) as unknown as T[],
      );
    }
    if (upper.includes('PRAGMA_TABLE_INFO')) {
      const m = sql.match(/pragma_table_info\(\s*\?\s*\)/i);
      const tableName = m ? String(params[0]) : '';
      const cols = this.schemaCache?.tables[tableName] ?? [];
      return okResult(
        cols.map((name, i) => ({
          name,
          cid: i,
          type: '',
          notnull: 0,
          dflt_value: null,
          pk: i === 0 ? 1 : 0,
        })) as unknown as T[],
      );
    }
    if (upper.includes('SELECT MAX(VERSION)')) {
      const status = await this.client.get<{ schemaVersion: number }>(
        '/api/schema/status',
      );
      return okResult([{ version: status.schemaVersion }] as unknown as T[]);
    }

    if (sql === activityQuery) return okResult(await this.client.get<T[]>('/api/ledger-activity'));
    if (upper.includes('FROM BUDGET_REVISIONS')) {
      return okResult(await this.client.get<T[]>('/api/budget-revisions', { budgetId: Number(params[0]) }));
    }
    if (upper.includes('GROUP BY') && (upper.includes('FROM TRANSACTIONS') || upper.includes('B.ID AS BUDGETID'))) {
      return this.handleTransactionSummary(upper, sql, params);
    }
    if (upper.startsWith('SELECT COUNT(*)') && !upper.includes(' WHERE ')) {
      return okResult([{ count: await this.fetchAllRowsForCount(upper) }] as T[]);
    }
    if (upper.includes('FROM TRANSACTIONS') && upper.includes('SUM(') && upper.includes('TYPE = ?')) {
      const byAccount = upper.includes('ACCOUNTID = ?');
      const type = params[byAccount ? 1 : 0];
      const rows = await TransactionsApi.list();
      const total = rows.reduce((sum, t) => {
        if (byAccount && t.accountId !== params[0]) return sum;
        return sum + (type === 'expense' ? expenseAmount(t) : t.type === 'income' ? t.amount : 0);
      }, 0);
      return okResult([{ total }] as T[]);
    }
    // Transactions
    if (upper.includes('FROM TRANSACTIONS WHERE ID = ?')) {
      const row = await TransactionsApi.get(Number(params[0]));
      return okResult([row as T]);
    }
    if (upper.includes('FROM TRANSACTIONS WHERE DATE >= ? AND DATE < ?')) {
      const rows = await TransactionsApi.byDateRange(String(params[0]), String(params[1]));
      return okResult((upper.includes('BUDGETID IS NOT NULL') ? rows.filter(r => r.budgetId != null) : rows) as T[]);
    }
    if (upper.includes('FROM TRANSACTIONS') && upper.includes('JOIN')) {
      const rows = upper.includes('LIMIT ?')
        ? await this.client.get<TransactionWithCategory[]>('/api/transactions', { withCategory: 1, limit: Number(params[0]) })
        : await TransactionsApi.listWithCategory();
      const filtered = this.applyTransactionFilters(rows, sql, params);
      return okResult(filtered as unknown as T[]);
    }
    if (upper.includes('FROM TRANSACTIONS')) {
      const rows = upper.includes('WHERE BUDGETID = ?')
        ? await TransactionsApi.byBudget(Number(params[0])) : await TransactionsApi.list();
      const filtered = this.applyTransactionFilters(rows, sql, params);
      return okResult(filtered as unknown as T[]);
    }

    // Budgets
    if (upper.includes('FROM BUDGETS') && upper.includes('JOIN')) {
      const rows = await BudgetsApi.listWithCategory();
      const filtered = this.applyBudgetFilters(rows, sql, params);
      return okResult(filtered as unknown as T[]);
    }
    if (upper.includes('FROM BUDGETS')) {
      const rows = await BudgetsApi.list();
      const filtered = this.applyBudgetFilters(rows, sql, params);
      return okResult(filtered as unknown as T[]);
    }

    // Categories
    if (upper.includes('FROM CATEGORIES')) {
      const rows = upper.includes('WHERE ID = ?')
        ? [await CategoriesApi.get(Number(params[0]))]
        : await CategoriesApi.list();
      return okResult(normalizeRows(rows.filter(r =>
        (!upper.includes('ISACTIVE = 1') || r.isActive) && (!upper.includes('ISDEFAULT = 1') || r.isDefault)
        && (!upper.includes('TYPE = ?') || r.type === params[0]))));
    }

    // Accounts
    if (upper.includes('FROM ACCOUNTS')) {
      const rows = upper.includes('WHERE ID = ?')
        ? [await AccountsApi.get(Number(params[0]))]
        : await AccountsApi.list();
      return okResult(normalizeRows(rows.filter(r => (!upper.includes('ISACTIVE = 1') || r.isActive)
        && (!upper.includes('TYPE = ?') || r.type === params[0]))));
    }

    // Goals
    if (upper.includes('FROM GOALS')) {
      const rows = upper.includes('WHERE ID = ?')
        ? [await GoalsApi.get(Number(params[0]))]
        : await GoalsApi.list();
      return okResult(normalizeRows(rows.filter(r => (!upper.includes('ISACTIVE = 1') || r.isActive)
        && (!upper.includes('ISCOMPLETED = 0') || !r.isCompleted)
        && (!upper.includes('ISCOMPLETED = 1') || r.isCompleted))));
    }

    // Account monthly balances
    if (upper.includes('FROM ACCOUNT_MONTHLY_BALANCES')) {
      const rows = upper.includes('WHERE YEAR = ? AND MONTH = ?')
        ? await AccountMonthlyBalancesApi.byMonth(Number(params[0]), Number(params[1]))
        : await AccountMonthlyBalancesApi.list();
      const filtered = this.applyAccountBalanceFilters(rows, sql, params);
      return okResult(normalizeRows(filtered as unknown as T[]) as unknown as T[]);
    }

    // Budget defaults
    if (upper.includes('FROM BUDGET_DEFAULTS')) {
      const rows = await BudgetDefaultsApi.list();
      const filtered = this.applyBudgetDefaultFilters(rows, sql, params);
      return okResult(normalizeRows(filtered as unknown as T[]) as unknown as T[]);
    }

    throw new Error(`WebDatabase: unsupported SELECT: ${sql.slice(0, 120)}`);
  }

  private async fetchAllRowsForCount(upperSql: string): Promise<number> {
    if (upperSql.includes('FROM TRANSACTIONS')) return (await TransactionsApi.list()).length;
    if (upperSql.includes('FROM CATEGORIES')) return (await CategoriesApi.list()).length;
    if (upperSql.includes('FROM BUDGETS')) return (await BudgetsApi.list()).length;
    if (upperSql.includes('FROM BUDGET_DEFAULTS')) return (await BudgetDefaultsApi.list()).length;
    if (upperSql.includes('FROM ACCOUNTS')) return (await AccountsApi.list()).length;
    if (upperSql.includes('FROM GOALS')) return (await GoalsApi.list()).length;
    if (upperSql.includes('FROM ACCOUNT_MONTHLY_BALANCES')) return (await AccountMonthlyBalancesApi.list()).length;
    return 0;
  }

  private async handleTransactionSummary(
    upperSql: string,
    sql: string,
    params: unknown[],
  ): Promise<DatabaseQueryResult<any>> {
    // GET_SUMMARY_BY_CATEGORY
    if (upperSql.includes('CATEGORYID') && upperSql.includes('C.NAME')) {
      const start = String(params[0] ?? '1970-01-01');
      const end = String(params[1] ?? '2999-12-31');
      const rows = await TransactionsApi.summaryByCategory(start, end);
      return okResult(rows as any[]);
    }
    // GET_SUMMARY_BY_BUDGET
    if (upperSql.includes('B.ID AS BUDGETID') || (upperSql.includes('BUDGETID') && upperSql.includes('BUDGETAMOUNT'))) {
      const start = String(params[0] ?? '1970-01-01');
      const end = String(params[1] ?? '2999-12-31');
      const rows = await TransactionsApi.summaryByBudget(start, end);
      return okResult(rows as any[]);
    }
    // GET_SUMMARY_BY_ACCOUNT
    if (upperSql.includes('ACCOUNTID') && upperSql.includes('TOTALINCOME')) {
      const start = String(params[0] ?? '1970-01-01');
      const end = String(params[1] ?? '2999-12-31');
      const rows = await TransactionsApi.summaryByAccount(start, end);
      return okResult(rows as any[]);
    }
    throw new Error(`WebDatabase: unsupported transaction summary: ${sql.slice(0, 80)}`);
  }

  private applyTransactionFilters(
    rows: TransactionWithCategory[],
    sql: string,
    params: unknown[],
  ): TransactionWithCategory[] {
    const upper = sql.toUpperCase();
    let out = rows;

    if (upper.includes('WHERE T.ID = ?') || upper.includes('WHERE ID = ?')) {
      const id = Number(params[0]);
      out = out.filter((r) => r.id === id);
    }
    if (upper.includes('CATEGORYID = ?')) {
      const cid = Number(params[0]);
      out = out.filter((r) => r.categoryId === cid);
    }
    if (upper.includes('BUDGETID = ?')) {
      const bid = Number(params[0]);
      out = out.filter((r) => r.budgetId === bid);
    }
    if (upper.includes('ACCOUNTID = ?') && !upper.includes('TYPE')) {
      const aid = Number(params[0]);
      out = out.filter((r) => r.accountId === aid || r.toAccountId === aid);
    }
    if (upper.includes('DATE >= ?') && upper.includes('DATE < ?')) {
      const [start, end] = params.map((p) => String(p));
      out = out.filter(
        (r) => r.date >= start && r.date < end,
      );
    }
    if (upper.includes('DATE BETWEEN ? AND ?')) {
      const [start, end] = params.map((p) => String(p));
      out = out.filter((r) => r.date >= start && r.date <= end);
    }
    if (upper.includes("TYPE = 'EXPENSE'")) {
      out = out.filter((r) => r.type === 'expense');
    }
    if (upper.includes("TYPE = 'INCOME'")) {
      out = out.filter((r) => r.type === 'income');
    }
    return out;
  }

  private applyBudgetFilters(
    rows: BudgetWithCategory[],
    sql: string,
    params: unknown[],
  ): BudgetWithCategory[] {
    const upper = sql.toUpperCase();
    let out = rows;

    if (upper.includes('WHERE ID = ?') || upper.includes('WHERE B.ID = ?')) {
      const id = Number(params[0]);
      out = out.filter((r) => r.id === id);
    }
    if (upper.includes('CATEGORYID = ?') && upper.includes('MONTH = ?')) {
      const cid = Number(params[0]);
      const month = String(params[1]);
      out = out.filter((r) => r.categoryId === cid && r.month === month);
    } else if (upper.includes('CATEGORYID = ?')) {
      const cid = Number(params[0]);
      out = out.filter((r) => r.categoryId === cid);
    }
    if (upper.includes('PERIOD = ?')) {
      const period = String(params[0]);
      out = out.filter((r) => r.period === period);
    }
    // Use `CATEGORYID = ?` (with `= ?`) so the JOIN clause's
    // `b.categoryId = c.id` (which contains CATEGORYID but not as a
    // parameterised filter) doesn't suppress the month filter.
    if (upper.includes('MONTH = ?') && !upper.includes('CATEGORYID = ?')) {
      const month = String(params[0]);
      out = out.filter((r) => r.month === month);
    }
    if (upper.includes('STARTDATE <= ?') && upper.includes('ENDDATE >= ?')) {
      const [endBound, startBound] = params.map((p) => String(p));
      out = out.filter(
        (r) => r.startDate <= endBound && r.endDate >= startBound,
      );
    }
    if (upper.includes('MONTH >= ?')) {
      const month = String(params[0]);
      out = out.filter((r) => (r.month ?? '') >= month);
    }
    return out;
  }

  private applyBudgetDefaultFilters(
    rows: any[],
    sql: string,
    params: unknown[],
  ): any[] {
    const upper = sql.toUpperCase();
    let out = rows;
    if (upper.includes('WHERE ID = ?')) {
      const id = Number(params[0]);
      out = out.filter((r) => r.id === id);
    }
    if (upper.includes('WHERE CATEGORYID = ?')) {
      const cid = Number(params[0]);
      out = out.filter((r) => r.categoryId === cid);
    }
    return out;
  }

  private applyAccountBalanceFilters(
    rows: AccountMonthlyBalance[],
    sql: string,
    params: unknown[],
  ): AccountMonthlyBalance[] {
    const upper = sql.toUpperCase();
    let out = rows;
    if (upper.includes('WHERE ID = ?')) {
      const id = Number(params[0]);
      out = out.filter((r) => r.id === id);
    }
    if (
      upper.includes('ACCOUNTID = ?') &&
      upper.includes('YEAR = ?') &&
      upper.includes('MONTH = ?')
    ) {
      const aid = Number(params[0]);
      const year = Number(params[1]);
      const month = Number(params[2]);
      out = out.filter(
        (r) => r.accountId === aid && r.year === year && r.month === month,
      );
    } else if (upper.includes('ACCOUNTID = ?')) {
      const aid = Number(params[0]);
      out = out.filter((r) => r.accountId === aid);
    } else if (upper.includes('YEAR = ?') && upper.includes('MONTH = ?')) {
      const year = Number(params[0]);
      const month = Number(params[1]);
      out = out.filter((r) => r.year === year && r.month === month);
    } else if (upper.includes('YEAR = ?')) {
      const year = Number(params[0]);
      out = out.filter((r) => r.year === year);
    }
    return out;
  }
}

export const webDatabase = WebDatabase.getInstance();
export { WebDatabase };

// Helpers reused by callers
export { toBoolInt };
