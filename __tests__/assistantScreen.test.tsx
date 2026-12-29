import React from 'react';
import { Pressable, Text, TextInput } from 'react-native';
import { act, create } from 'react-test-renderer';
import AssistantScreen from '@/app/assistant';
import { readHistory, saveHistory } from '@/services/assistant/history';

const mockCreate = jest.fn();
const mockPush = jest.fn();
const mockRefresh = jest.fn();
const mockCategory = { id: 1, name: '餐饮', type: 'expense', isActive: true };
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: require('react-native').View }));
jest.mock('expo-router', () => ({
  router: { push: (path: string) => mockPush(path) },
  useLocalSearchParams: () => ({ prompt: '午餐 28，咖啡 16' }),
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
}));
jest.mock('@/utils/aiStorage', () => ({
  getDefaultProvider: async () => ({
    name: 'Demo', baseUrl: 'https://provider.test/v1', apiKey: 'secret', modelName: 'modelA',
  }),
}));
jest.mock('@/hooks/useDatabaseSetup', () => ({ useDatabaseSetup: () => ({ isReady: true, databaseService: {} }) }));
jest.mock('@/contexts/FinanceContext', () => ({
  useFinance: () => ({ categories: [mockCategory], refreshTransactions: mockRefresh }),
}));
jest.mock('@/services/business/TransactionService', () => ({
  useTransactionService: () => ({ createTransaction: mockCreate, getTransactionsByMonth: async () => [] }),
}));
jest.mock('@/services/business/AccountService', () => ({ useAccountService: () => ({ getAccounts: async () => [] }) }));
jest.mock('@/services/business/CategoryService', () => ({
  useCategoryService: () => ({ getCategories: async () => [mockCategory] }),
}));
jest.mock('@/services/business/BudgetService', () => ({ useBudgetService: () => ({ getBudgetsByMonth: async () => [] }) }));
jest.mock('@/services/business/AccountMonthlyBalanceService', () => ({ useAccountMonthlyBalanceService: () => ({}) }));

let tree: ReturnType<typeof create>;
const originalFetch = global.fetch;
beforeEach(async () => {
  jest.clearAllMocks();
  global.fetch = jest.fn();
  await saveHistory([]);
  await act(async () => { tree = create(<AssistantScreen />); });
});
afterEach(() => {
  act(() => tree.unmount());
  global.fetch = originalFetch;
});
const input = () => tree.root.findByType(TextInput);
const buttons = (label: string) => tree.root.findAllByType(Pressable).filter(n => n.props.accessibilityLabel === label);
const tap = async (label: string) => {
  const button = buttons(label)[0];
  expect(button.props.disabled).toBeFalsy();
  await act(async () => { button.props.onPress(); });
};
const text = () => tree.root.findAllByType(Text).map(node => React.Children.toArray(node.props.children).join('')).join('\n');

it('prefills without sending, records tool status, confirms just one draft even on a double tap and clears history', async () => {
  expect(input().props.value).toBe('午餐 28，咖啡 16');
  expect(await readHistory()).toEqual([]);
  await tap('导入截图');
  expect(mockPush).toHaveBeenCalledWith('/add?import=1');
  await tap('本地发送');
  expect(mockCreate).not.toHaveBeenCalled();
  expect(buttons('确认入账')).toHaveLength(2);
  expect(text()).not.toContain('识别交易');
  await tap('工具记录');
  expect(text()).toContain('识别交易');
  const confirm = buttons('确认入账')[0].props.onPress;
  await act(async () => { confirm(); confirm(); });
  expect(mockCreate).toHaveBeenCalledTimes(1);
  expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ source: 'assistant', amount: 28 }));
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  await tap('放弃');
  expect((await readHistory())[0].messages[1].drafts?.map(d => d.state)).toEqual(['saved', 'discarded']);
  await tap('新建对话');
  await tap('历史对话');
  await tap('清空历史');
  expect(await readHistory()).toHaveLength(1);
  await tap('确认清空');
  expect(await readHistory()).toEqual([]);
  expect(mockCreate).toHaveBeenCalledTimes(1);
  expect(global.fetch).not.toHaveBeenCalled();
});

it('authorizes a single cloud request only after disclosure, hides reasoning, and returns to local mode', async () => {
  (global.fetch as jest.Mock).mockResolvedValueOnce(new Response(JSON.stringify({
    choices: [{ message: { content: '<think>private</think>你好' } }],
    usage: { total_tokens: 150, cost: 0.05, currency: 'CNY' },
  }), { headers: { 'Content-Type': 'application/json' } }));
  await act(async () => { input().props.onChangeText('你好'); });
  await tap('询问模型');
  expect(text()).toContain('最近 6 条');
  expect(text()).toContain('https://provider.test/v1');
  expect(global.fetch).not.toHaveBeenCalled();
  await tap('同意并发送本次消息');
  expect(text()).toContain('150 tokens · 费用 0.05 CNY');
  expect(JSON.stringify(await readHistory())).not.toMatch(/secret|private|provider.test/);
  await act(async () => { input().props.onChangeText('本月收支'); });
  await tap('本地发送');
  expect(global.fetch).toHaveBeenCalledTimes(1);
});
