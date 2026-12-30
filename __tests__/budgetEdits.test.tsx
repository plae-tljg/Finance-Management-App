import React from 'react';
import { act, create } from 'react-test-renderer';
import { Text, TextInput, TouchableOpacity } from 'react-native';
import BudgetDetailScreen from '@/app/budget/[id]';
import BudgetDefaultsPage from '@/app/budget/defaults';
import { BudgetAdd } from '@/components/finance/budgets/BudgetAdd';
import { BudgetEdit } from '@/components/finance/budgets/BudgetEdit';
import { useBudgetEditForm } from '@/hooks/useBudgetEditForm';
import { useBudgetForm } from '@/hooks/useBudgetForm';
import { useBudgetDefaultService } from '@/services/business/BudgetDefaultService';
import { useBudgetService } from '@/services/business/BudgetService';
import { WebDatabase } from '@/services/database/web/WebDatabase';
import { BudgetRepository } from '@/services/database/repositories/BudgetRepository';
import type { BudgetWithCategory } from '@/services/database/schemas/Budget';

const mockClient = { get: jest.fn(), delete: jest.fn(), put: jest.fn(), post: jest.fn() };
const mockDb = new WebDatabase();
jest.mock('@/web/api/ApiClient', () => ({ getApiClient: () => mockClient }));
jest.mock('@/hooks/useDatabaseSetup', () => ({
  useDatabaseSetup: () => ({ databaseService: mockDb, isReady: true }),
}));
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ id: '18' }), useRouter: () => ({}) }));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (fn: () => void) => require('react').useEffect(fn, [fn]),
}));
jest.mock('@/components/base/PageTemplate', () => ({ PageTemplate: 'PageTemplate' }));
jest.mock('@/components/base/LoadingView', () => ({ LoadingView: 'LoadingView' }));
jest.mock('@/components/base/ErrorView', () => ({ ErrorView: 'ErrorView' }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));

const plan: BudgetWithCategory = {
  id: 18, name: '交通', description: '备注', amount: 120, originalAmount: 100,
  categoryId: 31, accountId: null, period: 'monthly', month: '2024-02',
  startDate: '2024-02-10T12:00:00Z', endDate: '2024-03-10T12:00:00Z',
  isRegular: true, isBudgetExceeded: false, createdAt: '', updatedAt: '',
  categoryName: '交通', categoryIcon: '', categoryType: 'expense', spent: 0,
};

beforeEach(() => {
  jest.resetAllMocks();
  mockClient.put.mockResolvedValue(plan);
});

it('looks up a default by category, then edits and deletes by persisted ID on Web', async () => {
  const service = useBudgetDefaultService(mockDb);
  mockClient.get.mockResolvedValue([{ id: 31, categoryId: 1 }, { id: 5, categoryId: 31 }]);
  await service.updateDefault(31, 200);
  expect(mockClient.put).toHaveBeenCalledWith('/api/budget-defaults/5', { amount: 200, period: 'monthly' });
  await service.deleteDefault(5);
  expect(mockClient.delete).toHaveBeenCalledWith('/api/budget-defaults/5');
  mockClient.put.mockResolvedValue(null);
  await expect(service.updateDefault(31, 300)).rejects.toThrow('已被删除');
});

it('saves the latest typed default immediately and removes only the cleared row', async () => {
  const previousAlert = global.alert;
  global.alert = jest.fn();
  mockClient.get.mockImplementation(async (path: string) => {
    if (path === '/api/budget-defaults') return [
      { id: 31, categoryId: 1, amount: 500 }, { id: 5, categoryId: 31, amount: 120 },
    ];
    if (path === '/api/categories') return [
      { id: 31, name: '交通', type: 'expense' }, { id: 1, name: '收入', type: 'income' },
    ];
    throw new Error(path);
  });
  let tree!: ReturnType<typeof create>;
  await act(async () => { tree = create(<BudgetDefaultsPage />); });
  const [expense, income] = tree.root.findAllByType(TextInput);
  expect(expense.props.value).toBe('120');
  act(() => {
    expense.props.onChangeText('150.25');
    income.props.onChangeText('');
  });
  const save = tree.root.findAllByType(TouchableOpacity)[0];
  await act(async () => { await save.props.onPress(); });
  expect(mockClient.post).toHaveBeenCalledWith('/api/monthly-edits', { defaults: expect.arrayContaining([
    { id: 5, categoryId: 31, amount: 150.25 }, { id: 31, categoryId: 1, amount: 0 },
  ]) });
  expect(mockClient.put).not.toHaveBeenCalled();
  expect(mockClient.delete).not.toHaveBeenCalled();
  act(() => tree.unmount());
  global.alert = previousAlert;
});

it('never issues a Web transaction delete, even if budget and transaction IDs match', async () => {
  const service = useBudgetService(mockDb);
  mockClient.get.mockResolvedValueOnce([{ id: 18, budgetId: 18 }]).mockResolvedValueOnce([]);
  expect(await service.deleteBudget(18)).toBe(false);
  expect(mockClient.delete).not.toHaveBeenCalled();
  expect(await service.deleteBudget(18)).toBe(true);
  expect(mockClient.delete).toHaveBeenCalledTimes(1);
  expect(mockClient.delete).toHaveBeenCalledWith('/api/budgets/18');
});

it.each(['add', 'edit'])('keeps both types of categories selectable in the budget %s form', async mode => {
  const categories = ['餐饮', '交通', '购物', '家用', '账单', '工资'].map((name, index) => ({
    id: 30 + index, name, type: name === '工资' ? 'income' : 'expense', isActive: true,
  }));
  mockClient.get.mockResolvedValue(categories);
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(mode === 'add' ? <BudgetAdd onSubmit={jest.fn()} /> : <BudgetEdit budget={plan} onSave={jest.fn()} />);
  });
  const button = (label: string) => tree.root.findAllByType(TouchableOpacity)
    .find(node => node.findAllByType(Text).some(text => text.props.children === label));
  expect(button('模板')).toBeUndefined();
  expect(new Set(categories.map(c => button(c.name)!.parent)).size).toBe(2);
  expect(button('交通')!.props.accessibilityState.selected).toBe(mode === 'edit');
  act(() => button('工资')!.props.onPress());
  expect(button('工资')!.props.accessibilityState.selected).toBe(true);
  expect(button('交通')!.props.accessibilityState.selected).toBe(false);
  act(() => button('工资')!.props.onPress());
  expect(button('工资')!.props.accessibilityState.selected).toBe(false);
  act(() => tree.unmount());
});

it('sends edited fields only, clears notes, and never updates the original amount', async () => {
  let form!: ReturnType<typeof useBudgetEditForm>;
  function Harness() {
    form = useBudgetEditForm({ budget: plan });
    return null;
  }
  let tree!: ReturnType<typeof create>;
  act(() => { tree = create(<Harness />); });
  act(() => {
    form.setName(' 地铁 ');
    form.setDescription('');
  });
  await act(async () => { expect(await form.submit()).toBe(true); });
  expect(mockClient.put).toHaveBeenCalledWith('/api/budgets/18', { name: '地铁', description: null });
  const repository = new BudgetRepository(mockDb);
  expect(await repository.update(18, { id: 2, originalAmount: 20 })).toBe(false);
  expect(mockClient.put).toHaveBeenCalledTimes(1);
  act(() => tree.unmount());
});

it('creates one budget for the chosen month despite a double tap', async () => {
  let form!: ReturnType<typeof useBudgetForm>;
  function Harness() {
    form = useBudgetForm();
    return null;
  }
  mockClient.post.mockResolvedValue(plan);
  mockClient.get.mockResolvedValue([plan]);
  let tree!: ReturnType<typeof create>;
  act(() => { tree = create(<Harness />); });
  act(() => {
    form.setName('交通');
    form.setAmount('120');
    form.setSelectedCategory(31);
    form.setDate(new Date(2024, 1, 29));
  });
  await act(async () => {
    expect(await Promise.all([form.submit(), form.submit()])).toEqual([true, false]);
  });
  expect(mockClient.post).toHaveBeenCalledTimes(1);
  expect(mockClient.post).toHaveBeenCalledWith('/api/budgets', expect.objectContaining({
    month: '2024-02', startDate: '2024-02-01', endDate: '2024-02-29', amount: 120,
  }));
  expect(mockClient.post.mock.calls[0][1]).not.toHaveProperty('originalAmount');
  act(() => tree.unmount());
});

it('renders the requested budget, original and revised remaining amounts, and a local creation timestamp', async () => {
  const changedAt = '2024-02-29 16:30:00';
  mockClient.get.mockImplementation(async (path: string) => {
    if (path === '/api/budgets') return [{ ...plan, id: 2, name: '其他' }, plan];
    if (path === '/api/budget-revisions') return [
      { id: 2, oldAmount: 100, newAmount: 120, changedAt },
      { id: 1, oldAmount: null, newAmount: 100, changedAt },
    ];
    if (path === '/api/transactions') return [
      { budgetId: 18, type: 'expense', amount: 110, date: '2024-02-01' },
      { budgetId: 18, type: 'transfer', amount: 200, fee: 1, date: '2024-02-01' },
      { budgetId: 18, type: 'income', amount: 900, date: '2024-02-01' },
      { budgetId: null, type: 'expense', amount: 100, date: '2024-02-01' },
    ];
    throw new Error(path);
  });
  let tree!: ReturnType<typeof create>;
  await act(async () => { tree = create(<BudgetDetailScreen />); });
  const text = tree.root.findAllByType(Text).map(node => React.Children.toArray(node.props.children).join('')).join('\n');
  expect(mockClient.get).toHaveBeenCalledWith('/api/budget-revisions', { budgetId: 18 });
  expect(text).toContain('超支 ¥10.00');
  expect(text).toContain('剩余 ¥10.00');
  expect(text).toContain('¥100.00 → ¥120.00');
  expect(text).toContain('创建预算');
  expect(text).toContain(new Date('2024-02-29T16:30:00Z').toLocaleString('zh-CN'));
  act(() => tree.unmount());
});
