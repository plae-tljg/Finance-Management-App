import { calculateReconciliation } from '@/services/business/reconciliation';
import { cashTotals, shiftMonth, spendingInsights, suggestBudgets, sumMoney } from '@/services/business/insights';
import { expenseAmount, PAYMENT_METHODS, type Transaction } from '@/services/database/schemas/Transaction';
import { parseTransactionDate } from '@/utils/transactionDate';
import { draftEntries } from './drafts';
import { check, fields, localDate, money, typeLabel, validDate, type Answer, type Ledger } from './types';

const month = { type: 'string', description: 'YYYY-MM，省略为本月' };
const query = {
  month, date: { type: 'string', description: '仅查一天 YYYY-MM-DD，可省略 month' },
  keyword: { type: 'string', description: '名称、分类或支付方式中的关键词' },
  type: { type: 'string', enum: Object.keys(typeLabel) },
};
const entry = {
  name: { type: 'string' }, type: query.type, amount: { type: 'number' },
  date: { type: 'string', description: 'YYYY-MM-DD，默认今天' },
  paymentMethod: { type: 'string', enum: PAYMENT_METHODS }, fee: { type: 'number' },
  category: { type: 'string' }, account: { type: 'string' }, toAccount: { type: 'string' },
};
const definitions = {
  search: { label: '查找流水', description: '按月筛选账本，返回合计与最近 8 笔', properties: query },
  summary: { label: '汇总收支', description: '按月汇总收入、支出、结余和分类', properties: query },
  review: { label: '月度复盘', description: '比较上月、消费习惯、未关联预算的支出和下月预算建议', properties: { month } },
  budgets: { label: '检查预算', description: '月度预算使用和超支情况', properties: { month } },
  reconcile: { label: '核对余额', description: '核对月初、月末余额及账本差额', properties: { month } },
  draft: {
    label: '生成记账草稿', description: '仅用户要求记账时调用一次，不会保存。可省略未明确的分类、账户、支付方式。转账须给出两个账户名称。',
    properties: { entries: { type: 'array', minItems: 1, maxItems: 8,
      items: { type: 'object', properties: entry, required: ['type', 'name', 'amount'], additionalProperties: false } } },
  },
};
export const toolSchemas = Object.entries(definitions).map(([name, info]) => ({
  type: 'function' as const,
  function: {
    name, description: info.description,
    parameters: { type: 'object', properties: info.properties, required: name === 'draft' ? ['entries'] : [], additionalProperties: false },
  },
}));

const cents = (n: number) => Math.round(n * 100);
const yuan = (n: number) => money(n / 100);
const short = (s: string) => s.replace(/[\r\n\t]/g, ' ').slice(0, 40);
const dateOf = (row: Transaction) => localDate(parseTransactionDate(row.date));
function total(rows: Transaction[]) {
  const { income, expense, balance } = cashTotals(rows);
  const transfer = sumMoney(rows, t => t.type === 'transfer' ? t.amount : 0);
  return `收入 ${money(income)} · 支出 ${money(expense)}\n结余 ${money(balance)}`
    + (transfer ? `\n内部转账 ${money(transfer)}，仅手续费计入支出` : '');
}

export type Activity = (status: string) => void;

export async function runTool(
  name: string, args: unknown, ledger: Ledger, now: Date, activity: Activity,
): Promise<Answer> {
  check(Object.prototype.hasOwnProperty.call(definitions, name), '不支持这个工具。');
  const definition = definitions[name as keyof typeof definitions];
  fields(args, Object.keys(definition.properties));
  if (name === 'draft') {
    activity(definition.label);
    const drafts = await draftEntries(args.entries, ledger, now);
    return { drafts, text: `已起草 ${drafts.length} 笔，尚未入账。请逐笔核对并确认。` };
  }
  const { date, keyword = '', type } = args;
  check(date === undefined || validDate(date), '请检查日期。');
  check(typeof keyword === 'string' && keyword.length <= 60, '关键词请控制在 60 个字以内。');
  check(type === undefined || type === 'expense' || type === 'income' || type === 'transfer');
  const period = args.month === undefined ? (date ?? localDate(now)).slice(0, 7) : args.month;
  check(typeof period === 'string' && validDate(`${period}-01`) && (!date || date.startsWith(period)), '请检查月份。');
  const [year, m] = period.split('-').map(Number);
  const title = [date || period, type && typeLabel[type], short(keyword)].filter(Boolean).join(' · ');
  activity(`${definition.label} · ${title}`);
  const rows = await ledger.transactions(year, m);
  if (name === 'review') {
    const prev = shiftMonth({ year, month: m }, -1);
    const [previous, budgets, categories] = await Promise.all([
      ledger.transactions(prev.year, prev.month), ledger.budgets(year, m), ledger.categories(),
    ]);
    const report = spendingInsights(rows, previous, budgets, categories);
    const lines = [`${title} · 月度复盘`, total(rows),
      report.hasPrevious ? `上月支出 ${money(report.prior.expense)}，本月变动 ${money(report.expense - report.prior.expense)}`
        : '暂无上月流水可供比较。',
      `未关联预算 ${report.unplanned.count} 笔，共 ${money(report.unplanned.amount)}。`,
      `不超过 20 元的消费有 ${report.small.count} 笔，合计 ${money(report.small.amount)}。`,
    ];
    if (report.recurring.length) {
      lines.push('连续两月出现同名同额消费，可核实是否为订阅：',
        ...report.recurring.slice(0, 4).map(r => `${short(r.name)} · ${money(r.average)} × ${r.count}`));
    }
    const plans = suggestBudgets(report, categories, []).sort((a, b) => b.suggested - a.suggested);
    if (plans.length) {
      lines.push('\n下月预算参考（未修改预算）', ...plans.slice(0, 5).map(p =>
        `${short(categories.find(c => c.id === p.categoryId)?.name || '分类')} · ${money(p.suggested)}（${p.reason}）`));
    }
    return { text: lines.join('\n'), links: ['review', 'inbox'], period };
  }
  if (name === 'budgets') {
    const [all, categories] = await Promise.all([ledger.budgets(year, m), ledger.categories()]);
    const budgets = all.filter(b => !categories.some(c => c.id === b.categoryId && c.type === 'income'));
    if (!budgets.length) return { text: `${title} 暂无预算。`, links: ['budget'] };
    const byId = new Map<number, number>();
    for (const t of rows) {
      if (t.budgetId != null) byId.set(t.budgetId, (byId.get(t.budgetId) ?? 0) + cents(expenseAmount(t)));
    }
    const details = budgets.map(b => {
      const spent = byId.get(b.id) ?? 0;
      return { name: short(b.name), spent, left: cents(b.amount) - spent };
    }).sort((a, b) => a.left - b.left);
    const budget = budgets.reduce((sum, b) => sum + cents(b.amount), 0);
    const used = details.reduce((sum, b) => sum + b.spent, 0);
    const lines = details.slice(0, 10).map(b =>
      `${b.name} · 已用 ${yuan(b.spent)}，${b.left < 0 ? '超支' : '剩余'} ${yuan(Math.abs(b.left))}`);
    return { links: ['budget'], text: [
      `${title} 预算 ${yuan(budget)} · 已用 ${yuan(used)}`, ...lines,
      `仅计算已关联预算的支出${details.length > 10 ? '，列出剩余额度最低的 10 项' : ''}。`,
    ].join('\n') };
  }
  if (name === 'reconcile') {
    const [accounts, balances] = await Promise.all([ledger.accounts(), ledger.balances(year, m)]);
    const results = calculateReconciliation(accounts, balances, rows);
    const lines = results.slice(0, 10).map(r => {
      const account = short(accounts.find(a => a.id === r.accountId)?.name ?? '账户');
      const format = (n: number | null) => n == null ? '待填' : money(n);
      return `${account} · ${r.difference == null ? '待补余额' : r.difference === 0 ? '已对平' : `差额 ${money(r.difference)}`}`
        + `\n期初 ${format(r.opening)}，变动 ${money(r.change)}\n预计 ${format(r.expected)}，期末 ${format(r.closing)}`;
    });
    return { links: ['balances', 'review'], period, text: [
      `${title} 对账 · ${results.length} 个账户${results.length > 10 ? '（前 10 个）' : ''}`,
      ...lines, ...(!lines.length ? ['暂无参与对账的账户。'] : []),
    ].join('\n') };
  }
  const categories = new Map((await ledger.categories()).map(c => [c.id, short(c.name)]));
  const category = (t: Transaction) => t.type === 'transfer' ? '转账手续费' : categories.get(t.categoryId ?? -1) ?? '未分类';
  const matched = rows.filter(t => (!date || dateOf(t) === date) && (!type || t.type === type)
    && (!keyword || [t.name, category(t), t.paymentMethod].some(v => v?.toLowerCase().includes(keyword.toLowerCase()))));
  if (!matched.length) return { text: `${title} 没有匹配的流水。`, links: ['add', 'image'] };
  const lines = [`${title} · ${matched.length} 笔`, total(matched)];
  if (name === 'search') {
    matched.sort((a, b) => +parseTransactionDate(b.date) - +parseTransactionDate(a.date));
    if (matched.length > 8) lines.push('最近 8 笔：');
    for (const t of matched.slice(0, 8)) {
      lines.push(`${dateOf(t).slice(5)} · ${short(t.name)} · ${typeLabel[t.type]} ${money(t.amount)}`
        + (t.fee ? `（手续费 ${money(t.fee)}）` : '') + (t.paymentMethod ? ` · ${short(t.paymentMethod)}` : ''));
    }
  } else {
    const groups = new Map<string, number>();
    for (const t of matched) {
      const cost = cents(expenseAmount(t));
      if (cost) groups.set(category(t), (groups.get(category(t)) ?? 0) + cost);
    }
    if (groups.size) lines.push('\n主要支出');
    for (const [label, value] of [...groups].sort((a, b) => b[1] - a[1]).slice(0, 5)) {
      lines.push(`${label}　${yuan(value)}`);
    }
  }
  return { text: lines.join('\n'), links: ['review'], period };
}
