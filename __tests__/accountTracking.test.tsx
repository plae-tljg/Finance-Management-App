import React from 'react';
import { TextInput, TouchableOpacity } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from '@/components/base/Text';
import { useAccountForm } from '@/hooks/useAccountForm';
import MonthlyBalancesScreen from '@/app/accounts/monthly-balances';
import { DEFAULT_ACCOUNTS, type Account } from '@/services/database/schemas/Account';

const mockDb = {
  executeQuery: jest.fn(),
  transaction: (callback: (db: unknown) => Promise<void>) => callback(mockDb),
};
const mockPush = jest.fn();
jest.mock('@/hooks/useDatabaseSetup', () => ({
  useDatabaseSetup: () => ({ databaseService: mockDb, isReady: true }),
}));
jest.mock('@/contexts/FinanceContext', () => ({
  useFinance: () => ({ loadAccountMonthlyBalances: jest.fn() }),
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  useLocalSearchParams: () => ({ year: '2026', month: '12' }),
  useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]),
}));
jest.mock('@/components/base/PageTemplate', () => ({
  PageTemplate: ({ children, footer }: { children: React.ReactNode; footer: React.ReactNode }) =>
    require('react').createElement(require('react').Fragment, null, children, footer),
}));
jest.mock('@/components/finance/common/MonthPrepPrompt', () => ({ MonthPrepPrompt: () => null }));
jest.mock('@/components/common/ui/MonthYearPicker', () => ({ MonthYearPicker: () => null }));

const bank: Account = { ...DEFAULT_ACCOUNTS[1], id: 1, createdAt: '', updatedAt: '', balance: 900 };

beforeEach(() => {
  mockDb.executeQuery.mockReset().mockResolvedValue({ changes: 1, insertId: 7 });
  mockPush.mockReset();
});

function mountForm(account?: Account) {
  let form!: ReturnType<typeof useAccountForm>;
  function Form() {
    form = useAccountForm({ account });
    return null;
  }
  let tree!: ReactTestRenderer;
  act(() => { tree = create(<Form />); });
  return { get form() { return form; }, tree };
}

it('follows the new account type until tracking is explicitly selected', async () => {
  const screen = mountForm();
  expect(screen.form.trackingEnabled).toBe(false);
  act(() => { screen.form.setType('bank'); screen.form.setName('银行卡'); });
  expect(screen.form.trackingEnabled).toBe(true);
  act(() => screen.form.setTrackingEnabled(false));
  act(() => screen.form.setType('cash'));
  act(() => screen.form.setType('bank'));
  expect(screen.form.trackingEnabled).toBe(false);
  await act(async () => { await screen.form.submit(); });
  expect(mockDb.executeQuery.mock.calls[0][1][7]).toBe(0);
  screen.tree.unmount();
});

it('preserves an existing choice on type changes and does not write the legacy balance', async () => {
  const screen = mountForm({ ...bank, trackingEnabled: false });
  act(() => screen.form.setType('cash'));
  expect(screen.form.trackingEnabled).toBe(false);
  act(() => screen.form.setTrackingEnabled(true));
  await act(async () => { await screen.form.submit(); });
  const [sql, values] = mockDb.executeQuery.mock.calls[0];
  expect(sql).not.toContain('balance =');
  expect(sql).toContain('trackingEnabled = ?');
  expect(values).not.toContain(900);
  screen.tree.unmount();
});

it('offers the confirmed previous zero, saves only the edited side and links to affected transactions', async () => {
  const row = { id: 50, accountId: 1, openingBalance: 40, closingBalance: 0 };
  const current = { ...row, openingConfirmed: 0, closingBalance: 10, closingConfirmed: 1 };
  mockDb.executeQuery.mockImplementation(async (sql: string, params: number[]) => {
    if (sql.includes('FROM accounts')) {
      return { rows: { _array: [bank, { ...DEFAULT_ACCOUNTS[0], id: 2 }] } };
    }
    if (sql.includes('FROM account_monthly_balances')) {
      return { rows: { _array: params[1] === 11 ? [row] : [current] } };
    }
    if (sql.includes('FROM transactions')) {
      return { rows: { _array: [
        { id: 8, name: '待核对', date: '2026-12-12', type: 'expense', accountId: null, amount: 5 },
      ] } };
    }
    if (sql.includes('UPDATE account_monthly_balances')) {
      current.openingBalance = params[0];
      current.openingConfirmed = params[2];
      return { changes: 1 };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });
  let tree!: ReactTestRenderer;
  await act(async () => { tree = create(<MonthlyBalancesScreen />); });
  const inputs = () => tree.root.findAllByType(TextInput).map(node => node.props.value);
  const press = async (label: string) => {
    const match = tree.root.findAllByType(TouchableOpacity).find(button =>
      button.findAllByType(Text).some(t => React.Children.toArray(t.props.children).join('').includes(label)),
    );
    expect(match).toBeDefined();
    await act(async () => { await match!.props.onPress(); });
  };
  expect(inputs()).toEqual(['', '10']);
  await press('补充账户 ›');
  expect(mockPush).toHaveBeenLastCalledWith('/transaction/8');
  await press('上月已确认期末');
  expect(inputs()).toEqual(['0', '10']);
  await press('确认并保存');
  expect(mockDb.executeQuery).toHaveBeenCalledWith(expect.stringContaining('UPDATE account_monthly_balances'), [0, null, 1, null, 50]);
  expect(inputs()).toEqual(['0', '10']);
  await press('核对本月交易');
  expect(mockPush).toHaveBeenLastCalledWith('/transaction?year=2026&month=12&accountId=1');
  tree.unmount();
});
