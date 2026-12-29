import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { SQLiteDatabase } from 'expo-sqlite';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules } from 'react-native';
import {
  exportDatabase, getBackupSettings, isRestoreInProgress, listLocalBackups, localBackupUri,
  restoreDatabase, runAutomaticBackup, saveBackupSettings, startLocalLedger,
} from '../services/database/backup';
import { verifyDatabase } from '../services/database/backupSqlite';
import { databaseService } from '../services/database/DatabaseService';
import { initializeDatabase } from '../services/database/initialize';
import { SCHEMAS } from '../services/database/schemas';
import { runTerminalCommand } from '../services/database/terminal';

jest.mock('react-native', () => ({
  Platform: { OS: 'android' }, NativeModules: { FinanceWebServer: { getStatus: jest.fn() } },
}));
jest.mock('expo-sharing', () => ({}));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: async (name: string, options: { useNewConnection: boolean }, dir: string) => {
    if (!options.useNewConnection) throw new Error('Expected a dedicated connection');
    return mockOpen(`${dir}/${name}`);
  },
}));
jest.mock('expo-file-system', () => {
  const fs = require('node:fs') as typeof import('node:fs');
  return {
    documentDirectory: 'file:///documents/',
    cacheDirectory: 'file:///cache/',
    EncodingType: { Base64: 'base64' },
    getInfoAsync: async (uri: string, options?: { md5: boolean }) => {
      const file = mockPath(uri);
      if (!fs.existsSync(file)) return { exists: false };
      return { exists: true, size: fs.statSync(file).size, md5: options?.md5 && fs.readFileSync(file, 'base64') };
    },
    copyAsync: async ({ from, to }: { from: string; to: string }) => fs.copyFileSync(mockPath(from), mockPath(to)),
    moveAsync: async ({ from, to }: { from: string; to: string }) => fs.renameSync(mockPath(from), mockPath(to)),
    deleteAsync: async (uri: string) => fs.rmSync(mockPath(uri), { force: true }),
    readDirectoryAsync: async (uri: string) => fs.readdirSync(mockPath(uri)),
    makeDirectoryAsync: async (uri: string) => fs.mkdirSync(mockPath(uri), { recursive: true }),
    readAsStringAsync: async (uri: string) => fs.readFileSync(mockPath(uri), 'base64'),
    StorageAccessFramework: {
      requestDirectoryPermissionsAsync: async () => ({ granted: true, directoryUri: 'content:///saf' }),
      createFileAsync: async () => 'content:///export.db',
      writeAsStringAsync: async (uri: string, data: string) => fs.writeFileSync(mockPath(uri), data, 'base64'),
    },
  };
});

// Only expose paths under a newly created test directory. Translate bound
// SQLite paths too, so Windows drive letters never enter the app's URI code.
let directory: string;
function mockPath(uri: string) {
  const file = path.join(directory, uri.replace(/^(file|content):\/\//, ''));
  if (!file.startsWith(directory + path.sep)) throw new Error('Outside fixture directory');
  return file;
}

const sqlite = process.getBuiltinModule?.('node:sqlite') as typeof import('node:sqlite') | undefined;
function mockOpen(databasePath: string): SQLiteDatabase {
  const db = new sqlite!.DatabaseSync(mockPath(databasePath));
  return {
    databasePath,
    closeAsync: async () => db.close(),
    execAsync: async (sql: string) => db.exec(sql),
    isInTransactionAsync: async () => 'isTransaction' in db && db.isTransaction,
    getAllAsync: async (sql: string, args: string[] = []) => db.prepare(sql).all(...args),
    getFirstAsync: async (sql: string) => db.prepare(sql).get() ?? null,
    runAsync: async (sql: string, args: string | (string | number | boolean)[] = []) => {
      const bindings = typeof args === 'string' ? [mockPath(args)] : args.map(v => typeof v === 'boolean' ? Number(v) : v);
      const result = db.prepare(sql).run(...bindings);
      return { changes: result.changes, lastInsertRowId: result.lastInsertRowid };
    },
  } as unknown as SQLiteDatabase;
}

const server = NativeModules.FinanceWebServer.getStatus as jest.Mock;
const accept = async () => true;
const input = 'file:///incoming.db';
let live: SQLiteDatabase;
async function createBackup() {
  await live.execAsync(`
    INSERT INTO budgets(name,categoryId,amount,period,startDate,endDate,month)
      VALUES('food',1,50,'monthly','2026-01-01','2026-01-31','2026-01');
    UPDATE budgets SET amount=60;
    INSERT INTO transactions(name,amount,date,type,categoryId,budgetId,accountId)
      VALUES('meal',10,'2026-01-01','expense',1,1,1);
  `);
  await live.runAsync('VACUUM INTO ?', '/incoming.db');
  await live.execAsync("UPDATE transactions SET name='changed'");
}

// node:sqlite is built into Node 22.13+ and needs no native npm addon.
(sqlite ? describe : describe.skip)('native SQLite backup and recovery', () => {
  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'finance-backup-test-'));
    fs.mkdirSync(mockPath('/cache'));
    await AsyncStorage.clear();
    server.mockReset().mockResolvedValue({ running: false, activeConnections: 0 });
    jest.spyOn(console, 'log').mockImplementation(() => {});
    live = mockOpen('/fixture.db');
    await live.execAsync('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;');
    await initializeDatabase(live);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await databaseService.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('runs bounded local SQL queries, with explicit approval before a single write', async () => {
    const decline = jest.fn(async () => false);
    const fields = await runTerminalCommand(databaseService, 'PRAGMA table_info(transactions);', decline);
    expect(fields?.rows.some(r => r.name === 'paymentMethod')).toBe(true);
    const series = await runTerminalCommand(databaseService,
      'WITH RECURSIVE numbers(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM numbers WHERE i<150) SELECT i FROM numbers;', decline);
    expect(series?.rows).toHaveLength(100);
    expect(decline).not.toHaveBeenCalled();
    const sql = "UPDATE accounts SET name='手工修改' WHERE id=1";
    expect(await runTerminalCommand(databaseService, sql, decline)).toBeNull();
    expect(decline).toHaveBeenCalledWith(sql);
    expect(await live.getFirstAsync('SELECT name FROM accounts WHERE id=1')).toEqual({ name: '现金' });
    const result = await runTerminalCommand(databaseService, sql, accept);
    expect(result?.changed).toBe(true);
    expect(await live.getFirstAsync('SELECT name FROM accounts WHERE id=1')).toEqual({ name: '手工修改' });
    await expect(runTerminalCommand(databaseService, 'DROP TABLE accounts', accept)).rejects.toThrow('支持');
    await expect(runTerminalCommand(databaseService, 'WITH n AS (SELECT 1) DELETE FROM accounts', accept)).rejects.toThrow();
    expect(await live.getFirstAsync('SELECT name FROM accounts WHERE id=1')).toEqual({ name: '手工修改' });
  });

  it.each([1, 2, 3, 4, 5, '5 marked 6'])('upgrades a v%s ledger on startup once and restores its recovery copy', async fixture => {
    const version = typeof fixture === 'number' ? fixture : 5;
    await databaseService.close();
    live = mockOpen('/old.db');
    const early = version < 3;
    await live.execAsync(`
      PRAGMA journal_mode=WAL;
      ${SCHEMAS.categories};
      INSERT INTO categories(id,name,icon,type) VALUES(7,'餐饮','🍚','expense');
      CREATE TABLE budgets(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,categoryId INTEGER,amount REAL,
        period TEXT,startDate TEXT,endDate TEXT,month TEXT,createdAt TEXT,updatedAt TEXT);
      INSERT INTO budgets(id,name,categoryId,amount,period,startDate,endDate,month)
        VALUES(9,'餐费',7,400,'monthly','2024-02-01','2024-02-29','2024-02');
      CREATE TABLE transactions(id INTEGER PRIMARY KEY AUTOINCREMENT,description TEXT,
        amount REAL,categoryId INTEGER NOT NULL,budgetId INTEGER NOT NULL,date TEXT,type TEXT,
        createdAt TEXT,updatedAt TEXT${early ? '' : ',name TEXT NOT NULL'}${version < 4 ? '' : ',accountId INTEGER NOT NULL DEFAULT 1'});
      INSERT INTO transactions VALUES(31,'原备注',15,7,9,'2024-02-29 17:01:59','expense','a','b'
        ${early ? '' : ",'晚餐'"}${version < 4 ? '' : ',8'});
      ${version === 1 ? '' : `
        CREATE TABLE schema_version(version INTEGER PRIMARY KEY, appliedAt TEXT);
        INSERT INTO schema_version(version) VALUES(${version});`}
      ${early ? `
        CREATE TABLE bank_balances(id INTEGER PRIMARY KEY, year INTEGER, month INTEGER, openingBalance REAL,
          closingBalance REAL, createdAt TEXT, updatedAt TEXT, UNIQUE(year,month));
        INSERT INTO bank_balances VALUES(2,2024,2,15,0,'a','b');
      ` : `
        ${SCHEMAS.accounts};
        ALTER TABLE accounts DROP COLUMN trackingEnabled;
        INSERT INTO accounts(id,name,type,icon,color) VALUES(8,'银行卡','bank','B','#fff');
        ${SCHEMAS.account_monthly_balances};
        ALTER TABLE account_monthly_balances DROP COLUMN openingConfirmed;
        ALTER TABLE account_monthly_balances DROP COLUMN closingConfirmed;
        INSERT INTO account_monthly_balances(accountId,year,month,openingBalance,closingBalance)
          VALUES(8,2024,2,15,0);
      `}
    `);
    if (fixture === '5 marked 6') {
      await live.execAsync(`${SCHEMAS.goals}; ${SCHEMAS.budget_defaults};
        INSERT INTO schema_version(version) VALUES(6);`);
      expect(await verifyDatabase(live)).toBe(5);
      await expect(verifyDatabase(live, true)).rejects.toThrow('版本');
    }
    await startLocalLedger(live);
    await databaseService.close();
    live = mockOpen('/old.db');
    await startLocalLedger(live);
    expect(await verifyDatabase(live, true)).toBe(6);
    expect(await live.getAllAsync('SELECT version FROM schema_version WHERE version=6')).toEqual([{ version: 6 }]);
    expect(await live.getAllAsync('SELECT * FROM transactions')).toEqual([expect.objectContaining({
      id: 31, name: early ? '历史支出' : '晚餐', description: '原备注', amount: 15, categoryId: 7, budgetId: 9,
      date: '2024-02-29 17:01:59', accountId: version < 4 ? null : 8, createdAt: 'a', updatedAt: 'b', source: 'legacy',
    })]);
    expect(await live.getAllAsync('SELECT * FROM account_monthly_balances m JOIN accounts a ON a.id=m.accountId'))
      .toEqual([expect.objectContaining({ type: 'bank', openingBalance: 15, closingBalance: 0,
        openingConfirmed: 1, closingConfirmed: 1, trackingEnabled: 1 })]);
    expect(await live.getAllAsync('SELECT amount,originalAmount FROM budgets')).toEqual([{ amount: 400, originalAmount: 400 }]);
    expect(await live.getAllAsync("SELECT id FROM categories WHERE name='餐饮'")).toEqual([{ id: 7 }]);
    expect(await live.getAllAsync('PRAGMA foreign_key_check')).toEqual([]);
    const files = await listLocalBackups();
    expect(files).toHaveLength(1);
    expect(files[0].upgrade).toBe(true);
    const copy = mockOpen(localBackupUri(files[0].name).slice('file://'.length));
    try {
      expect(await verifyDatabase(copy)).toBe(version);
      expect(await copy.getAllAsync("SELECT name FROM pragma_table_info('transactions') WHERE name='fee'")).toEqual([]);
    } finally {
      await copy.closeAsync();
    }
    await live.execAsync("INSERT INTO transactions(name,amount,categoryId,date,type) VALUES('无预算',1,7,'2024-02-29','expense')");
    expect(await live.getAllAsync('SELECT action FROM ledger_activity')).toEqual([{ action: 'INSERT' }]);
    const preview = jest.fn(accept);
    await restoreDatabase(localBackupUri(files[0].name), preview);
    expect(preview).toHaveBeenCalledWith({ count: 1, version });
    expect(await live.getAllAsync('SELECT id,date,description FROM transactions')).toEqual([
      { id: 31, date: '2024-02-29 17:01:59', description: '原备注' },
    ]);
    expect(await live.getAllAsync('SELECT openingBalance,closingBalance FROM account_monthly_balances'))
      .toEqual([{ openingBalance: 15, closingBalance: 0 }]);
    expect(await live.getAllAsync('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('refuses partial v6 data instead of rebuilding a ledger with missing history', async () => {
    await live.execAsync('DROP TABLE ledger_activity');
    await expect(startLocalLedger(live)).rejects.toThrow('表结构');
    expect(await listLocalBackups()).toEqual([]);
    expect(await live.getAllAsync('SELECT version FROM schema_version')).toEqual([{ version: 6 }]);
  });

  it('refuses a newer schema or failed safety copy before changing any tables', async () => {
    const db = mockOpen('/incompatible.db');
    try {
      await db.execAsync('CREATE TABLE schema_version(version INTEGER PRIMARY KEY); INSERT INTO schema_version VALUES(999)');
      await expect(startLocalLedger(db)).rejects.toThrow('版本');
      expect(await db.getAllAsync("SELECT name FROM sqlite_master WHERE type='table'")).toEqual([{ name: 'schema_version' }]);
      await db.execAsync('UPDATE schema_version SET version=5; CREATE TABLE transactions(id INTEGER PRIMARY KEY)');
      await expect(startLocalLedger(db)).rejects.toThrow('副本');
      expect(await db.getAllAsync('SELECT version FROM schema_version')).toEqual([{ version: 5 }]);
      expect(await listLocalBackups()).toEqual([]);
    } finally {
      await db.closeAsync();
    }
  });

  it('exports the last WAL commit through SAF and removes staging files', async () => {
    await createBackup();
    expect(await exportDatabase()).toMatch(/\.db$/);
    const exported = mockOpen('/export.db');
    try {
      expect(await verifyDatabase(exported)).toBe(6);
      expect(await exported.getFirstAsync('SELECT name FROM transactions')).toEqual({ name: 'changed' });
      expect(fs.readdirSync(mockPath('/cache'))).toEqual([]);
    } finally {
      await exported.closeAsync();
    }
  });

  it('preserves the open handle, budget history, activity and triggers; can undo with the recovery copy', async () => {
    await createBackup();
    const confirm = jest.fn(accept);
    const recovery = await restoreDatabase(input, confirm);
    expect(confirm).toHaveBeenCalledWith({ count: 1, version: 6 });
    expect(databaseService.getConnection()).toBe(live);
    expect(await live.getFirstAsync('SELECT name FROM transactions')).toEqual({ name: 'meal' });
    expect(await live.getFirstAsync('SELECT amount,originalAmount FROM budgets')).toEqual({ amount: 60, originalAmount: 50 });
    expect(await live.getAllAsync('SELECT * FROM budget_revisions')).toHaveLength(2);
    expect(await live.getAllAsync('SELECT * FROM ledger_activity')).toHaveLength(1);
    await live.execAsync("UPDATE transactions SET name='edited'");
    expect(await live.getAllAsync('SELECT * FROM ledger_activity')).toHaveLength(2);
    await restoreDatabase(localBackupUri(recovery!), accept);
    expect(await live.getFirstAsync('SELECT name FROM transactions')).toEqual({ name: 'changed' });
    expect(await listLocalBackups()).toHaveLength(2);
  });

  it('accepts an older schema and migrates a copy without altering the original file', async () => {
    const old = mockOpen('/incoming.db');
    await old.execAsync(`
      ${SCHEMAS.categories}; ${SCHEMAS.budgets};
      CREATE TABLE transactions (id INTEGER PRIMARY KEY, name TEXT, description TEXT,
        amount REAL, categoryId INTEGER, budgetId INTEGER, date TEXT, type TEXT, createdAt TEXT, updatedAt TEXT);
      INSERT INTO transactions VALUES(12,'old',NULL,28,1,99,'2024-02-20','expense',NULL,NULL);
      CREATE TABLE goals(id INTEGER PRIMARY KEY, name TEXT, targetAmount REAL, currentAmount REAL, description TEXT);
      INSERT INTO goals VALUES(1,'trip',300,80,'legacy notes');
    `);
    await old.closeAsync();
    const original = fs.readFileSync(mockPath(input));
    await restoreDatabase(input, accept);
    expect(await live.getFirstAsync('SELECT id,source,accountId FROM transactions')).toEqual({ id: 12, source: 'legacy', accountId: null });
    expect(await live.getFirstAsync('SELECT description,isActive FROM goals')).toEqual({ description: 'legacy notes', isActive: 1 });
    expect(fs.readFileSync(mockPath(input)).equals(original)).toBe(true);
  });

  it('restores a v5 spreadsheet fixture while preserving the live app’s validation triggers', async () => {
    await live.execAsync('PRAGMA journal_mode=DELETE');
    const old = mockOpen('/incoming.db');
    await old.execAsync(`
      ${SCHEMAS.categories}; ${SCHEMAS.budgets}; ${SCHEMAS.accounts};
      ALTER TABLE accounts DROP COLUMN trackingEnabled;
      ALTER TABLE budgets DROP COLUMN originalAmount;
      CREATE TABLE schema_version(version INTEGER PRIMARY KEY, appliedAt TEXT);
      INSERT INTO schema_version(version) VALUES(5);
      CREATE TABLE transactions(id INTEGER PRIMARY KEY, name TEXT, description TEXT, amount REAL,
        categoryId INTEGER, budgetId INTEGER, accountId INTEGER, date TEXT, type TEXT, createdAt TEXT, updatedAt TEXT);
      INSERT INTO accounts(name,type,icon,color) VALUES('bank','bank','B','#fff');
      INSERT INTO transactions VALUES(7,'legacy',NULL,17,1,20,1,'2024-03-01','expense',NULL,NULL);
      CREATE TRIGGER foreign_trigger AFTER UPDATE ON transactions BEGIN DELETE FROM transactions; END;
    `);
    await old.closeAsync();
    const confirm = jest.fn(accept);
    await restoreDatabase(input, confirm);
    expect(confirm).toHaveBeenCalledWith({ version: 5, count: 1 });
    expect(await live.getFirstAsync('SELECT trackingEnabled FROM accounts')).toEqual({ trackingEnabled: 1 });
    await live.execAsync("UPDATE transactions SET name='retained'");
    expect(await live.getFirstAsync('SELECT name FROM transactions')).toEqual({ name: 'retained' });
    await expect(live.execAsync('UPDATE transactions SET amount=-1')).rejects.toThrow(/Invalid entry/);
  });

  it('rejects unreadable, unrelated and future files before confirmation or backup', async () => {
    const confirm = jest.fn(accept);
    fs.writeFileSync(mockPath(input), 'this is not an SQLite database');
    await expect(restoreDatabase(input, confirm)).rejects.toThrow();
    fs.rmSync(mockPath(input));
    const other = mockOpen('/incoming.db');
    await other.execAsync('CREATE TABLE transactions (id INTEGER)');
    await expect(restoreDatabase(input, confirm)).rejects.toThrow(/缺少/);
    await other.execAsync('CREATE TABLE schema_version (version INTEGER); INSERT INTO schema_version VALUES(999)');
    await other.closeAsync();
    await expect(restoreDatabase(input, confirm)).rejects.toThrow(/版本/);
    expect(confirm).not.toHaveBeenCalled();
    expect(await listLocalBackups()).toEqual([]);
    expect(fs.readdirSync(mockPath('/cache'))).toEqual([]);
  });

  it('blocks overlapping work, cancellation, active transactions and Web Mode', async () => {
    await createBackup();
    await restoreDatabase(input, async () => {
      await expect(exportDatabase()).rejects.toThrow(/正在进行/);
      return false;
    });
    await live.execAsync('BEGIN');
    jest.spyOn(live, 'isInTransactionAsync').mockResolvedValueOnce(true);
    await expect(restoreDatabase(input, accept)).rejects.toThrow(/正在使用/);
    await live.execAsync('ROLLBACK');
    server.mockResolvedValue({ running: true });
    await expect(restoreDatabase(input, accept)).rejects.toThrow(/Web/);
    expect(await listLocalBackups()).toEqual([]);
    expect(await live.getFirstAsync('SELECT name FROM transactions')).toEqual({ name: 'changed' });
  });

  it('rolls back an interruption after copying and keeps a verified pre-restore snapshot', async () => {
    await createBackup();
    server.mockImplementation(async () => {
      if (server.mock.calls.length === 4) {
        expect(isRestoreInProgress()).toBe(true);
        throw new Error('interrupted before commit');
      }
      return { running: false };
    });
    await expect(restoreDatabase(input, accept)).rejects.toThrow(/interrupted/);
    expect(isRestoreInProgress()).toBe(false);
    expect(await live.getFirstAsync('SELECT name FROM transactions')).toEqual({ name: 'changed' });
    await live.execAsync("UPDATE transactions SET name='still writable'");
    expect(await live.getAllAsync('SELECT * FROM ledger_activity')).toHaveLength(3);
    expect(await listLocalBackups()).toHaveLength(1);
  });

  it('restores the recovery snapshot when the live handle fails its final quick_check', async () => {
    await createBackup();
    jest.spyOn(live, 'getFirstAsync').mockResolvedValueOnce({ quick_check: 'failed' });
    await expect(restoreDatabase(input, accept)).rejects.toThrow(/已自动还原/);
    expect(await live.getFirstAsync('SELECT name FROM transactions')).toEqual({ name: 'changed' });
    expect(await verifyDatabase(live, true)).toBe(6);
  });

  it('keeps the recovery file and avoids overwriting a newer commit on late failure', async () => {
    await createBackup();
    jest.spyOn(live, 'getFirstAsync').mockImplementationOnce(async () => {
      await live.execAsync("UPDATE transactions SET name='later commit'");
      throw new Error('read failed');
    });
    await expect(restoreDatabase(input, accept)).rejects.toThrow(/FinanceManager_backup_/);
    expect(await live.getFirstAsync('SELECT name FROM transactions')).toEqual({ name: 'later commit' });
    expect(await listLocalBackups()).toHaveLength(1);
  });

  it('aborts before any change if there is no space for the recovery snapshot', async () => {
    await createBackup();
    jest.spyOn(live, 'runAsync').mockRejectedValueOnce(new Error('disk full'));
    await expect(restoreDatabase(input, accept)).rejects.toThrow(/disk full/);
    expect(await live.getFirstAsync('SELECT name FROM transactions')).toEqual({ name: 'changed' });
    expect(await listLocalBackups()).toEqual([]);
  });

  it('defaults off, runs once a day and only prunes automatic snapshots after success', async () => {
    await runAutomaticBackup();
    expect(await listLocalBackups()).toEqual([]);
    const oldFiles = ['auto_2020', 'auto_2021', 'auto_2022', 'backup_2019']
      .map(prefix => `FinanceManager_${prefix}-01-02T01-02-03-456Z.db`);
    fs.mkdirSync(mockPath('/documents/backups'), { recursive: true });
    for (const name of oldFiles) fs.writeFileSync(mockPath(localBackupUri(name)), 'old');
    const failure = jest.spyOn(live, 'runAsync').mockRejectedValueOnce(new Error('disk full'));
    await expect(saveBackupSettings({ enabled: true, keep: 3 })).rejects.toThrow(/disk full/);
    failure.mockRestore();
    expect(await listLocalBackups()).toHaveLength(4);
    expect(await getBackupSettings()).toEqual({ enabled: true, keep: 3 });
    await runAutomaticBackup();
    await runAutomaticBackup();
    const files = await listLocalBackups();
    expect(files).toHaveLength(4);
    expect(files.map(f => f.name)).not.toContain(oldFiles[0]);
    expect(files.map(f => f.name)).toContain(oldFiles[3]);
    expect(() => localBackupUri('../other.db')).toThrow();
  });
});
