import type { Transaction } from '../database/schemas/Transaction';
import { parseTransactionDate } from '@/utils/transactionDate';
import type { QueryExecutor } from '../database/types';

export type Entry = Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>;

export function validateEntry(entry: Entry) {
  if (!entry.name?.trim()) throw new Error('请填写交易名称');
  if (!Number.isFinite(entry.amount) || entry.amount <= 0) throw new Error('金额必须大于零');
  if (!entry.date || !Number.isFinite(parseTransactionDate(entry.date).getTime())) throw new Error('请检查日期');
  if (entry.type === 'transfer') {
    if (!entry.accountId || !entry.toAccountId || entry.accountId === entry.toAccountId) {
      throw new Error('转出和转入账户必须不同');
    }
    if (entry.budgetId != null || entry.categoryId != null) throw new Error('转账无需分类或预算');
    if (!Number.isFinite(entry.fee ?? 0) || (entry.fee ?? 0) < 0) throw new Error('请检查转账手续费');
  } else {
    if (!['income', 'expense'].includes(entry.type) || !entry.categoryId) throw new Error('请选择收支分类');
    if (entry.toAccountId != null || (entry.fee ?? 0) !== 0) throw new Error('仅转账可指定转入账户和手续费');
  }
}

export interface Activity {
  id: number;
  transactionId: number;
  name: string;
  amount: number;
  source: string;
  batchId: string | null;
  action: 'INSERT' | 'UPDATE' | 'DELETE';
  changedAt: string;
}

export const activityQuery = 'SELECT * FROM ledger_activity ORDER BY id DESC LIMIT 200';
// Recheck the exact batch at deletion time. SQLite runs the uncorrelated
// subqueries once; any edit, deletion or additional import invalidates consent.
export const undoQuery = `DELETE FROM transactions WHERE batchId=? AND source='image'
  AND NOT EXISTS (SELECT 1 FROM ledger_activity WHERE batchId=? AND action <> 'INSERT')
  AND (SELECT COUNT(*) FROM transactions WHERE batchId=? AND source='image')=?`;

export async function readActivity(db: QueryExecutor) {
  return (await db.executeQuery<Activity>(activityQuery)).rows._array;
}

export async function undoImport(db: QueryExecutor, batch: string, count: number) {
  if (!batch || !Number.isSafeInteger(count) || count < 1) throw new Error('无法确认批次');
  const deleted = await db.executeQuery(undoQuery, [batch, batch, batch, count]);
  if (deleted.changes !== count) throw new Error('批次已更改或记录不完整，请逐笔检查。');
}
