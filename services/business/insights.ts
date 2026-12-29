import type { Budget } from '@/services/database/schemas/Budget';
import type { Category } from '@/services/database/schemas/Category';
import { expenseAmount, type Transaction } from '@/services/database/schemas/Transaction';
import { parseTransactionDate } from '@/utils/transactionDate';

export interface Period { year: number; month: number }

export function reportPeriod(params: { year?: unknown; month?: unknown }, today = new Date()): Period {
  const year = Number(params.year);
  const month = Number(params.month);
  return {
    year: Number.isInteger(year) && year >= 1000 && year <= 9999 ? year : today.getFullYear(),
    month: Number.isInteger(month) && month >= 1 && month <= 12 ? month : today.getMonth() + 1,
  };
}

export function shiftMonth({ year, month }: Period, offset: number): Period {
  const date = new Date(year, month - 1 + offset, 1);
  return { year: date.getFullYear(), month: date.getMonth() + 1 };
}

export function monthKey({ year, month }: Period) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

const cents = (amount: number) => Math.round(amount * 100);
export function sumMoney<T>(rows: T[], value: (row: T) => number) {
  return rows.reduce((total, row) => total + cents(value(row)), 0) / 100;
}

export function cashTotals(rows: Transaction[]) {
  const income = sumMoney(rows, t => t.type === 'income' ? t.amount : 0);
  const expense = sumMoney(rows, expenseAmount);
  return { income, expense, balance: (cents(income) - cents(expense)) / 100 };
}

export function yearBreakdown(rows: Transaction[], year: number) {
  const months = Array.from({ length: 12 }, () => [] as Transaction[]);
  const inYear = rows.filter(row => {
    const date = parseTransactionDate(row.date);
    if (date.getFullYear() !== year) return false;
    months[date.getMonth()].push(row);
    return true;
  });
  const { income, expense, balance } = cashTotals(inYear);
  return {
    year, totalIncome: income, totalExpense: expense, balance, transactionCount: inYear.length,
    months: months.map((items, index) => ({ month: index + 1, ...cashTotals(items) })),
  };
}

function groupBy<T, K>(items: T[], keyOf: (item: T) => K) {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

function stats(rows: Transaction[], total: number) {
  const amount = sumMoney(rows, expenseAmount);
  const count = rows.length;
  return {
    amount, count, average: count ? amount / count : 0,
    share: total > 0 ? amount / total : 0,
  };
}

export const SMALL_PURCHASE = 20;
const merchant = (t: Transaction) => t.name.trim().replace(/\s+/g, ' ').toLowerCase();
const signature = (t: Transaction) => JSON.stringify([merchant(t), cents(t.amount)]);
const method = (t: Transaction) => t.paymentMethod?.trim() || null;
const spendingCategory = (t: Transaction) => t.type === 'transfer' ? 'transfer' as const : t.categoryId;

function budgetTotals(budgets: Budget[]) {
  return {
    amount: sumMoney(budgets, b => b.amount),
    original: budgets.some(b => b.originalAmount == null)
      ? null : sumMoney(budgets, b => b.originalAmount ?? 0),
    count: budgets.length,
  };
}

/** Inputs are local calendar months. Fees affect cash totals but aren't purchases. */
export function spendingInsights(
  rows: Transaction[], previous: Transaction[], budgets: Budget[], categories: Category[],
) {
  const current = cashTotals(rows);
  const prior = cashTotals(previous);
  const expenses = rows.filter(t => expenseAmount(t) > 0);
  const purchases = expenses.filter(t => t.type === 'expense');
  const pastExpenses = previous.filter(t => expenseAmount(t) > 0);
  const pastMethods = groupBy(pastExpenses, method);
  const methods = Array.from(groupBy(expenses, method), ([name, items]) => ({
    name, ...stats(items, current.expense),
    previous: sumMoney(pastMethods.get(name) ?? [], expenseAmount),
  })).sort((a, b) => b.amount - a.amount);
  const missing = methods.find(item => item.name === null)?.count ?? 0;
  const byName = groupBy(purchases.filter(t => merchant(t)), merchant);
  const merchants = Array.from(byName.values(), items => ({
    name: items[0].name.trim(), ...stats(items, current.expense),
  })).sort((a, b) => b.count - a.count || b.amount - a.amount);
  const pastSignatures = new Set(previous.filter(t => t.type === 'expense').map(signature));
  const recurring = Array.from(groupBy(
    purchases.filter(t => merchant(t) && pastSignatures.has(signature(t))), signature,
  ).values(), items => ({ name: items[0].name.trim(), ...stats(items, current.expense) }))
    .sort((a, b) => b.amount - a.amount);

  const names = new Map(categories.map(c => [c.id, c.name]));
  const incomeIds = new Set(categories.filter(c => c.type === 'income').map(c => c.id));
  const plans = budgets.filter(b => !incomeIds.has(b.categoryId));
  const byCategory = groupBy(expenses, spendingCategory);
  const pastCategories = groupBy(pastExpenses, spendingCategory);
  const byPlan = groupBy(plans, b => b.categoryId);
  const ids = new Set([...byCategory.keys(), ...byPlan.keys(), ...pastCategories.keys()]);
  const breakdown = Array.from(ids, id => ({
    id, name: id === 'transfer' ? '转账手续费' : id == null ? '未分类' : names.get(id) || `类别 ${id}`,
    ...stats(byCategory.get(id) ?? [], current.expense),
    previous: sumMoney(pastCategories.get(id) ?? [], expenseAmount),
    budget: budgetTotals(typeof id === 'number' ? byPlan.get(id) ?? [] : []),
  })).sort((a, b) => b.amount - a.amount);

  return {
    ...current, prior, hasPrevious: previous.length > 0,
    expenseCount: expenses.length, methods, missing,
    coverage: expenses.length ? (expenses.length - missing) / expenses.length : null,
    small: stats(purchases.filter(t => t.amount <= SMALL_PURCHASE), current.expense),
    weekend: stats(purchases.filter(t => [0, 6].includes(parseTransactionDate(t.date).getDay())), current.expense),
    unplanned: stats(expenses.filter(t => t.budgetId == null), current.expense),
    fees: stats(expenses.filter(t => t.type === 'transfer'), current.expense),
    merchants, recurring, breakdown, budget: budgetTotals(plans),
  };
}

export type SpendingInsights = ReturnType<typeof spendingInsights>;

export function suggestBudgets(report: SpendingInsights, categories: Category[], next: Budget[]) {
  const existing = groupBy(next, b => b.categoryId);
  const byId = new Map(report.breakdown.map(c => [c.id, c]));
  return categories.filter(c => c.type === 'expense' && c.isActive).map(({ id, name }) => {
    const row = byId.get(id);
    const spent = row?.amount ?? 0;
    const previous = row?.previous ?? 0;
    const base = row?.budget.amount ?? 0;
    const both = previous > 0 && spent > 0;
    const suggested = both ? Math.round((cents(spent) + cents(previous)) / 2) / 100
      : spent || previous || base;
    const reason = both ? '两月平均' : spent ? '本月支出' : previous ? '上月支出' : '本月预算';
    return {
      categoryId: id, name, suggested, reason,
      existing: existing.has(id) ? sumMoney(existing.get(id) ?? [], b => b.amount) : null,
    };
  }).filter(item => item.suggested > 0 || item.existing != null);
}
