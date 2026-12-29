import { PAYMENT_METHODS, Transaction } from '@/services/database/schemas/Transaction';
import type { Category } from '@/services/database/schemas/Category';
import type { Budget } from '@/services/database/schemas/Budget';
import type { Account } from '@/services/database/schemas/Account';
import type { ExtractedTransaction } from './AIService';
import type { getPreferences } from './preferences';
import { parseTransactionDate } from '@/utils/transactionDate';
import { budgetDate, budgetRange } from '@/utils/budgetDates';

export interface ImportDraft extends Omit<ExtractedTransaction, 'categoryName'> {
  externalId: string;
  categoryId: number | null;
  accountId: number | null;
  toAccountId: number | null;
  budgetId: number | null;
  included: boolean;
}

export type DraftEdit = Partial<Omit<ImportDraft, 'externalId'>>;
export interface ImportContext {
  categories: Pick<Category, 'id' | 'type' | 'name'>[];
  accounts: Pick<Account, 'id' | 'name'>[];
  budgets: Pick<Budget, 'id' | 'name' | 'categoryId' | 'month' | 'accountId' | 'period' | 'startDate' | 'endDate'>[];
  ledger: Pick<Transaction, 'name' | 'type' | 'date' | 'amount' | 'externalId'>[];
}

function transactionDate({ date, time }: ImportDraft): Date | null {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) return null;
  const value = parseTransactionDate(`${date}T${time || '12:00'}:00`);
  return budgetDate(value) === date && (!time || value.getHours() === Number(time.slice(0, 2))) ? value : null;
}

function validMoney(input: string) {
  return /^\d+(\.\d{1,2})?$/.test(input) && Number.isSafeInteger(Math.round(Number(input) * 100));
}

export function matchingBudgets(row: ImportDraft, context: ImportContext) {
  if (row.type === 'transfer' || !row.categoryId || !transactionDate({ ...row, time: '' })) return [];
  return context.budgets.filter(b => {
    if (b.categoryId !== row.categoryId || (b.accountId != null && b.accountId !== row.accountId)) return false;
    const range = budgetRange(b);
    return range.startDate <= row.date && row.date <= range.endDate;
  });
}

function suggestBudget(row: ImportDraft, context: ImportContext) {
  const matches = matchingBudgets(row, context);
  return matches.length === 1 ? matches[0].id : null;
}

export function makeDrafts(
  rows: ExtractedTransaction[], context: ImportContext,
  prefs: Awaited<ReturnType<typeof getPreferences>>, recognitionId: string,
): ImportDraft[] {
  const accountId = context.accounts.find(a => a.id === prefs.defaultAccountId)?.id ?? null;
  return rows.map(({ categoryName, ...row }, i) => {
    const categories = context.categories.filter(c => c.type === row.type);
    const rule = prefs.merchantRules.find(r => r.keyword.trim() &&
      row.name.toLowerCase().includes(r.keyword.trim().toLowerCase()) &&
      categories.some(c => c.id === r.categoryId));
    const draft: ImportDraft = {
      ...row, externalId: `image:${recognitionId}:${i}`, included: false,
      categoryId: rule?.categoryId ?? categories.find(c => c.name === categoryName)?.id ?? null,
      accountId,
      paymentMethod: PAYMENT_METHODS.find(m => m === (row.paymentMethod ?? prefs.defaultPaymentMethod)) ?? null,
      toAccountId: null, budgetId: null,
    };
    draft.budgetId = suggestBudget(draft, context);
    return draft;
  });
}

export function editDraft(row: ImportDraft, changes: DraftEdit, context: ImportContext): ImportDraft {
  const next = { ...row, ...changes };
  if (next.type !== row.type) {
    next.categoryId = null;
    next.toAccountId = null;
    next.fee = '';
  }
  if (next.accountId === next.toAccountId) next.toAccountId = null;
  if (next.categoryId !== row.categoryId || next.date !== row.date ||
      next.accountId !== row.accountId || next.type !== row.type) {
    next.budgetId = suggestBudget(next, context);
  }
  return next;
}

export function validateDraft(row: ImportDraft, context: ImportContext): string | null {
  if (!row.name.trim()) return '请填写交易名称';
  if (!validMoney(row.amount) || Number(row.amount) <= 0) return '请填写大于零的金额，最多两位小数';
  if (!transactionDate(row)) return '请核对日期和时间';
  if (!row.type) return '请选择交易类型';
  for (const id of [row.accountId, row.toAccountId]) {
    if (id != null && !context.accounts.some(a => a.id === id)) return '账户已失效，请重新选择';
  }
  if (row.type === 'transfer') {
    if (!row.accountId || !row.toAccountId || row.toAccountId === row.accountId) return '请选择不同的转出和转入账户';
    if (row.fee && !validMoney(row.fee)) return '请核对转账手续费';
  } else {
    if (!context.categories.some(c => c.id === row.categoryId && c.type === row.type)) return '请选择对应的分类';
    if (row.budgetId != null && !matchingBudgets(row, context).some(b => b.id === row.budgetId)) {
      return '预算已不匹配，请重新选择或取消关联';
    }
  }
  if (row.paymentMethod && !PAYMENT_METHODS.some(m => m === row.paymentMethod)) return '请核对支付方式';
  return null;
}

export function toTransaction(row: ImportDraft, context: ImportContext, batchId: string): Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'> {
  const error = validateDraft(row, context);
  if (error || !row.type) throw new Error(error ?? '交易类型未知');
  const transfer = row.type === 'transfer';
  return {
    type: row.type, name: row.name.trim(), amount: Number(row.amount),
    date: transactionDate(row)!.toISOString(), description: row.description.trim() || null,
    accountId: row.accountId, paymentMethod: row.paymentMethod,
    categoryId: transfer ? null : row.categoryId, budgetId: transfer ? null : row.budgetId,
    toAccountId: transfer ? row.toAccountId : null, fee: transfer ? Number(row.fee || 0) : 0,
    source: 'image', externalId: row.externalId, batchId,
  };
}

function fingerprint(name: string, amount: string | number, day: string, type: ImportDraft['type']) {
  return JSON.stringify([day, Math.round(Number(amount) * 100), type, name.replace(/\s+/g, '').toLowerCase()]);
}

function transferKey(day: string, time: string, amount: string | number, type: ImportDraft['type']) {
  return `${day} ${time} ${Math.round(Number(amount) * 100)} ${type}`;
}

export function indexLedger(ledger: ImportContext['ledger']) {
  const duplicates = new Set<string>();
  const movements = new Set<string>();
  for (const t of ledger) {
    const date = parseTransactionDate(t.date);
    const day = budgetDate(date);
    const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    duplicates.add(fingerprint(t.name, t.amount, day, t.type));
    movements.add(transferKey(day, time, t.amount, t.type));
  }
  return { duplicates, movements };
}

export function reviewDrafts(rows: ImportDraft[], context: ImportContext, ledger = indexLedger(context.ledger)) {
  const movements = new Set(rows.map(row => transferKey(row.date, row.time, row.amount, row.type)));
  const seen = new Set<string>();
  return rows.map(row => {
    const key = fingerprint(row.name, row.amount, row.date, row.type);
    const duplicate = ledger.duplicates.has(key) ? '与账本记录相似' : seen.has(key) ? '与前面的草稿相似' : null;
    seen.add(key);
    const opposite = transferKey(row.date, row.time, row.amount, row.type === 'income' ? 'expense' : 'income');
    const transfer = row.type === 'transfer' || /转账|转入|转出|提现|充值|还款|划转|transfer/i.test(`${row.name} ${row.description}`)
      || (!!row.type && !!row.time && (movements.has(opposite) || ledger.movements.has(opposite)));
    return { row, duplicate, transfer, error: validateDraft(row, context) };
  });
}
