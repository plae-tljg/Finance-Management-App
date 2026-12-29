import { cashTotals, monthKey, reportPeriod, shiftMonth, spendingInsights, suggestBudgets, yearBreakdown } from '@/services/business/insights';
import { confirmPlan, preparePlan, type PlanService } from '@/components/finance/review/plan';
import type { Budget } from '@/services/database/schemas/Budget';
import type { Category } from '@/services/database/schemas/Category';
import type { Transaction } from '@/services/database/schemas/Transaction';

const item: Transaction = {
  id: 1, name: '咖啡', amount: 12.5, description: null, date: '2026-01-03 23:59:59',
  categoryId: 1, accountId: 1, budgetId: 2, type: 'expense', paymentMethod: '微信支付',
  createdAt: '', updatedAt: '',
};
const category: Category = {
  id: 1, name: '餐饮', type: 'expense', icon: '', sortOrder: 1,
  isDefault: true, isActive: true, createdAt: '', updatedAt: '',
};
const budget: Budget = {
  id: 2, categoryId: 1, amount: 30, originalAmount: 20, name: '餐饮', description: null,
  month: '2026-01', startDate: '2026-01-01', endDate: '2026-01-31', period: 'monthly',
  createdAt: '', updatedAt: '', isRegular: false, isBudgetExceeded: false, accountId: null,
};
const transfer: Transaction = {
  ...item, type: 'transfer', amount: 900, fee: 1.25, categoryId: null, budgetId: null,
  paymentMethod: null, toAccountId: 2,
};

it('separates principal, fees, income and purchases in totals, coverage, habits and comparisons', () => {
  const report = spendingInsights([
    item,
    { ...item, name: ' 咖啡 ', amount: 20, date: '2026-01-05' },
    { ...item, name: '超市', amount: 66.25, paymentMethod: '支付宝', categoryId: null, budgetId: null },
    transfer, { ...transfer, fee: 0 }, { ...item, type: 'income', amount: 200 },
  ], [{ ...item, date: '2025-12-22' }], [budget], [category]);
  expect(report).toMatchObject({
    income: 200, expense: 100, balance: 100, prior: { expense: 12.5 }, expenseCount: 4,
    coverage: 0.75, missing: 1, small: { count: 2, amount: 32.5 }, weekend: { count: 2, amount: 78.75 },
    unplanned: { amount: 67.5, count: 2 }, fees: { amount: 1.25, count: 1 },
  });
  expect(report.methods).toMatchObject([
    { name: '支付宝', amount: 66.25, count: 1, previous: 0 },
    { name: '微信支付', amount: 32.5, count: 2, average: 16.25, share: 0.325, previous: 12.5 },
    { name: null, amount: 1.25, count: 1 },
  ]);
  expect(report.merchants[0]).toMatchObject({ name: '咖啡', count: 2, amount: 32.5 });
  expect(report.recurring).toMatchObject([{ name: '咖啡', amount: 12.5, count: 1 }]);
  expect(report.breakdown).toMatchObject([
    { id: null, name: '未分类', amount: 66.25 },
    { id: 1, amount: 32.5, previous: 12.5 },
    { id: 'transfer', amount: 1.25 },
  ]);
});

it('handles zero activity, blank methods and cents without fabricating coverage or original budgets', () => {
  expect(spendingInsights([], [], [], [])).toMatchObject({
    coverage: null, expense: 0, methods: [], hasPrevious: false, small: { share: 0, average: 0 },
  });
  expect(spendingInsights([{ ...item, paymentMethod: '  ' }], [], [{ ...budget, originalAmount: null }], []))
    .toMatchObject({ missing: 1, coverage: 0, budget: { original: null, amount: 30 } });
  expect(cashTotals([{ ...item, amount: 0.1 }, { ...item, amount: 0.2 }])).toEqual({
    income: 0, expense: 0.3, balance: -0.3,
  });
});

it('includes the last local second of December and groups UTC instants by local calendar year', () => {
  const before = new Date(2025, 11, 31, 23, 59, 59).toISOString();
  const after = new Date(2026, 0, 1, 0, 0, 1).toISOString();
  const rows = [
    { ...item, date: before }, { ...item, date: '2025-12-31 23:59:59' },
    { ...transfer, date: after }, { ...item, type: 'income' as const, date: '2026-01-01' },
    { ...item, date: 'bad' },
  ];
  const first = yearBreakdown(rows, 2025);
  const second = yearBreakdown(rows, 2026);
  expect(first).toMatchObject({ totalExpense: 25, transactionCount: 2 });
  expect(first.months[11].expense).toBe(25);
  expect(second).toMatchObject({ totalIncome: 12.5, totalExpense: 1.25, transactionCount: 2 });
  expect(second.months[0].balance).toBe(11.25);
  const period = reportPeriod({ year: '2026', month: '1' });
  expect(monthKey(shiftMonth(period, -1))).toBe('2025-12');
  expect(shiftMonth({ year: 2025, month: 12 }, 1)).toEqual(period);
  expect(reportPeriod({ year: 'invalid', month: '13' }, new Date(2026, 0, 31))).toEqual(period);
});

it('combines multiple budget rows, ignores income plans and only suggests active expense categories', () => {
  const categories: Category[] = [
    category, { ...category, id: 2, name: '工资', type: 'income' },
    { ...category, id: 3, name: '旧分类', isActive: false }, { ...category, id: 4, name: '交通' },
  ];
  const summary = spendingInsights([item, { ...item, categoryId: 3 }], [{ ...item, amount: 30 }],
    [budget, { ...budget, id: 3, amount: 10, originalAmount: 5 }, { ...budget, categoryId: 2 }], categories);
  expect(summary.budget).toEqual({ original: 25, amount: 40, count: 2 });
  expect(summary.breakdown.find(c => c.id === 1)?.budget).toEqual(summary.budget);
  const suggestions = suggestBudgets(summary, categories, [{ ...budget, categoryId: 4 }]);
  expect(suggestions).toMatchObject([
    { name: '餐饮', suggested: 21.25, existing: null }, { name: '交通', existing: 30 },
  ]);
  expect(preparePlan(suggestions, { 1: '10.50', 4: '20' }).lines).toEqual([{ name: '餐饮', categoryId: 1, amount: 10.5 }]);
  expect(preparePlan(suggestions, { 1: ' ' }).lines).toEqual([]);
  for (const text of ['-3', '1.005', '0', '1e8', 'NaN']) {
    expect(preparePlan(suggestions, { 1: text }).error).toBeTruthy();
  }
});

it('rechecks existing budgets and safely resumes after a partial write in a leap month', async () => {
  const saved: Budget[] = [{ ...budget, categoryId: 2 }];
  let interrupted = false;
  const service: PlanService = {
    getBudgetsByMonth: jest.fn(async () => saved),
    createBudget: jest.fn(async input => {
      if (input.categoryId === 3 && !interrupted) {
        interrupted = true;
        throw new Error('offline');
      }
      const created = { ...budget, ...input };
      saved.push(created);
      return created;
    }),
  };
  const lines = [1, 2, 3].map(categoryId => ({ categoryId, name: '预算', amount: 45.67 }));
  const period = { year: 2028, month: 2 };
  await expect(confirmPlan(service, period, lines)).rejects.toThrow('offline');
  expect(await confirmPlan(service, period, lines)).toBe(1);
  expect(await confirmPlan(service, period, lines)).toBe(0);
  expect(saved.map(row => row.categoryId)).toEqual([2, 1, 3]);
  expect(saved[0].amount).toBe(30);
  expect(saved[1]).toMatchObject({ month: '2028-02', startDate: '2028-02-01', endDate: '2028-02-29', amount: 45.67 });
});
