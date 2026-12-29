import type { SQLiteDatabase } from 'expo-sqlite';
import { TransactionQueries } from './schemas/Transaction';
import { SCHEMAS } from './schemas';
import { BudgetQueries } from './schemas/Budget';
import { CategoryQueries } from './schemas/Category';

// All writers, including the embedded HTTP server, share these checks and
// audit triggers. No JSON1 dependency: Android's system SQLite varies by OS.
const history = `
CREATE TRIGGER preserve_monthly_balances BEFORE DELETE ON accounts
WHEN EXISTS (SELECT 1 FROM account_monthly_balances WHERE accountId=OLD.id)
BEGIN
  SELECT RAISE(ABORT,'账户有历史余额，请停用账户');
END;
CREATE TABLE budget_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, budgetId INTEGER NOT NULL,
  oldAmount REAL, newAmount REAL NOT NULL, changedAt TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX revisions_by_budget ON budget_revisions(budgetId);
CREATE TRIGGER budget_initial AFTER INSERT ON budgets BEGIN
  UPDATE budgets SET originalAmount = NEW.amount WHERE id = NEW.id;
  INSERT INTO budget_revisions(budgetId,newAmount) VALUES(NEW.id,NEW.amount);
END;
CREATE TRIGGER budget_change AFTER UPDATE OF amount ON budgets WHEN OLD.amount <> NEW.amount BEGIN
  INSERT INTO budget_revisions(budgetId,oldAmount,newAmount) VALUES(NEW.id,OLD.amount,NEW.amount);
END;
CREATE TABLE ledger_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT, transactionId INTEGER NOT NULL,
  action TEXT NOT NULL, source TEXT NOT NULL, batchId TEXT, name TEXT NOT NULL,
  amount REAL NOT NULL, type TEXT NOT NULL, changedAt TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX activity_batch ON ledger_activity(batchId,action);
CREATE INDEX transactions_batch ON transactions(batchId);
${['INSERT', 'UPDATE', 'DELETE'].map(event => {
  const ref = event === 'DELETE' ? 'OLD' : 'NEW';
  return `CREATE TRIGGER ledger_${event} AFTER ${event} ON transactions BEGIN
    INSERT INTO ledger_activity(transactionId,action,source,batchId,name,amount,type)
    VALUES(${ref}.id,'${event}',${ref}.source,${ref}.batchId,${ref}.name,${ref}.amount,${ref}.type);
  END;`;
}).join('\n')}
CREATE TRIGGER valid_entry BEFORE INSERT ON transactions BEGIN
  SELECT CASE WHEN trim(NEW.name) = '' OR NEW.amount <= 0 OR typeof(NEW.amount) NOT IN ('integer','real')
    OR typeof(NEW.fee) NOT IN ('integer','real') OR julianday(NEW.date) IS NULL
    THEN RAISE(ABORT,'Invalid entry') END;
END;
CREATE TRIGGER valid_edit BEFORE UPDATE ON transactions BEGIN
  SELECT CASE WHEN trim(NEW.name) = '' OR (NEW.amount <> OLD.amount AND NEW.amount <= 0)
    OR typeof(NEW.amount) NOT IN ('integer','real') OR typeof(NEW.fee) NOT IN ('integer','real')
    OR (NEW.date <> OLD.date AND julianday(NEW.date) IS NULL)
    THEN RAISE(ABORT,'Invalid entry') END;
END;
${['INSERT', 'UPDATE OF type,categoryId,budgetId'].map((event, i) => `
CREATE TRIGGER valid_links_${i} BEFORE ${event} ON transactions WHEN NEW.type <> 'transfer' BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM categories WHERE id=NEW.categoryId AND type=NEW.type)
    OR (NEW.budgetId IS NOT NULL AND NOT EXISTS
      (SELECT 1 FROM budgets WHERE id=NEW.budgetId AND categoryId=NEW.categoryId))
    THEN RAISE(ABORT,'Invalid category or budget') END;
END;`).join('\n')}`;

// v5 required budget/account IDs. Rebuild once, preserving historical keys,
// including legacy imports with references missing from an older database.
type MigrationDB = Pick<SQLiteDatabase, 'execAsync' | 'getAllAsync'>;

const legacyFields = ['id', 'name', 'description', 'amount', 'categoryId', 'budgetId', 'accountId',
  'date', 'type', 'createdAt', 'updatedAt'];
const currentFields = [...legacyFields, 'toAccountId', 'fee', 'source', 'paymentMethod', 'externalId', 'batchId'];

// Some existing Android ledgers contain both stamps but still have the exact
// v5 table. Only recover this known shape; never overwrite partial v6 data.
export async function effectiveVersion(
  db: Pick<MigrationDB, 'getAllAsync'>, tables: Set<string>, recorded: number,
) {
  if (recorded !== 6) return recorded;
  const fields = (await db.getAllAsync<{ name: string }>('PRAGMA main.table_info(transactions)')).map(r => r.name);
  const revisions = tables.has('budget_revisions');
  const activity = tables.has('ledger_activity');
  if (revisions && activity && currentFields.every(name => fields.includes(name))) return 6;
  if (!revisions && !activity && fields.length === legacyFields.length &&
      legacyFields.every(name => fields.includes(name)) &&
      Object.keys(SCHEMAS).every(table => tables.has(table)) &&
      (await db.getAllAsync('SELECT 1 FROM main.schema_version WHERE version=5')).length === 1) {
    return 5;
  }
  throw new Error('账本版本与表结构不一致，已停止升级并保留原数据。');
}

async function upgradeTables(db: MigrationDB) {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS schema_version (
      version INTEGER PRIMARY KEY, appliedAt DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    ${Object.values(SCHEMAS).join(';\n')};
  `);
  const columns = async (table: string) =>
    new Set((await db.getAllAsync<{name:string}>(`PRAGMA table_info(${table})`)).map(r => r.name));
  const [accounts, balances, budgets, transactions, goals, bank, categories] = await Promise.all(
    ['accounts', 'account_monthly_balances', 'budgets', 'transactions', 'goals', 'bank_balances', 'categories'].map(columns)
  );
  const changes: string[] = [];
  if (!accounts.has('trackingEnabled')) changes.push(
    'ALTER TABLE accounts ADD COLUMN trackingEnabled INTEGER NOT NULL DEFAULT 0;',
    "UPDATE accounts SET trackingEnabled = (type = 'bank');"
  );
  for (const flag of ['openingConfirmed', 'closingConfirmed']) {
    if (!balances.has(flag)) changes.push(`ALTER TABLE account_monthly_balances ADD COLUMN ${flag} INTEGER NOT NULL DEFAULT 1;`);
  }
  if (!budgets.has('originalAmount')) changes.push('ALTER TABLE budgets ADD COLUMN originalAmount REAL;');
  for (const field of ['isRegular', 'isBudgetExceeded']) {
    if (!budgets.has(field)) changes.push(`ALTER TABLE budgets ADD COLUMN ${field} INTEGER DEFAULT 0;`);
  }
  if (!budgets.has('description')) changes.push('ALTER TABLE budgets ADD COLUMN description TEXT;');
  if (!budgets.has('accountId')) changes.push('ALTER TABLE budgets ADD COLUMN accountId INTEGER REFERENCES accounts(id);');
  if (budgets.has('month')) changes.push(BudgetQueries.CREATE_INDEXES);
  if (categories.has('isActive')) changes.push(CategoryQueries.CREATE_INDEXES);
  if (bank.size) {
    // A single original bank statement has no account id. Only attach it
    // when there is one bank and no competing measurements for those dates.
    changes.push(`
      INSERT INTO accounts(name,type,icon,color,trackingEnabled,sortOrder)
        SELECT * FROM (
          SELECT '现金','cash','💵','#34C759',0,1
          UNION ALL SELECT '银行账户','bank','🏦','#007AFF',1,2
          UNION ALL SELECT '数字钱包','digital_wallet','📱','#5856D6',0,3
        ) WHERE NOT EXISTS(SELECT 1 FROM accounts);
      INSERT INTO accounts(name,type,icon,color,trackingEnabled,sortOrder)
        SELECT CASE WHEN EXISTS(SELECT 1 FROM accounts WHERE type='bank')
          THEN '历史银行账户' ELSE '银行账户' END,'bank','🏦','#007AFF',1,2
        WHERE EXISTS(SELECT 1 FROM bank_balances) AND (
          (SELECT COUNT(*) FROM accounts WHERE type='bank') <> 1 OR EXISTS (
            SELECT 1 FROM account_monthly_balances m JOIN accounts a ON a.id=m.accountId
            JOIN bank_balances b ON b.year=m.year AND b.month=m.month WHERE a.type='bank'
          )
        );
      INSERT INTO account_monthly_balances(accountId,year,month,openingBalance,closingBalance,
                                            openingConfirmed,closingConfirmed,createdAt,updatedAt)
        SELECT (SELECT MAX(id) FROM accounts WHERE type='bank'),year,month,openingBalance,closingBalance,
               1,1,createdAt,updatedAt FROM bank_balances;
      DROP TABLE bank_balances;
    `);
  }
  // Spreadsheet-produced v5 files omitted the display and visibility columns.
  if (goals.size) {
    if (!goals.has('icon')) changes.push("ALTER TABLE goals ADD COLUMN icon TEXT NOT NULL DEFAULT '🎯';");
    if (!goals.has('color')) changes.push("ALTER TABLE goals ADD COLUMN color TEXT NOT NULL DEFAULT '#007AFF';");
    if (!goals.has('isActive')) changes.push('ALTER TABLE goals ADD COLUMN isActive INTEGER DEFAULT 1;');
  }
  changes.push('UPDATE budgets SET originalAmount = amount WHERE originalAmount IS NULL;');
  if (!transactions.has('toAccountId')) {
    const fields = legacyFields.join(',');
    const projection = legacyFields.map(field => {
      if (transactions.has(field)) return field;
      if (field === 'name') return "CASE WHEN type='income' THEN '历史收入' ELSE '历史支出' END";
      if (field === 'accountId') return 'NULL';
      throw new Error(`旧版交易缺少字段：${field}`);
    }).join(',');
    changes.push(`
      ${TransactionQueries.CREATE_TABLE.replace('IF NOT EXISTS transactions', 'transactions_v6')};
      INSERT INTO transactions_v6 (${fields}, source) SELECT ${projection}, 'legacy' FROM transactions;`);
    await db.execAsync(changes.join('\n'));
    changes.length = 0;
    const mismatch = await db.getAllAsync(`
      SELECT ${projection} FROM transactions EXCEPT SELECT ${fields} FROM transactions_v6 LIMIT 1`);
    if (mismatch.length) throw new Error('升级前后交易记录不一致，已停止升级。');
    changes.push(`
      UPDATE sqlite_sequence SET seq=MAX(seq,COALESCE((SELECT seq FROM sqlite_sequence WHERE name='transactions'),0))
        WHERE name='transactions_v6';
      DROP TABLE transactions;
      ALTER TABLE transactions_v6 RENAME TO transactions;`);
  }
  await db.execAsync(`${changes.join('\n')}
    ${TransactionQueries.CREATE_INDEXES}
    CREATE INDEX IF NOT EXISTS transactions_destination ON transactions(toAccountId);
    ${history}`);
  const tables = await db.getAllAsync<{ name: string }>("SELECT name FROM main.sqlite_master WHERE type='table'");
  if (await effectiveVersion(db, new Set(tables.map(row => row.name)), 6) !== 6) {
    throw new Error('账本升级未完成，已停止升级。');
  }
  await db.execAsync('INSERT OR IGNORE INTO schema_version(version) VALUES(6);');
}

export async function migrateLedger(db: MigrationDB) {
  await db.execAsync('PRAGMA foreign_keys=OFF;');
  try {
    await db.execAsync('BEGIN IMMEDIATE;');
    try {
      await upgradeTables(db);
      await db.execAsync('COMMIT;');
    } catch (error) {
      await db.execAsync('ROLLBACK;').catch(() => undefined);
      throw error;
    }
  } finally {
    await db.execAsync('PRAGMA foreign_keys=ON;');
  }
}
