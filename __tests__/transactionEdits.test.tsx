import React from 'react';
import { act, create } from 'react-test-renderer';
import { useTransactionEditForm } from '@/hooks/useTransactionEditForm';
import { useTransactionService } from '@/services/business/TransactionService';
import { TransactionRepository } from '@/services/database/repositories/TransactionRepository';
import { BudgetRepository } from '@/services/database/repositories/BudgetRepository';
import { GoalRepository } from '@/services/database/repositories/GoalRepository';
import { WebDatabase } from '@/services/database/web/WebDatabase';
import { TransactionsApi, BudgetsApi, GoalsApi } from '@/web/api/endpoints';

const mockDb = { executeQuery: jest.fn() };
jest.mock('@/services/business/preferences', () => ({ getPreferences: jest.fn() }));
jest.mock('@/web/api/ApiClient', () => ({ getApiClient: () => ({}) }));
jest.mock('@/hooks/useDatabaseSetup', () => ({
  useDatabaseSetup: () => ({ databaseService: mockDb, isReady: true }),
}));

const original = {
  id: 52, name: '午餐', description: '旧备注', amount: 26, type: 'expense' as const,
  accountId: 2, categoryId: 3, budgetId: 18, date: '2024-02-29 12:30:00',
  createdAt: '', updatedAt: '',
};

function mountForm() {
  let form!: ReturnType<typeof useTransactionEditForm>;
  const onSuccess = jest.fn();
  function Form() {
    form = useTransactionEditForm({ transaction: original, onSuccess });
    return null;
  }
  let tree!: ReturnType<typeof create>;
  act(() => { tree = create(<Form />); });
  return { get form() { return form; }, onSuccess, tree };
}

beforeEach(() => { mockDb.executeQuery.mockReset().mockResolvedValue({ changes: 1, rows: { length: 0, _array: [] } }); });
afterEach(() => { jest.restoreAllMocks(); });

it.each([
  ['name', '  新名称  ', '新名称'],
  ['description', '新备注', '新备注'],
  ['description', '', null],
] as const)('updates only %s when entering "%s" on an imported transaction', async (field, input, expected) => {
  const screen = mountForm();
  expect(screen.form.date.getHours()).toBe(12);
  act(() => {
    if (field === 'name') screen.form.setName(input);
    else screen.form.setDescription(input);
  });
  await act(async () => { await screen.form.submit(); });
  expect(mockDb.executeQuery).toHaveBeenCalledWith(
    `UPDATE transactions SET ${field} = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ?`,
    [expected, 52],
  );
  expect(screen.onSuccess).toHaveBeenCalledTimes(1);
  screen.tree.unmount();
});

it('retains the budget within a month and clears it when moving to another month', () => {
  const screen = mountForm();
  act(() => screen.form.setDate(new Date(2024, 1, 15)));
  expect(screen.form.selectedBudget).toBe(18);
  act(() => screen.form.setDate(new Date(2024, 2, 1)));
  expect(screen.form.selectedBudget).toBeNull();
  screen.tree.unmount();
});

it('passes explicit nulls and camelCase fields to the Web Mode endpoint', async () => {
  const update = jest.spyOn(TransactionsApi, 'update').mockResolvedValue(original);
  const repository = new TransactionRepository(new WebDatabase());
  const changes = { name: '咖啡', description: null, categoryId: 9, budgetId: 24, accountId: 5 };
  await repository.update(52, { ...changes, id: 4, amount: undefined });
  expect(update).toHaveBeenCalledWith(52, changes);
  expect(await repository.update(52, { id: 55 })).toBe(false);
  expect(update).toHaveBeenCalledTimes(1);
});

it('preserves parameter positions in partial budget updates', async () => {
  const update = jest.spyOn(BudgetsApi, 'update').mockResolvedValue({} as any);
  const changes = { name: '交通', amount: 100, accountId: 3, isRegular: false };
  await new BudgetRepository(new WebDatabase()).update(18, changes);
  expect(update).toHaveBeenCalledWith(18, { ...changes, isRegular: 0 });
});

it('uses the new amount when marking a goal as complete', async () => {
  jest.spyOn(GoalsApi, 'get').mockResolvedValue({ id: 3, targetAmount: 50, currentAmount: 12 } as any);
  const update = jest.spyOn(GoalsApi, 'update').mockResolvedValue({} as any);
  await new GoalRepository(new WebDatabase()).updateProgress(3, 50);
  expect(update).toHaveBeenCalledWith(3, { currentAmount: 50, isCompleted: 1 });
});

it('uses a bounded query and local month boundaries for imported and UTC transactions', async () => {
  const rows = [
    { ...original, date: '2024-01-31 23:59:59' },
    { ...original, date: new Date(2024, 1, 1).toISOString() },
    original,
    { ...original, date: new Date(2024, 2, 1).toISOString() },
  ];
  const range = jest.spyOn(TransactionsApi, 'byDateRange').mockResolvedValue(rows);
  const service = useTransactionService(new WebDatabase());
  expect(await service.getTransactionsByMonth(2024, 2)).toEqual(rows.slice(1, 3));
  expect(range).toHaveBeenCalledWith('2024-01-31', '2024-03-02');
});
