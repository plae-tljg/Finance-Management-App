import React from 'react';
import { FlatList, Pressable, TextInput } from 'react-native';
import { Text } from '@/components/base/Text';
import { act, create } from 'react-test-renderer';
import { TransactionList, type TransactionRow } from '@/components/finance/transactions/TransactionList';
import * as csv from '@/components/finance/transactions/transactionCsv';

jest.mock('expo-router', () => ({ router: {} }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('@/components/finance/transactions/TransactionItem', () => ({ TransactionItem: () => null }));

const row: TransactionRow = {
  id: 1, name: 'Coffee', description: null, amount: 12.5, type: 'expense', date: '2024-02-01',
  accountId: 4, categoryId: 2, budgetId: 3, categoryName: '餐饮', categoryIcon: '🍜',
  accountName: '现金', accountIcon: '💵', createdAt: '', updatedAt: '',
};
const transactions: TransactionRow[] = [
  row,
  { ...row, id: 2, name: '午餐', description: '聚餐', amount: 35 },
  { ...row, id: 3, accountId: 5, accountName: '银行', amount: 20 },
  { ...row, id: 4, categoryId: 3, categoryName: '工资', amount: 100, type: 'income' },
];

it('combines category, account and search, totals visible rows, and resets', () => {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(<TransactionList transactions={transactions} isRefreshing={false}
      onRefresh={jest.fn()} onDeleted={jest.fn()} />);
  });
  const press = (label: string) => act(() => {
    const button = tree.root.findAllByType(Pressable).find(p => p.props.accessibilityLabel === label);
    button!.props.onPress();
  });
  const search = (value: string) => act(() => tree.root.findByType(TextInput).props.onChangeText(value));
  const visible = () => tree.root.findByType(FlatList).props.data.map((t: TransactionRow) => t.id);
  const labels = () => tree.root.findAllByType(Text).map(node => React.Children.toArray(node.props.children).join(''));
  press('类别：全部类别');
  press('餐饮，3 笔');
  expect(visible()).toEqual([1, 2, 3]);
  press('账户：全部账户');
  press('现金，2 笔');
  expect(visible()).toEqual([1, 2]);
  expect(labels()).toContain('支出 ¥47.50');
  search(' COFFEE ');
  expect(visible()).toEqual([1]);
  search('聚餐');
  expect(visible()).toEqual([2]);
  search('missing');
  expect(visible()).toEqual([]);
  const clear = tree.root.findByProps({ actionLabel: '清除筛选' });
  act(() => clear.props.onAction());
  expect(visible()).toEqual([1, 2, 3, 4]);
  expect(labels()).toContain('收入 ¥100.00');
  tree.unmount();
});

const transfer: TransactionRow = {
  ...row, id: 10, type: 'transfer', categoryId: null, categoryName: '转账', budgetId: null,
  name: '转到银行', amount: 500, fee: 1.2, toAccountId: 5, toAccountName: '银行', paymentMethod: '微信支付',
};

it('opens report filters, includes incoming transfers, and exports exactly the visible rows', async () => {
  const exportSpy = jest.spyOn(csv, 'exportTransactions').mockResolvedValue();
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(<TransactionList transactions={[
      ...transactions, transfer, { ...transfer, id: 11, fee: 0 }, { ...transfer, id: 12, paymentMethod: '现金' },
    ]} isRefreshing={false} onRefresh={jest.fn()} onDeleted={jest.fn()}
    initialFilters={{ accountId: '5', paymentMethod: '微信支付', unbudgeted: true }} />);
  });
  expect(tree.root.findByType(FlatList).props.data).toEqual([transfer]);
  const labels = tree.root.findAllByType(Text).map(node => React.Children.toArray(node.props.children).join(''));
  expect(labels).toContain('支出 ¥1.20');
  expect(labels).toContain('收入 ¥0.00');
  const button = tree.root.findAllByType(Pressable).find(p => p.props.accessibilityLabel === '导出筛选结果为 CSV');
  await act(async () => { await button!.props.onPress(); });
  expect(exportSpy).toHaveBeenCalledWith([transfer]);
  exportSpy.mockRestore();
  tree.unmount();
});

it('filters unknown accounts and unmarked payments separately', () => {
  const unknown = { ...row, id: 5, accountId: null, accountName: '未知账户' };
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(<TransactionList transactions={[row, unknown, { ...unknown, id: 6, paymentMethod: '现金' }]}
      isRefreshing={false} onRefresh={jest.fn()} onDeleted={jest.fn()} initialFilters={{ categoryId: '2' }} />);
  });
  for (const label of ['账户：全部账户', '未知账户，2 笔', '支付方式：全部支付方式', '未标注，1 笔']) {
    act(() => { tree.root.findAllByType(Pressable).find(p => p.props.accessibilityLabel === label)!.props.onPress(); });
  }
  expect(tree.root.findByType(FlatList).props.data).toEqual([unknown]);
  tree.unmount();
});

it('escapes multiline CSV values, neutralizes formulas and separates the transfer fee', () => {
  const output = csv.transactionCsv([{ ...transfer, name: '=1+1', description: '备注,"一"\n二' }]);
  expect(output).toContain(`"'=1+1","500.00","1.20"`);
  expect(output).toContain('"备注,""一""\n二"');
  expect(output).toContain('"现金","银行","微信支付"');
});
