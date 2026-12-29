import React from 'react';
import { act, create } from 'react-test-renderer';
import { TouchableOpacity } from 'react-native';
import AddScreen from '@/app/(tabs)/add';
import { Text } from '@/components/base/Text';
import { ImageImport } from '@/components/finance/transactions/ImageImport';

const mockDb = { executeQuery: jest.fn() };
let mockParams: { import?: string };
jest.mock('expo-router', () => ({ useLocalSearchParams: () => mockParams, router: {} }));
jest.mock('@/components/base/PageTemplate', () => ({ PageTemplate: ({ children }: any) => children }));
jest.mock('@/components/finance/budgets/BudgetAdd', () => ({ BudgetAdd: () => null }));
jest.mock('@/components/finance/transactions/ImageImport', () => ({ ImageImport: () => null }));
jest.mock('@/components/ui/form/DateTimeSelector', () => ({ DateTimeSelector: () => null }));
jest.mock('@/hooks/useDatabaseSetup', () => ({
  useDatabaseSetup: () => ({ databaseService: mockDb, isReady: true }),
}));
jest.mock('@/services/business/preferences', () => ({
  getPreferences: async () => ({ defaultAccountId: 4, defaultPaymentMethod: '微信支付' }),
}));

it('opens image import by link, then switches between independent payment, account and transfer controls', async () => {
  mockDb.executeQuery.mockImplementation(async (sql: string) => {
    const rows = sql.includes('FROM accounts')
      ? [{ id: 4, name: '储蓄卡' }, { id: 5, name: '钱包' }]
      : sql.includes('FROM categories') ? [{ id: 2, name: '餐饮', type: 'expense' }] : [];
    return { rows: { _array: rows, length: rows.length } };
  });
  mockParams = { import: '1' };
  let tree!: ReturnType<typeof create>;
  await act(async () => { tree = create(<AddScreen />); });
  expect(tree.root.findAllByType(ImageImport)).toHaveLength(1);
  mockParams = {};
  await act(async () => { tree.update(<AddScreen />); });
  const button = (title: string) => tree.root.findAllByType(TouchableOpacity)
    .find(node => node.findAllByType(Text).some(t => t.props.children === title));
  const press = async (title: string) => {
    await act(async () => { button(title)!.props.onPress(); });
  };
  expect(button('储蓄卡')!.props.accessibilityState.selected).toBe(true);
  await press('支付宝');
  expect(button('储蓄卡')!.props.accessibilityState.selected).toBe(true);
  await press('未知账户');
  expect(button('未知账户')!.props.accessibilityState.selected).toBe(true);
  expect(button('支付宝')!.props.accessibilityState.selected).toBe(true);
  await press('餐饮');
  expect(button('不关联预算')).toBeDefined();
  await press('转账');
  expect(button('不关联预算')).toBeUndefined();
  expect(button('餐饮')).toBeUndefined();
  expect(button('未知账户')).toBeUndefined();
  const cards = () => tree.root.findAllByType(Text).filter(node => node.props.children === '储蓄卡');
  expect(cards()).toHaveLength(2);
  await press('储蓄卡');
  expect(cards()).toHaveLength(1);
  expect(tree.root.findAllByProps({ accessibilityLabel: '转账手续费' }).length).toBeGreaterThan(0);
  act(() => tree.unmount());
});
