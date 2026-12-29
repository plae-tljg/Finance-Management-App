import type { SQLiteDatabase } from 'expo-sqlite';
import { databaseService } from './DatabaseService';
import { CategoryRepository } from './repositories/CategoryRepository';
import { AccountRepository } from './repositories/AccountRepository';
import { BudgetRepository } from './repositories/BudgetRepository';
import { TransactionRepository } from './repositories/TransactionRepository';
import { DEFAULT_CATEGORIES } from './schemas/Category';
import { DEFAULT_ACCOUNTS } from './schemas/Account';
import { CURRENT_SCHEMA_VERSION, SCHEMAS } from './schemas';
import { effectiveVersion, migrateLedger } from './ledgerMigration';

// Check the version before any DDL. Builds prior to schema_version can
// already have a real ledger, including an independent bank_balances table.
async function initialize(db: SQLiteDatabase, beforeUpgrade?: () => Promise<void>) {
  await db.execAsync('PRAGMA foreign_keys=ON;');
  const tables = new Set((await db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table'"
  )).map(row => row.name));
  const version = tables.has('schema_version')
    ? (await db.getFirstAsync<{ version: number }>('SELECT MAX(version) AS version FROM schema_version'))?.version ?? 1
    : 1;
  if (!Number.isInteger(version) || version < 1 || version > CURRENT_SCHEMA_VERSION) {
    throw new Error('账本版本不兼容，请先更新应用');
  }
  if (await effectiveVersion(db, tables, version) < CURRENT_SCHEMA_VERSION) {
    if (Object.keys(SCHEMAS).some(name => tables.has(name)) || tables.has('bank_balances')) {
      await beforeUpgrade?.();
    }
    // v6 consolidates the original unversioned schema and v2–v5 upgrades.
    // Restore uses the same function on a private connection.
    await migrateLedger(db);
  }

  databaseService.initialize(db);
  const categories = new CategoryRepository(databaseService);
  const accounts = new AccountRepository(databaseService);
  const names = new Set((await categories.findAll()).map(c => c.name));
  for (const item of DEFAULT_CATEGORIES) {
    if (!names.has(item.name)) await categories.create(item);
  }
  if (!(await accounts.findAll()).length) {
    for (const item of DEFAULT_ACCOUNTS) await accounts.create(item);
  }
  return {
    db: databaseService, categories, accounts,
    budgets: new BudgetRepository(databaseService),
    transactions: new TransactionRepository(databaseService),
  };
}

let pending: ReturnType<typeof initialize> | undefined;
export function initializeDatabase(db: SQLiteDatabase, beforeUpgrade?: () => Promise<void>) {
  pending ??= initialize(db, beforeUpgrade).finally(() => { pending = undefined; });
  return pending;
}

// Explicit developer-only reset. Never called by the startup/upgrade path.
export async function resetDatabase(db: SQLiteDatabase) {
  const tables = [
    'ledger_activity', 'budget_revisions', 'goals', 'transactions', 'budgets',
    'budget_defaults', 'categories', 'account_monthly_balances', 'accounts', 'schema_version',
  ];
  await databaseService.executeTransaction(tables.map(table => ({ query: `DROP TABLE IF EXISTS ${table}` })));
  return initializeDatabase(db);
}
