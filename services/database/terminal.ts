import type { QueryExecutor } from './types';

export interface TerminalResult {
  rows: Record<string, unknown>[];
  summary: string;
  changed: boolean;
}

// Use the same serialized connection as the app. The outer SELECT keeps
// CTEs read-only and bounds the number of rows crossing the native bridge.
export async function runTerminalCommand(
  db: QueryExecutor, text: string, confirm: (sql: string) => Promise<boolean>,
): Promise<TerminalResult | null> {
  const sql = text.trim().replace(/;$/, '').trim();
  if (!sql) return null;
  if (/^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql)) {
    if (!await confirm(sql)) return null;
    const result = await db.transaction(tx => tx.executeQuery(sql));
    return { rows: [], summary: `已执行，影响 ${result.changes ?? 0} 行`, changed: true };
  }
  const info = /^pragma\s+table_info\s*\(\s*['"`]?(\w+)['"`]?\s*\)$/i.exec(sql);
  if (!info && !/^(select|with)\b/i.test(sql)) {
    throw new Error('支持 SELECT、WITH、PRAGMA table_info(表名) 和单条 INSERT、UPDATE、DELETE、REPLACE。');
  }
  const result = await db.executeQuery<Record<string, unknown>>(
    info ? 'SELECT * FROM pragma_table_info(?) LIMIT 101' : `SELECT * FROM (\n${sql}\n) LIMIT 101`,
    info ? [info[1]] : [],
  );
  const rows = result.rows._array;
  return { rows: rows.slice(0, 100), summary: rows.length > 100 ? '仅显示前 100 行' : `${rows.length} 行`, changed: false };
}
