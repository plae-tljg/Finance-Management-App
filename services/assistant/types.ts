import type { getPreferences } from '@/services/business/preferences';
import type { Account } from '@/services/database/schemas/Account';
import type { AccountMonthlyBalance } from '@/services/database/schemas/AccountMonthlyBalance';
import type { Budget } from '@/services/database/schemas/Budget';
import type { Category } from '@/services/database/schemas/Category';
import type { Transaction } from '@/services/database/schemas/Transaction';

// Intentionally excludes all mutation methods and raw database access.
export interface Ledger {
  transactions(year: number, month: number): Promise<Transaction[]>;
  budgets(year: number, month: number): Promise<Budget[]>;
  balances(year: number, month: number): Promise<AccountMonthlyBalance[]>;
  accounts(): Promise<Account[]>;
  categories(): Promise<Category[]>;
  preferences: typeof getPreferences;
}

export const destinations = {
  image: { label: '导入截图', href: '/add?import=1' },
  inbox: { label: '待处理', href: '/inbox' },
  review: { label: '月度复盘', href: '/reports/review' },
  config: { label: '模型设置', href: '/settings/ai-config' },
  preferences: { label: '记账偏好', href: '/settings/preferences' },
  add: { label: '手动记账', href: '/add' },
  budget: { label: '预算管理', href: '/budget' },
  balances: { label: '账户余额', href: '/accounts/monthly-balances' },
} as const;
export type Destination = keyof typeof destinations;
export type Entry = Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>;
export interface Draft {
  entry: Entry;
  category?: string;
  account?: string;
  toAccount?: string;
  budget?: string;
  state: 'pending' | 'saved' | 'discarded';
}

export interface Answer {
  text: string;
  drafts?: Draft[];
  links?: Destination[];
  period?: string;
  usage?: Usage;
}
export interface Usage {
  requests: number;
  tokens: number;
  withTokens: number;
  cost: number;
  withCost: number;
  currency?: string;
}
export interface Message extends Answer {
  id: string;
  role: 'user' | 'assistant';
  activity?: string[];
  provider?: string;
}
export interface Conversation {
  id: string;
  messages: Message[];
}

export function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function localDate(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function validDate(value: unknown): value is string {
  return typeof value === 'string' && /^(19|20)\d\d-\d\d-\d\d$/.test(value)
    && localDate(new Date(`${value}T12:00:00`)) === value;
}

export function money(amount: number) {
  return `${amount < 0 ? '−' : ''}¥${Math.abs(amount).toFixed(2)}`;
}

export const typeLabel = { expense: '支出', income: '收入', transfer: '转账' };

export function check(condition: unknown, message = '请检查工具参数。'): asserts condition {
  if (!condition) throw new InputError(message);
}

export class InputError extends Error {}

export function fields(data: unknown, keys: string[]): asserts data is Record<string, unknown> {
  check(data && typeof data === 'object' && !Array.isArray(data)
    && Object.keys(data).every(k => keys.includes(k)));
}
