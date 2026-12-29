import type { Budget } from '@/services/database/schemas/Budget';
import { parseTransactionDate } from './transactionDate';

const pad = (n: number) => String(n).padStart(2, '0');

export function budgetDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Budget boundaries are inclusive local calendar dates. Only transactions
// represent instants, which may have a different UTC and local calendar day.
export function budgetPeriod(date: Date, period: Budget['period']) {
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();
  const start = period === 'monthly' || period === 'yearly' ? new Date(year, month, 1) : date;
  const end = period === 'monthly' ? new Date(year, month + 1, 0)
    : period === 'yearly' ? new Date(year + 1, month, 0)
    : period === 'weekly' ? new Date(year, month, day + 6)
    : date;
  return { month: budgetDate(start).slice(0, 7), startDate: budgetDate(start), endDate: budgetDate(end) };
}

export function budgetRange(budget: Pick<Budget, 'month' | 'period' | 'startDate' | 'endDate'>) {
  // Older monthly forms saved a rolling interval starting on the creation day.
  // The assigned month still determines which transactions can use that budget.
  if (budget.period === 'monthly' && /^\d{4}-(0[1-9]|1[0-2])$/.test(budget.month)) {
    return budgetPeriod(parseTransactionDate(`${budget.month}-01`), 'monthly');
  }
  return {
    month: budget.month,
    startDate: budgetDate(parseTransactionDate(budget.startDate)),
    endDate: budgetDate(parseTransactionDate(budget.endDate)),
  };
}
