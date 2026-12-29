import { respond, type Turn } from '@/services/assistant/assistant';
import { confirmDraft, draftEntries, parseEntries } from '@/services/assistant/drafts';
import { putConversation, readHistory, saveHistory } from '@/services/assistant/history';
import { runTool } from '@/services/assistant/tools';
import { localDate, type Conversation, type Ledger } from '@/services/assistant/types';
import { DEFAULT_ACCOUNTS } from '@/services/database/schemas/Account';
import { DEFAULT_CATEGORIES } from '@/services/database/schemas/Category';
import type { Budget } from '@/services/database/schemas/Budget';
import type { Transaction } from '@/services/database/schemas/Transaction';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const now = new Date(2026, 0, 1, 0, 1);
const provider = { name: 'demo', modelName: 'compatible', apiKey: 'secret-key', baseUrl: 'https://provider.test/v1/' };
const times = { createdAt: '', updatedAt: '' };
const categories = DEFAULT_CATEGORIES.map((c, i) => ({ ...c, ...times, id: i + 1 }));
const accounts = DEFAULT_ACCOUNTS.map((a, i) => ({ ...a, ...times, id: i + 1 }));
const coffee: Transaction = {
  ...times, id: 1, name: '咖啡', type: 'expense', amount: 18.5, description: 'private-note',
  date: '2026-01-01', categoryId: 1, budgetId: 2, accountId: 2, paymentMethod: '支付宝',
};
const rows: Transaction[] = [
  coffee,
  { ...coffee, id: 2, name: '工资', type: 'income', categoryId: 6, budgetId: null, amount: 100 },
  { ...coffee, id: 3, name: '转账', amount: 60, type: 'transfer', toAccountId: 1, fee: 0.3, categoryId: null, budgetId: null },
];
const budget = { id: 2, name: '工作餐', categoryId: 1, accountId: null, amount: 15 } as Budget;
function fixture(prompt: string): Turn {
  const ledger: Ledger = {
    transactions: jest.fn(async (_year, month) => month === 1 ? rows : [{ ...coffee, date: '2025-12-09' }]),
    accounts: async () => accounts, categories: async () => categories, budgets: async () => [budget],
    balances: async () => [{ ...times, id: 1, accountId: 2, year: 2026, month: 1, openingBalance: 50, closingBalance: 71.2 }],
    preferences: async () => ({
      defaultAccountId: 2, defaultPaymentMethod: '微信支付', merchantRules: [{ keyword: '小店', categoryId: 1 }],
    }),
  };
  return { ledger, now, prompt, history: [], signal: new AbortController().signal, activity: jest.fn() };
}

const original = global.fetch;
const request = jest.fn();
beforeEach(() => { global.fetch = request.mockReset(); });
afterEach(() => { global.fetch = original; });

it('runs local summaries and navigation without a model, excluding internal transfer principal', async () => {
  const turn = fixture('本月收支');
  const result = await respond(turn);
  expect(result.text).toContain('收入 ¥100.00 · 支出 ¥18.80');
  expect(result.text).toContain('结余 ¥81.20');
  expect(turn.activity).toHaveBeenCalledWith('汇总收支 · 2026-01');
  expect((await respond(fixture('导入截图'))).links).toEqual(['image']);
  expect((await respond(fixture('查看待处理'))).links).toEqual(['inbox']);
  expect((await respond(fixture('打开记账偏好'))).links).toEqual(['preferences']);
  expect((await respond(fixture('模型怎么设置'))).links).toEqual(['config']);
  expect((await respond(fixture('打开复盘'))).links).toEqual(['review']);
  expect(request).not.toHaveBeenCalled();
});

it('handles month boundaries, search follow-ups, budgets, report prefill and reconciliation', async () => {
  const turn = fixture('昨天的流水');
  expect((await respond(turn)).text).toContain('没有匹配');
  expect(turn.ledger.transactions).toHaveBeenCalledWith(2025, 12);
  expect((await respond(fixture('查 咖啡'))).text).toContain('咖啡 · 支出 ¥18.50');
  const followup = await respond({ ...turn, prompt: '上月呢？', history: [{ id: '1', role: 'user', text: '查 咖啡' }] });
  expect(followup.text).toContain('2025-12 · 咖啡');
  expect((await respond(fixture('本月预算'))).text).toContain('超支 ¥3.50');
  expect((await respond(fixture('核对本月余额'))).text).toContain('已对平');
  const report = await respond(fixture('复盘2026年1月，比较上月，建议下月预算'));
  expect(report.text).toContain('2026-01 · 月度复盘');
  expect(report.text).toContain('连续两月');
  expect(report.text).toContain('餐饮 · ¥18.50');
});

it('resolves preferences, categories, budgets, local dates and fees; creates only the confirmed entry', async () => {
  const turn = fixture('记一笔昨天小店 28，支付宝地铁 4，工资收入 8000，从现金转到银行账户 100 手续费 1');
  const create = jest.fn();
  const { drafts } = await respond(turn);
  expect(drafts).toHaveLength(4);
  const [food, metro, income, transfer] = drafts!;
  expect(food.entry).toMatchObject({ name: '小店', categoryId: 1, budgetId: 2, paymentMethod: '微信支付', accountId: 2 });
  expect(localDate(new Date(food.entry.date))).toBe('2025-12-31');
  expect(metro.entry).toMatchObject({ name: '地铁', categoryId: 2, paymentMethod: '支付宝', budgetId: null });
  expect(income.entry).toMatchObject({ type: 'income', categoryId: 6, amount: 8000 });
  expect(transfer.entry).toMatchObject({ type: 'transfer', accountId: 1, toAccountId: 2, fee: 1, categoryId: null, budgetId: null });
  expect(new Set(drafts!.map(d => d.entry.externalId)).size).toBe(4);
  expect(create).not.toHaveBeenCalled();
  await confirmDraft(food, turn.ledger, create);
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ source: 'assistant', externalId: food.entry.externalId }));
  await expect(confirmDraft({ ...food, state: 'saved' }, turn.ledger, create)).rejects.toThrow();
  await expect(confirmDraft(food, { ...turn.ledger, accounts: async () => [] }, create)).rejects.toThrow();
  expect(create).toHaveBeenCalledTimes(1);
});

it.each(['咖啡 -4', '咖啡 0', '咖啡 20.999', '2026-02-31 咖啡 1', '地铁 2 午餐 3', '从现金转到现金 10', '转账 10', '房租 1,300', '购物 −￥25'])(
  'rejects ambiguous or invalid entries: %s', async prompt => {
    expect((await respond(fixture(prompt))).drafts).toBeUndefined();
  });

it('rejects unrecognized operations, fields, malformed periods and oversized batches before any ledger lookup', async () => {
  const { ledger, activity } = fixture('');
  await expect(runTool('execute', {}, ledger, now, activity)).rejects.toThrow();
  await expect(runTool('constructor', {}, ledger, now, activity)).rejects.toThrow();
  await expect(runTool('search', { month: '2026-13' }, ledger, now, activity)).rejects.toThrow();
  await expect(runTool('summary', { sql: 'select' }, ledger, now, activity)).rejects.toThrow();
  await expect(draftEntries(Array(9).fill({}), ledger, now)).rejects.toThrow();
  await expect(draftEntries([{ ...parseEntries('午餐 20', now)[0], externalId: 'injected' }], ledger, now)).rejects.toThrow();
  expect(ledger.transactions).not.toHaveBeenCalled();
});

function result(message: object, usage?: object) {
  return new Response(JSON.stringify({ choices: [{ message }], usage }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
}
function call(name: string, args: object) {
  return { id: 'abc', type: 'function', function: { name, arguments: JSON.stringify(args) } };
}

it('uses the OpenAI SDK with bounded, sanitized context and tool output; accumulates provider usage', async () => {
  const turn = fixture('咖啡多少钱？');
  turn.history = Array.from({ length: 7 }, (_, i) => ({ id: `m${i}`, role: 'user', text: `旧消息${i}` }));
  request.mockResolvedValueOnce(result({ tool_calls: [call('search', { keyword: '咖啡' })], reasoning_content: 'hidden' },
    { total_tokens: 15, cost: 0.001, currency: 'USD' }));
  request.mockResolvedValueOnce(result({ content: '<think>hidden</think>咖啡 18.50 元', reasoning: 'hidden' },
    { total_tokens: 37, cost: 0.002, currency: 'USD' }));
  const answer = await respond({ ...turn, consent: provider });
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[0][0]).toBe('https://provider.test/v1/chat/completions');
  const body = request.mock.calls[1][1].body;
  expect(body).not.toMatch(/hidden|旧消息0|secret-key|private-note|externalId/);
  expect(JSON.parse(body).messages.slice(-1)[0]).toMatchObject({ role: 'tool', tool_call_id: 'abc', content: expect.stringContaining('¥18.50') });
  expect(answer.text).toBe('咖啡 18.50 元');
  expect(answer.usage).toMatchObject({ requests: 2, tokens: 52, cost: 0.003, currency: 'USD' });
});

it.each([
  ['https://api.deepseek.com', 'deepseek-flash', false],
  ['https://api.minimax.io/v1', 'MiniMax-M4', true],
] as const)('supports the tool-call protocol at %s without saving provider metadata', async (baseUrl, modelName, continuation) => {
  request.mockResolvedValueOnce(result({ tool_calls: [call('summary', {})], reasoning_content: 'opaque-state' }));
  request.mockResolvedValueOnce(result({ content: '账单已核对' }));
  const answer = await respond({ ...fixture('本月收支'), consent: { ...provider, baseUrl, modelName } });
  expect(answer.text).toBe('账单已核对');
  expect(JSON.stringify(answer)).not.toContain('opaque-state');
  const body = JSON.parse(request.mock.calls[1][1].body);
  if (continuation) {
    expect(body.messages[2].reasoning_content).toBe('opaque-state');
    expect(body.reasoning_effort).toBe('low');
  } else {
    expect(body.thinking.type).toBe('disabled');
    expect(body.messages[2]).not.toHaveProperty('reasoning_content');
  }
});

it('keeps model-created drafts local and pending; rejects an unbounded tool loop', async () => {
  request.mockResolvedValueOnce(result({ tool_calls: [call('draft', { entries: [{ name: '午餐', amount: 9, type: 'expense' }] })] }));
  const answer = await respond({ ...fixture('记午餐 9'), consent: provider });
  expect(answer.drafts?.[0].state).toBe('pending');
  expect(request).toHaveBeenCalledTimes(1);
  request.mockReset().mockImplementation(async () => result({ tool_calls: [call('summary', {})] }));
  const overflow = await respond({ ...fixture('本月收支'), consent: provider });
  expect(request).toHaveBeenCalledTimes(4);
  expect(overflow.text).toContain('工具上限');
});

it('stops before sending tool output, and never forwards credentials to an invalid endpoint', async () => {
  const controller = new AbortController();
  const turn = fixture('本月收支');
  turn.ledger.transactions = async () => { controller.abort(); return rows; };
  request.mockResolvedValueOnce(result({ tool_calls: [call('summary', {})] }));
  const answer = await respond({ ...turn, consent: provider, signal: controller.signal });
  expect(answer.text).toBe('已停止。');
  await respond({ ...fixture('本月收支'), consent: { ...provider, baseUrl: 'http://example.test' } });
  expect(request).toHaveBeenCalledTimes(1);
});

it('releases a pending ledger read on stop without publishing a late result', async () => {
  const turn = fixture('本月收支');
  const controller = new AbortController();
  turn.ledger.transactions = () => new Promise(() => {});
  const pending = respond({ ...turn, signal: controller.signal });
  controller.abort();
  await expect(pending).resolves.toEqual({ text: '已停止。' });
});

it('persists bounded conversations, with clear ordered after pending writes', async () => {
  let list: Conversation[] = [];
  for (let i = 0; i < 17; i++) {
    list = putConversation(list, { id: String(i), messages: [{ id: 'a', text: `消息${i}`, role: 'user' }] });
  }
  expect(list).toHaveLength(16);
  expect(list[0].id).toBe('16');
  await saveHistory(list);
  expect(await readHistory()).toEqual(list);
  await Promise.all([saveHistory(list), saveHistory([])]);
  expect(await readHistory()).toEqual([]);
});
