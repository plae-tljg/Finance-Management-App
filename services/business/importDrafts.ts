import AsyncStorage from '@react-native-async-storage/async-storage';
import { generateId } from '@/utils/aiStorage';
import { ImportContext, ImportDraft, reviewDrafts, toTransaction } from './importReview';
import type { useTransactionService } from './TransactionService';

const key = 'finance.imageDrafts.v1';
// Persist editable fields only. In particular, picker assets, provider settings
// and the original model response must never enter the draft cache.
const fields: (keyof ImportDraft)[] = [
  'externalId', 'name', 'amount', 'type', 'date', 'time', 'description', 'fee',
  'categoryId', 'accountId', 'toAccountId', 'budgetId', 'paymentMethod', 'included',
];

let pending = Promise.resolve();
function serial<T>(task: () => Promise<T>) {
  const result = pending.then(task);
  pending = result.then(() => undefined, () => undefined);
  return result;
}

async function read(): Promise<ImportDraft[]> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return [];
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows) || rows.some(row => !row?.externalId || !fields.every(f => f in row))) {
    throw new Error('草稿数据不完整');
  }
  return rows;
}

function write(rows: ImportDraft[]) {
  return rows.length ? AsyncStorage.setItem(key, JSON.stringify(rows, fields)) : AsyncStorage.removeItem(key);
}

export async function getPendingImportCount(): Promise<number> {
  return serial(async () => (await read()).length);
}

function unposted(rows: ImportDraft[], context: ImportContext) {
  const posted = new Set(context.ledger.map(t => t.externalId));
  return rows.filter(row => !posted.has(row.externalId));
}

export function restoreDrafts(loadContext: () => Promise<ImportContext>) {
  return serial(async () => {
    const [saved, context] = await Promise.all([read(), loadContext()]);
    const rows = unposted(saved, context);
    if (saved.length !== rows.length) await write(rows);
    return { rows, context };
  });
}

export function saveDrafts(rows: ImportDraft[]) {
  return serial(() => write(rows));
}

export function importSelected(
  rows: ImportDraft[],
  reviewed: ImportContext,
  loadContext: () => Promise<ImportContext>,
  create: ReturnType<typeof useTransactionService>['createTransaction'],
  progress: (current: number) => void,
) {
  return serial(async () => {
    const [saved, context] = await Promise.all([read(), loadContext()]);
    if (JSON.stringify(saved, fields) !== JSON.stringify(rows, fields)) {
      throw new Error('草稿有变动，请重新打开导入页面。');
    }
    const remaining = unposted(rows, context);
    const before = new Map(reviewDrafts(rows, reviewed).map(r => [r.row.externalId, r]));
    const selected = reviewDrafts(remaining, context).filter(r => r.row.included);
    const changed = selected.some(r => {
      const old = before.get(r.row.externalId);
      return r.error || r.duplicate !== old?.duplicate || r.transfer !== old?.transfer;
    });
    if (changed || remaining.length !== rows.length) {
      await write(remaining);
      return { rows: remaining, context, message: '账本或预算已变动，请核对后重新确认。' };
    }
    // A retry gets a new undo group, but keeps the unique ID of each draft.
    const batchId = `image:${generateId()}`;
    const posted = new Set<string>();
    const ledger = [...context.ledger];
    const failures: string[] = [];
    for (const { row } of selected) {
      try {
        const created = await create(toTransaction(row, context, batchId));
        if (!created) throw new Error();
        posted.add(row.externalId);
        ledger.push(created);
      } catch {
        failures.push(row.name);
      }
      progress(posted.size + failures.length);
    }
    const next = remaining.filter(row => !posted.has(row.externalId));
    // If writing fails or the app closes mid-import, restoreDrafts reconciles
    // against the ledger before any further attempt.
    await write(next);
    const message = `已入账 ${posted.size} 笔。` +
      (failures.length ? `${failures.length} 笔未确认成功，已保留草稿：${failures.join('、')}` : '');
    return { rows: next, context: { ...context, ledger }, message };
  });
}
