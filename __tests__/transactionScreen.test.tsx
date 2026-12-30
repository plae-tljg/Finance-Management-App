import React from 'react';
import { act, create } from 'react-test-renderer';
import { TextInput, TouchableOpacity } from 'react-native';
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
  const categories = ['餐饮', '交通', '购物', '家用', '账单', '零星', '工资'].map((name, index) => ({
    id: index + 1, name, type: name === '工资' ? 'income' : 'expense',
  }));
  mockDb.executeQuery.mockImplementation(async (sql: string, params: unknown[] = []) => {
    const rows = sql.includes('FROM accounts')
      ? [{ id: 4, name: '储蓄卡' }, { id: 5, name: '钱包' }]
      : sql.includes('FROM categories') ? categories.filter(c => !params.length || params[0] === c.id) : [];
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
  const categoryRows = categories.filter(c => c.type === 'expense').map(c => button(c.name)!.parent);
  const name = () => tree.root.findAllByType(TextInput).find(input => input.props.placeholder === '点击类别自动填充');
  expect(new Set(categoryRows).size).toBe(2);
  expect(categoryRows[0]).toBe(categoryRows[2]);
  expect(categoryRows[3]).toBe(categoryRows[5]);
  expect(button('模板')!.props.accessibilityState.checked).toBe(true);
  await press('餐饮');
  expect(name()!.props).toMatchObject({ value: '餐饮', editable: false });
  expect(button('午餐')).toBeDefined();
  await press('模板');
  expect(button('不关联预算')).toBeDefined();
  expect(button('模板')!.props.accessibilityState.checked).toBe(false);
  await press('模板');
  await press('交通');
  expect(name()!.props.value).toBe('交通');
  expect(button('午餐')).toBeUndefined();
  expect(button('不关联预算')).toBeDefined();
  await press('转账');
  expect(button('模板')).toBeUndefined();
  expect(button('不关联预算')).toBeUndefined();
  expect(button('餐饮')).toBeUndefined();
  expect(button('未知账户')).toBeUndefined();
  const cards = () => tree.root.findAllByType(Text).filter(node => node.props.children === '储蓄卡');
  expect(cards()).toHaveLength(2);
  await press('储蓄卡');
  expect(cards()).toHaveLength(1);
  expect(tree.root.findAllByProps({ accessibilityLabel: '转账手续费' }).length).toBeGreaterThan(0);
  await press('收入');
  expect(button('模板')!.props.accessibilityState.checked).toBe(true);
  expect(button('餐饮')).toBeUndefined();
  expect(name()!.props.value).toBe('');
  await press('工资');
  expect(name()!.props.value).toBe('工资');
  act(() => tree.unmount());
});
