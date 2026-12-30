import React from 'react';
import { Alert } from 'react-native';
import { act, create } from 'react-test-renderer';
import { useTransactionForm } from '@/hooks/useTransactionForm';
import type { Transaction } from '@/services/database/schemas/Transaction';
import { defaultFundingAccount } from '@/services/database/schemas/Account';

const mockTransactions = { createTransaction: jest.fn(), updateTransaction: jest.fn() };
const mockAccounts = {
  getAccounts: jest.fn(async () => [{ id: 4 }, { id: 8 }]),
  adjustAccountBalance: jest.fn(),
};
const mockBudgets = { getBudgetsByCategory: jest.fn() };
const mockCategories = {
  getCategoryById: async (id: number) => ({ type: 'expense', name: id === 9 ? '餐饮' : '交通' }),
};
const mockPreferences = jest.fn();

jest.mock('@/hooks/useDatabaseSetup', () => ({ useDatabaseSetup: () => ({ isReady: true }) }));
jest.mock('@/services/business/preferences', () => ({ getPreferences: () => mockPreferences() }));
jest.mock('@/services/business/TransactionService', () => ({ useTransactionService: () => mockTransactions }));
jest.mock('@/services/business/AccountService', () => ({ useAccountService: () => mockAccounts }));
jest.mock('@/services/business/BudgetService', () => ({ useBudgetService: () => mockBudgets }));
jest.mock('@/services/business/CategoryService', () => ({ useCategoryService: () => mockCategories }));

const meal: Transaction = {
  id: 3, name: '早餐', description: '  旧备注  ', categoryId: 9, accountId: 4, budgetId: 5,
  date: '2024-02-29 09:20:01', paymentMethod: '支付宝', type: 'expense', amount: 12.5,
  source: 'image', batchId: 'batch', externalId: 'order', createdAt: '', updatedAt: '',
};
const plan = { id: 5, accountId: 4, categoryId: 9, period: 'monthly', month: '2024-02' };

async function mount(options: Parameters<typeof useTransactionForm>[0] = {}) {
  let form!: ReturnType<typeof useTransactionForm>;
  function Harness() {
    form = useTransactionForm(options);
    return null;
  }
  let tree!: ReturnType<typeof create>;
  await act(async () => { tree = create(<Harness />); });
  return {
    get form() { return form; },
    async save(expected = true) {
      await act(async () => { expect(await form.submit()).toBe(expected); });
    },
    close() { act(() => tree.unmount()); },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPreferences.mockResolvedValue({ defaultAccountId: 4, defaultPaymentMethod: '微信支付' });
  mockTransactions.createTransaction.mockResolvedValue({ id: 90 });
  mockTransactions.updateTransaction.mockResolvedValue(true);
  mockBudgets.getBudgetsByCategory.mockResolvedValue([plan]);
});

it('selects the active bank on new entries without overriding user choices or prior records', async () => {
  const accounts = [
    { id: 1, name: '现金', type: 'cash' as const },
    { id: 2, name: '银行卡', type: 'bank' as const },
    { id: 3, name: '旧卡', type: 'bank' as const, isActive: false },
  ];
  mockAccounts.getAccounts.mockResolvedValueOnce(accounts);
  mockPreferences.mockResolvedValueOnce({ merchantRules: [] });
  const newEntry = await mount();
  expect(newEntry.form.selectedAccount).toBe(2);
  newEntry.close();
  mockAccounts.getAccounts.mockResolvedValueOnce(accounts);
  mockPreferences.mockResolvedValueOnce({ defaultAccountId: null });
  const unknown = await mount();
  expect(unknown.form.selectedAccount).toBeNull();
  unknown.close();
  mockAccounts.getAccounts.mockResolvedValueOnce(accounts);
  const edit = await mount({ transaction: { ...meal, accountId: null } });
  expect(edit.form.selectedAccount).toBeNull();
  edit.close();
  expect(defaultFundingAccount(accounts, 1)?.id).toBe(1);
  expect(defaultFundingAccount(accounts, 3)).toBeUndefined();
  expect(defaultFundingAccount([...accounts, { id: 9, name: '工资卡', type: 'bank' }], undefined)).toBeUndefined();
  expect(defaultFundingAccount([...accounts, { id: 9, name: '银行账户', type: 'bank' }], undefined)?.id).toBe(9);
});

it('names fresh entries from the current category, including after clearing and reselecting', async () => {
  const screen = await mount();
  expect(screen.form.templateMode).toBe(true);
  await act(async () => {
    screen.form.setAmount('12');
    screen.form.setSelectedCategory(9, '餐饮');
  });
  expect(screen.form.name).toBe('餐饮');
  await act(async () => { screen.form.setSelectedCategory(null); });
  expect(screen.form.name).toBe('');
  await act(async () => { screen.form.setSelectedCategory(10, '交通'); });
  expect(screen.form.name).toBe('交通');
  await screen.save();
  expect(mockTransactions.createTransaction).toHaveBeenCalledWith(expect.objectContaining({
    name: '交通', categoryId: 10,
  }));
  expect(screen.form.name).toBe('');
  expect(screen.form.templateMode).toBe(true);
  screen.close();
});

it('preserves a manual name and notes across template switches, then resets after saving', async () => {
  const screen = await mount();
  await act(async () => { screen.form.setSelectedCategory(9, '餐饮'); });
  act(() => screen.form.setTemplateMode(false));
  expect(screen.form.name).toBe('餐饮');
  act(() => {
    screen.form.setName('周末聚会');
    screen.form.setDescription('和朋友');
    screen.form.setAmount('50');
  });
  act(() => screen.form.setTemplateMode(true));
  expect(screen.form.name).toBe('餐饮');
  act(() => screen.form.setTemplateMode(false));
  await act(async () => { screen.form.refresh(); });
  expect(screen.form.templateMode).toBe(false);
  await screen.save();
  expect(mockTransactions.createTransaction).toHaveBeenCalledWith(expect.objectContaining({
    name: '周末聚会', description: '和朋友',
  }));
  expect(screen.form.templateMode).toBe(true);
  screen.close();
});

it('uses defaults once, respects explicit unknowns and never adjusts the balance from the form', async () => {
  const screen = await mount();
  expect(screen.form.selectedAccount).toBe(4);
  expect(screen.form.paymentMethod).toBe('微信支付');
  await act(async () => {
    screen.form.setAmount('18.50');
    screen.form.setDate(new Date(2024, 1, 12));
    screen.form.setSelectedCategory(9);
  });
  expect(screen.form.selectedBudget).toBe(5);
  await act(async () => {
    screen.form.setSelectedAccount(null);
    screen.form.setPaymentMethod('支付宝');
    screen.form.refresh();
  });
  expect(screen.form.selectedBudget).toBeNull();
  await screen.save();
  expect(mockTransactions.createTransaction).toHaveBeenCalledWith(expect.objectContaining({
    type: 'expense', categoryId: 9, name: '餐饮', budgetId: null, accountId: null, paymentMethod: '支付宝', amount: 18.5,
  }));
  expect(mockAccounts.adjustAccountBalance).not.toHaveBeenCalled();
  expect(screen.form.selectedAccount).toBe(4);
  screen.close();
});

it('rejects same-account and negative-fee transfers and saves a valid transfer once', async () => {
  const screen = await mount();
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  act(() => {
    screen.form.setType('transfer');
    screen.form.setAmount('100');
    screen.form.setToAccountId(4);
  });
  await screen.save(false);
  act(() => {
    screen.form.setToAccountId(8);
    screen.form.setFee('-1');
  });
  await screen.save(false);
  act(() => screen.form.setFee('1.20'));
  await act(async () => {
    expect(await Promise.all([screen.form.submit(), screen.form.submit()])).toEqual([true, false]);
  });
  expect(mockTransactions.createTransaction).toHaveBeenCalledTimes(1);
  expect(mockTransactions.createTransaction).toHaveBeenCalledWith(expect.objectContaining({
    type: 'transfer', name: '转账', accountId: 4, toAccountId: 8, amount: 100, fee: 1.2,
    paymentMethod: '微信支付', categoryId: null, budgetId: null,
  }));
  expect(mockAccounts.adjustAccountBalance).not.toHaveBeenCalled();
  alert.mockRestore();
  screen.close();
});

it('clears incompatible account-specific budgets and changes only the edited columns', async () => {
  const screen = await mount({ transaction: meal });
  expect(screen.form.templateMode).toBe(false);
  expect(screen.form.name).toBe(meal.name);
  expect(mockPreferences).not.toHaveBeenCalled();
  act(() => {
    screen.form.setPaymentMethod(null);
    screen.form.setSelectedAccount(8);
  });
  await screen.save();
  expect(mockTransactions.updateTransaction).toHaveBeenCalledWith(3, {
    budgetId: null, accountId: 8, paymentMethod: null,
  });
  screen.close();
});

it('keeps the existing payment method while converting an expense to a transfer', async () => {
  const screen = await mount({ transaction: meal });
  act(() => {
    screen.form.setType('transfer');
    screen.form.setToAccountId(8);
    screen.form.setFee('0.65');
  });
  await screen.save();
  expect(mockTransactions.updateTransaction).toHaveBeenCalledWith(3, {
    type: 'transfer', budgetId: null, categoryId: null, toAccountId: 8, fee: 0.65,
  });
  screen.close();
});

it('reuses a transaction with a current date, no stale budget or import identity', async () => {
  const now = Date.now();
  const screen = await mount({ reuse: meal });
  expect(screen.form.templateMode).toBe(false);
  expect(screen.form.date.getTime()).toBeGreaterThanOrEqual(now);
  expect(screen.form.selectedBudget).toBeNull();
  await screen.save();
  const data = mockTransactions.createTransaction.mock.calls[0][0];
  expect(data).toMatchObject({ name: meal.name, amount: 12.5, accountId: 4, paymentMethod: '支付宝', categoryId: 9, budgetId: null });
  expect(Date.parse(data.date)).toBeGreaterThanOrEqual(now);
  for (const key of ['id', 'source', 'externalId', 'batchId']) expect(data).not.toHaveProperty(key);
  expect(mockTransactions.updateTransaction).not.toHaveBeenCalled();
  screen.close();
});

it('handles weekly budgets spanning months, and lets the user opt out', async () => {
  mockBudgets.getBudgetsByCategory.mockResolvedValue([{
    ...plan, period: 'weekly', startDate: '2024-02-29', endDate: '2024-03-06',
  }]);
  const screen = await mount({ transaction: meal });
  act(() => screen.form.setDate(new Date(2024, 2, 6)));
  expect(screen.form.selectedBudget).toBe(5);
  act(() => screen.form.setDate(new Date(2024, 2, 7)));
  expect(screen.form.selectedBudget).toBeNull();
  act(() => {
    screen.form.setDate(new Date(2024, 2, 4));
    screen.form.setSelectedBudget(null);
  });
  expect(screen.form.selectedBudget).toBeNull();
  await screen.save();
  expect(mockTransactions.updateTransaction).toHaveBeenCalledWith(3, expect.objectContaining({ budgetId: null }));
  screen.close();
});
