import type { SQLiteDatabase } from 'expo-sqlite';
import { effectiveVersion, migrateLedger } from './ledgerMigration';
import { CURRENT_SCHEMA_VERSION as currentVersion, SCHEMAS } from './schemas';

type Database = Pick<SQLiteDatabase, 'execAsync' | 'runAsync' | 'getAllAsync' | 'getFirstAsync'>;
const tables = [...Object.keys(SCHEMAS), 'budget_revisions', 'ledger_activity', 'schema_version'];
const identifier = (name: string) => `"${name.replace(/"/g, '""')}"`;
const managed = tables.map(table => `'${table}'`).join(',');

// Versions before v3 have no accounts/goals, and before v4 no accountId.
const core = {
  categories: ['id', 'name', 'type', 'icon'],
  budgets: ['id', 'name', 'categoryId', 'amount', 'month'],
  transactions: ['id', 'amount', 'date', 'type', 'categoryId', 'budgetId'],
};
const ledger = {
  ...core,
  budgets: [...core.budgets, 'originalAmount'],
  transactions: [...core.transactions, 'name', 'accountId', 'toAccountId', 'fee', 'source', 'paymentMethod', 'externalId', 'batchId'],
  accounts: ['id', 'name', 'type', 'balance', 'trackingEnabled'],
  account_monthly_balances: ['id', 'accountId', 'year', 'month', 'openingBalance', 'closingBalance', 'openingConfirmed', 'closingConfirmed'],
  goals: ['id', 'name', 'targetAmount', 'currentAmount', 'icon', 'color', 'isActive'],
  budget_defaults: ['id', 'categoryId', 'amount'],
  budget_revisions: ['id', 'budgetId', 'oldAmount', 'newAmount'],
  ledger_activity: ['id', 'transactionId', 'action', 'source', 'batchId', 'name', 'amount', 'type'],
};

async function columns(db: Database, table: string, schema: 'main' | 'incoming' = 'main') {
  const rows = await db.getAllAsync<{ name: string }>(`PRAGMA ${schema}.table_info(${identifier(table)})`);
  return rows.map(row => row.name);
}

export async function verifyDatabase(db: Database, requireCurrent = false) {
  const check = await db.getFirstAsync<{ quick_check: string }>('PRAGMA main.quick_check(1)');
  if (check?.quick_check !== 'ok') throw new Error('数据库完整性检查失败');
  const rows = await db.getAllAsync<{ name: string }>(
    "SELECT name FROM main.sqlite_master WHERE type='table' AND rootpage > 0"
  );
  const names = new Set(rows.map(row => row.name));
  const recorded = names.has('schema_version')
    ? (await db.getFirstAsync<{ version: number }>('SELECT MAX(version) AS version FROM main.schema_version'))?.version ?? 1
    : 1;
  const version = await effectiveVersion(db, names, recorded);
  if (!Number.isInteger(version) || version < 1 || version > currentVersion ||
      (requireCurrent && version !== currentVersion)) {
    throw new Error('数据库版本不兼容，请检查备份或更新应用');
  }
  for (const [table, required] of Object.entries(version === currentVersion ? ledger : core)) {
    const fields = names.has(table) ? await columns(db, table) : [];
    if (!required.every(field => fields.includes(field))) {
      throw new Error(`备份缺少必要的表或字段：${table}`);
    }
  }
  return version;
}

/** Only run on the disposable copy. Never install triggers or views from an import. */
export async function prepareCandidate(db: Database) {
  await db.execAsync('PRAGMA trusted_schema=OFF');
  const version = await verifyDatabase(db);
  const objects = await db.getAllAsync<{ type: string; name: string; rootpage: number }>(
    "SELECT type, name, rootpage FROM sqlite_master WHERE type IN ('table','view','trigger')"
  );
  for (const object of objects) {
    if (object.type === 'trigger') {
      await db.execAsync(`DROP TRIGGER main.${identifier(object.name)}`);
    } else if (object.type === 'table' && object.rootpage && object.name === 'bank_balances' && version < currentVersion) {
      continue;
    } else if (object.type === 'table' && object.rootpage && ['recurring_transactions', 'transaction_tags', 'tags'].includes(object.name)) {
      const row = await db.getFirstAsync(`SELECT 1 FROM ${identifier(object.name)} LIMIT 1`);
      if (row) throw new Error('旧版备份含额外标签或定期交易，为避免丢失数据已停止恢复');
    } else if (object.type !== 'table' || !object.rootpage ||
      (!tables.includes(object.name) && !object.name.startsWith('sqlite_') && object.name !== 'android_metadata')) {
      throw new Error('备份包含不支持的数据库结构');
    }
  }
  if (version < currentVersion) {
    // Use exactly the same migration as startup, without rebinding the app.
    await migrateLedger(db);
    await verifyDatabase(db, true);
  }
  const row = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM main.transactions');
  if (!row) throw new Error('无法读取备份记录');
  return { version, count: row.count };
}

// SDK 52 (expo-sqlite 15.1) has no backupDatabaseAsync. ATTACH on a
// dedicated connection keeps other handles valid, including in WAL mode.
// The caller closes the connection (and thus detaches the private copy).
export async function replaceLedger(
  writer: Database,
  candidatePath: string,
  saveRecovery: () => Promise<string>,
  assertOffline: () => Promise<void>,
) {
  await writer.execAsync('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=OFF');
  await writer.runAsync('ATTACH DATABASE ? AS incoming', candidatePath);
  await writer.execAsync('BEGIN IMMEDIATE');
  try {
    // Hold the writer lock across the snapshot and replacement. Another
    // connection can still read the last commit for VACUUM INTO.
    await assertOffline();
    const recovery = await saveRecovery();
    // Replay must preserve legacy references, original budgets and history.
    // Reuse only the live app's own triggers, inside the same transaction.
    const triggers = await writer.getAllAsync<{ name: string; sql: string }>(
      "SELECT name, sql FROM main.sqlite_master WHERE type='trigger'"
    );
    for (const { name } of triggers) await writer.execAsync(`DROP TRIGGER main.${identifier(name)}`);
    for (const table of tables) {
      const source = await columns(writer, table, 'incoming');
      const target = await columns(writer, table);
      // Preserve the extra description column from the v5 spreadsheet importer.
      if (table === 'goals' && source.includes('description') && !target.includes('description')) {
        await writer.execAsync('ALTER TABLE main.goals ADD COLUMN description TEXT');
        target.push('description');
      }
      if (!source.length || source.some(field => !target.includes(field))) {
        throw new Error(`备份字段不兼容：${table}`);
      }
      const name = identifier(table);
      const fields = source.map(identifier).join(',');
      await writer.execAsync(`
        DELETE FROM main.${name};
        INSERT INTO main.${name} (${fields}) SELECT ${fields} FROM incoming.${name};
      `);
      const result = await writer.getFirstAsync<{ matches: number }>(
        `SELECT (SELECT COUNT(*) FROM main.${name}) = (SELECT COUNT(*) FROM incoming.${name}) AS matches`
      );
      if (!result?.matches) throw new Error(`恢复记录数不匹配：${table}`);
    }
    await writer.execAsync(`
      DELETE FROM main.sqlite_sequence WHERE name IN (${managed});
      INSERT INTO main.sqlite_sequence(name, seq)
        SELECT name, seq FROM incoming.sqlite_sequence WHERE name IN (${managed});
    `);
    for (const { sql } of triggers) await writer.execAsync(sql);
    await verifyDatabase(writer, true);
    await assertOffline();
    await writer.execAsync('COMMIT');
    return recovery;
  } catch (error) {
    await writer.execAsync('ROLLBACK').catch(() => {
      // SQLITE_FULL and some I/O errors already roll back the transaction.
      // Closing the dedicated writer also rolls back any unfinished work.
    });
    throw error;
  }
}
