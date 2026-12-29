import { expenseAmount, type Transaction } from '../database/schemas/Transaction';
import type { Preferences } from './preferences';
import { parseTransactionDate } from '@/utils/transactionDate';

export function reviewItems(rows: Transaction[], prefs: Preferences, year: number, month: number, now = new Date()) {
  const groups = new Map<string, Transaction[]>();
  for (const row of rows) {
    const d = parseTransactionDate(row.date);
    const key = JSON.stringify([d.getDate(), row.name.trim().toLowerCase(), row.type, row.amount, row.accountId, row.toAccountId]);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const lastDay = new Date(year, month, 0).getDate();
  return {
    reminders: (prefs.reminders ?? []).filter(r =>
      new Date(year, month - 1, Math.min(r.day, lastDay)) <= now &&
      !rows.some(t => t.type === r.type && t.name.toLowerCase().includes(r.name.toLowerCase()))),
    duplicates: [...groups.values()].filter(g => g.length > 1),
    unplanned: rows.filter(t => expenseAmount(t) > 0 && t.budgetId == null).length,
  };
}
