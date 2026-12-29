import React from 'react';
import { Pressable, TextInput, TouchableOpacity } from 'react-native';
import { act, create } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { Text } from '@/components/base/Text';
import ReviewScreen from '@/app/reports/review';
import MonthlySummaryScreen from '@/app/reports';
import CashFlowPage from '@/app/reports/cashflow';
import YearlySummaryPage from '@/app/reports/yearly_summary';
import { useBudgetService } from '@/services/business/BudgetService';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('react-native-chart-kit', () => ({ LineChart: () => null }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('@/components/base/PageTemplate', () => ({
  PageTemplate: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({ year: '2026', month: '12' }),
}));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@/hooks/useDatabaseSetup', () => ({
  useDatabaseSetup: () => ({ isReady: true, databaseService: {} }),
}));
jest.mock('@/services/business/AccountService', () => {
  const service = { getAccounts: async () => [
    { id: 2, type: 'bank', name: '工资卡' }, { id: 1, type: 'cash', name: '钱包' },
  ] };
  return { useAccountService: () => service };
});
jest.mock('@/services/business/AccountMonthlyBalanceService', () => {
  const service = { getAccountBalancesByMonth: async () => [
    { accountId: 2, openingBalance: 100, closingBalance: 98, openingConfirmed: 1, closingConfirmed: 0 },
  ] };
  return { useAccountMonthlyBalanceService: () => service };
});
jest.mock('@/services/business/TransactionService', () => {
  const rows = [
    { name: '午餐', date: '2026-12-01', type: 'expense', accountId: 1, categoryId: 3, paymentMethod: '微信支付', amount: 23 },
    { name: '转账', date: '2026-12-02', type: 'transfer', accountId: 2, toAccountId: 1, amount: 10, fee: 2 },
  ];
  const service = {
    getTransactionsByMonth: async (_year: number, month: number) => month !== 12 ? [] : rows,
    getTransactionsByDateRange: async () => [...rows, { ...rows[0], date: '2025-12-31 23:59:59' }],
  };
  return { useTransactionService: () => service };
});
jest.mock('@/services/business/CategoryService', () => {
  const service = { getCategories: async () => [{ id: 3, name: '餐饮', type: 'expense', isActive: 1 }] };
  return { useCategoryService: () => service };
});
jest.mock('@/services/business/BudgetService', () => {
  const service = { getBudgetsByMonth: jest.fn(async () => []), createBudget: jest.fn(async () => ({})) };
  return { useBudgetService: () => service };
});

let tree: ReturnType<typeof create>;
const render = async (node: React.ReactElement) => {
  await act(async () => { tree = create(node); });
};
const labels = () => tree.root.findAllByType(Text).map(node => React.Children.toArray(node.props.children).join(''));
const press = async (label: string) => {
  const button = tree.root.findAllByType(Pressable).find(p =>
    p.props.accessibilityLabel?.startsWith(label) ||
    p.findAllByType(Text).some(node => React.Children.toArray(node.props.children).join('').startsWith(label)));
  if (!button) throw new Error(`未找到按钮 ${label}`);
  await act(async () => { await button.props.onPress(); });
};
const field = (label: string) => tree.root.findAllByType(TextInput).find(input => input.props.accessibilityLabel === label)!;
const edit = (label: string, text: string) => act(() => field(label).props.onChangeText(text));

afterEach(async () => {
  act(() => tree.unmount());
  jest.useRealTimers();
  await AsyncStorage.clear();
  jest.clearAllMocks();
});

it('limits cash flow to the current instant and uses the selected month for the six-month trend', async () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 1, 18) });
  await render(<CashFlowPage />);
  expect(labels()).toContain('收支趋势 · 2026.7 至 2026.12');
  expect(labels()).toContain('¥23.00');
  expect(labels()).not.toContain('¥25.00');
});

it('drills into the correct month after changing the selected year', async () => {
  await render(<YearlySummaryPage />);
  expect(labels()).toContain('¥25.00');
  const buttons = () => tree.root.findAllByType(TouchableOpacity);
  act(() => buttons()[1].props.onPress());
  expect(labels()).toContain('2025年总结');
  expect(labels()).toContain('¥23.00');
  act(() => buttons()[3].props.onPress());
  expect(router.push).toHaveBeenCalledWith('/reports?year=2025&month=12');
});

it('keeps tracked balance separate, shows unconfirmed values and links each breakdown to its filter', async () => {
  await render(<MonthlySummaryScreen />);
  expect(labels()).toContain('预计期末 ¥88.00 · 实际 待确认');
  expect(labels()).toContain('−¥25.00');
  expect(labels()).not.toContain('钱包 ›');
  for (const [button, filter] of [
    ['微信支付', `paymentMethod=${encodeURIComponent('微信支付')}`], ['未标注', 'paymentMethod=unknown'],
    ['餐饮', 'categoryId=3'], ['转账手续费', 'categoryId=transfer'],
    ['工资卡', 'accountId=2'], ['未关联预算', 'unbudgeted=1'],
  ]) {
    await press(button);
    expect(router.push).toHaveBeenLastCalledWith(`/transaction?year=2026&month=12&${filter}`);
  }
  await press('核对月初');
  expect(router.push).toHaveBeenLastCalledWith('/accounts/monthly-balances?year=2026&month=12');
  await press('查看待处理');
  expect(router.push).toHaveBeenLastCalledWith('/inbox?year=2026&month=12');
  await press('向助手');
  expect(router.push).toHaveBeenLastCalledWith(expect.stringMatching(/^\/assistant\?prompt=%/));
  await press('开始月末');
  expect(router.push).toHaveBeenLastCalledWith('/reports/review?year=2026&month=12');
});

it('restores monthly notes, brings forward the last goal and creates only the explicitly confirmed January plan', async () => {
  const budgets = useBudgetService(useDatabaseSetup().databaseService);
  await AsyncStorage.setItem('finance.review.v1.2026-11', JSON.stringify({ note: '', goal: '少喝奶茶' }));
  await render(<ReviewScreen />);
  await press('下一步');
  expect(labels()).toContain('上月定的目标：少喝奶茶');
  edit('本月复盘笔记', '午餐开销变少');
  edit('下月目标', '每周带饭');
  await press('保存并规划');
  expect(field('餐饮下月预算').props.value).toBe('23.00');
  await press('返回复盘');
  expect(field('本月复盘笔记').props.value).toBe('午餐开销变少');
  expect(field('下月目标').props.value).toBe('每周带饭');
  await press('保存并规划');
  edit('餐饮下月预算', '18.33');
  expect(budgets.createBudget).not.toHaveBeenCalled();
  await press('确认新增');
  expect(budgets.createBudget).toHaveBeenCalledTimes(1);
  expect(budgets.createBudget).toHaveBeenCalledWith(expect.objectContaining({
    categoryId: 3, amount: 18.33, month: '2027-01', startDate: '2027-01-01', endDate: '2027-01-31',
  }));
  expect(labels()).toContain('已新增 1 项预算。');
});

it('retains a draft and stays on the notes step if local storage fails', async () => {
  await render(<ReviewScreen />);
  await press('下一步');
  edit('本月复盘笔记', '买菜');
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('quota'));
  await press('保存并规划');
  expect(field('本月复盘笔记').props.value).toBe('买菜');
  expect(labels()).toContain('未能保存笔记，请检查本地存储后重试。');
});
