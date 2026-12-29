import { PAYMENT_METHODS } from '@/services/database/schemas/Transaction';
import { check, fields, localDate, newId, validDate, type Draft, type Entry, type Ledger } from './types';

const methods: readonly string[] = PAYMENT_METHODS;
const entryFields = ['name', 'type', 'amount', 'date', 'paymentMethod', 'account', 'toAccount', 'fee', 'category'];
const amountError = '请填写正数金额，最多保留两位小数。';

function amount(value: unknown): value is number {
  return typeof value === 'number' && value > 0 && value < 1e10 && /^\d+(\.\d{1,2})?$/.test(String(value));
}

function label(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 80
    && !/[\n\r\t\u202a-\u202e\u2066-\u2069]/.test(value);
}

function inferCategory(name: string) {
  if (/餐|饭|咖啡|奶茶|饮料|外卖|小吃|面包|早[点饭]/.test(name)) return '餐饮';
  if (/地铁|公交|打车|滴滴|停车|加油|出租车/.test(name)) return '交通';
  if (/淘宝|京东|购物|超市/.test(name)) return '购物';
  if (/工资|奖金|薪水/.test(name)) return '工资';
  if (/房租|水电|物业/.test(name)) return '家用';
  if (/话费|网费|电费|保险/.test(name)) return '账单';
}

function resolve<T extends { name: string }>(items: T[], name: unknown) {
  if (name === undefined) return;
  const matches = items.filter(it => it.name === name);
  check(matches.length === 1, '账户或分类名称不存在或有重名，请核对后重试。');
  return matches[0];
}

export async function draftEntries(items: unknown, ledger: Ledger, now: Date): Promise<Draft[]> {
  check(Array.isArray(items) && items.length > 0 && items.length <= 8, '每次可以起草 1 至 8 笔。');
  const [allAccounts, allCategories, prefs] = await Promise.all([
    ledger.accounts(), ledger.categories(), ledger.preferences(),
  ]);
  const accounts = allAccounts.filter(a => a.isActive);
  const months = new Map<string, ReturnType<Ledger['budgets']>>();
  return Promise.all(items.map(async (item): Promise<Draft> => {
    fields(item, entryFields);
    const { name, type, amount: value, date = localDate(now), fee = 0 } = item;
    check(label(name), '请提供简短的交易名称。');
    check(type === 'income' || type === 'expense' || type === 'transfer');
    check(amount(value), amountError);
    check(validDate(date), '请检查日期，格式为 YYYY-MM-DD。');
    const transfer = type === 'transfer';
    check(fee === 0 || (transfer && amount(fee)), '手续费仅适用于转账，请检查金额。');
    check(transfer ? !item.category && item.account && item.toAccount : item.toAccount === undefined,
      '转账需要明确的转出和转入账户，例如：从现金转到银行账户 100。');
    const account = resolve(accounts, item.account) ?? accounts.find(a => a.id === prefs.defaultAccountId);
    const toAccount = resolve(accounts, item.toAccount);
    check(!transfer || (account && toAccount && account.id !== toAccount.id), '请使用两个不同的账户。');
    const method = item.paymentMethod === undefined ? (transfer ? null : prefs.defaultPaymentMethod ?? null) : item.paymentMethod;
    check(method === null || (typeof method === 'string' && methods.includes(method)), '请检查支付方式。');
    const categories = allCategories.filter(c => c.isActive && c.type === type);
    const rule = prefs.merchantRules.find(r => r.keyword && name.toLowerCase().includes(r.keyword.toLowerCase()));
    const category = resolve(categories, item.category)
      ?? categories.find(c => c.id === rule?.categoryId)
      ?? categories.find(c => name.includes(c.name))
      ?? categories.find(c => c.name === inferCategory(name));
    const month = date.slice(0, 7);
    if (type === 'expense' && category && !months.has(month)) {
      months.set(month, ledger.budgets(Number(month.slice(0, 4)), Number(month.slice(5))));
    }
    const matching = (await months.get(month))?.filter(b => type === 'expense'
      && b.categoryId === category?.id && (b.accountId == null || b.accountId === account?.id));
    const budget = matching?.length === 1 ? matching[0] : undefined;
    return {
      state: 'pending', category: category?.name, account: account?.name,
      toAccount: toAccount?.name, budget: budget?.name,
      entry: {
        name: name.trim(), type, amount: value, description: null, fee, paymentMethod: method,
        accountId: account?.id ?? null, toAccountId: toAccount?.id ?? null,
        categoryId: category?.id ?? null, budgetId: budget?.id ?? null,
        date: new Date(`${date}T12:00:00`).toISOString(),
        source: 'assistant', externalId: `assistant:${newId()}`,
      },
    };
  }));
}

// Only called by a draft's confirm button. Recheck persisted data and stale
// account/category labels, and reuse the same externalId on every retry.
export async function confirmDraft(draft: Draft, ledger: Ledger, create: (entry: Entry) => Promise<unknown>) {
  const e = draft.entry;
  const date = new Date(e.date);
  check(draft.state === 'pending' && e.source === 'assistant' && e.externalId?.startsWith('assistant:')
    && label(e.name) && amount(e.amount) && validDate(localDate(date)) && e.description === null
    && (e.paymentMethod == null || methods.includes(e.paymentMethod))
    && (e.type === 'expense' || e.type === 'income' || e.type === 'transfer')
    && (e.type === 'transfer'
      ? e.accountId && e.toAccountId && e.accountId !== e.toAccountId && e.categoryId == null && (e.fee === 0 || amount(e.fee))
      : e.categoryId && e.toAccountId == null && e.fee === 0), '草稿无效，请重新生成。');
  const [accounts, categories, budgets] = await Promise.all([
    ledger.accounts(), ledger.categories(),
    e.budgetId == null ? [] : ledger.budgets(date.getFullYear(), date.getMonth() + 1),
  ]);
  const active = (id?: number | null, name?: string) => id == null
    ? !name : accounts.some(a => a.isActive && a.id === id && a.name === name);
  check(active(e.accountId, draft.account) && active(e.toAccountId, draft.toAccount)
    && (e.categoryId == null ? !draft.category : categories.some(c =>
      c.isActive && c.type === e.type && c.id === e.categoryId && c.name === draft.category))
    && (e.budgetId == null ? !draft.budget : budgets.some(b =>
      e.type === 'expense' && b.id === e.budgetId && b.name === draft.budget && b.categoryId === e.categoryId
      && (b.accountId == null || b.accountId === e.accountId))), '账户、分类或预算已变更，请重新生成草稿。');
  await create(e);
}

export function parseEntries(prompt: string, today: Date) {
  check(!/\d[,，]\d/.test(prompt), '金额请不要使用千位分隔符，多笔请用换行分开。');
  return prompt.replace(/^(?:请|帮我|请帮我)?(?:记一笔|记账|记下|记录|记|添加)(?:[：: ]+)?/, '')
    .split(/[,，;；、\n]+/).filter(s => s.trim()).map(raw => {
      let text = raw.trim();
      const when = text.match(/^(今天|昨天|前天|\d{4}-\d\d-\d\d)/)?.[0];
      text = text.slice(when?.length ?? 0).trim();
      const d = new Date(today);
      d.setDate(d.getDate() - (when === '昨天' ? 1 : when === '前天' ? 2 : 0));
      const date = when?.includes('-') ? when : localDate(d);
      const fee = text.match(/手续费\s*(\d+(?:\.\d+)?)\s*元?$/);
      if (fee) text = text.slice(0, fee.index).trim();
      const digits = text.match(/\d+(?:\.\d+)?/g);
      check(digits?.length === 1 && !/\d\s*[万千百]|明天|上周|上月|上个月|月\d|[日号]$/.test(text)
        && !/[+\-负.−]\s*[¥￥]?\s*\d|\d\.(?!\d)/.test(text),
      '每笔请写一个金额，多笔用逗号分隔。例如：昨天午餐 28，地铁 4。');
      const value = Number(digits[0]);
      text = text.replace(/[¥￥]?\s*\d+(?:\.\d+)?\s*(?:元|块钱|块)?/, '').trim();
      if (/转账|转到|转给|转入|转至/.test(text)) {
        const pair = text.match(/^(?:转账)?\s*从?(.+?)\s*转(?:账)?(?:给|到|至|入)\s*(.+)$/);
        check(pair, '转账格式：从现金转到银行账户 100 手续费 1。');
        return { type: 'transfer', name: '转账', amount: value, date, account: pair[1].trim(),
          toAccount: pair[2].trim(), fee: Number(fee?.[1] ?? 0) };
      }
      check(!fee, '手续费仅适用于转账。');
      const method = methods.find(m => text.includes(m)) ?? (text.includes('微信') ? '微信支付' : undefined);
      const type = /收入|到账|工资|奖金|薪水|收到|收款|入账/.test(text) ? 'income' : 'expense';
      const name = text.replace(/(?:用)?(?:微信支付|微信|现金|支付宝|银行卡|其他)/, '')
        .replace(/收入|支出|到账|收到|支付|花了|入账|收款/, '').trim();
      return { name: name || (type === 'income' ? '收入' : '支出'), date, type, amount: value, paymentMethod: method };
    });
}
