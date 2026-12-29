import { parseTransactionDate, sameMonth } from '@/utils/transactionDate';
import type { Transaction } from '@/services/database/schemas/Transaction';

export type Expression = 'smile' | 'happy' | 'sleepy' | 'curious';
export type Position = { edge: 'left' | 'right'; heightRatio: number };

export const frequencyMinutes = { often: 5, normal: 15, rarely: 60 };
export interface Preferences {
  character: 'waitress' | 'whale';
  display: 'full' | 'mini' | 'hidden';
  speech: boolean;
  frequency: keyof typeof frequencyMinutes;
  personality: 'gentle' | 'playful' | 'brief';
  expression: 'auto' | Expression;
  reduceMotion: boolean;
  quiet: boolean;
  quietStart: number;
  quietEnd: number;
  position: Position;
}

export const defaults: Preferences = {
  character: 'waitress',
  display: 'full', speech: true, frequency: 'normal', personality: 'gentle',
  expression: 'auto', reduceMotion: false, quiet: false, quietStart: 22, quietEnd: 8,
  position: { edge: 'right', heightRatio: 0.94 },
};

export function readPreferences(raw: string | null): Preferences {
  if (!raw) return defaults;
  try {
    const saved = JSON.parse(raw);
    const prefs = { ...defaults };
    for (const key of ['speech', 'reduceMotion', 'quiet'] as const) {
      if (typeof saved[key] === 'boolean') prefs[key] = saved[key];
    }
    for (const key of ['quietStart', 'quietEnd'] as const) {
      if (Number.isInteger(saved[key]) && saved[key] >= 0 && saved[key] < 24) prefs[key] = saved[key];
    }
    if (['waitress', 'whale'].includes(saved.character)) prefs.character = saved.character;
    if (['full', 'mini', 'hidden'].includes(saved.display)) prefs.display = saved.display;
    if (Object.keys(frequencyMinutes).includes(saved.frequency)) prefs.frequency = saved.frequency;
    if (['gentle', 'playful', 'brief'].includes(saved.personality)) prefs.personality = saved.personality;
    if (['auto', 'smile', 'happy', 'sleepy', 'curious'].includes(saved.expression)) prefs.expression = saved.expression;
    const position = saved.position;
    if (['left', 'right'].includes(position?.edge) && Number.isFinite(position.heightRatio)) {
      prefs.position = { edge: position.edge, heightRatio: clamp(position.heightRatio, 0, 1) };
    }
    return prefs;
  } catch {
    return defaults;
  }
}

export function isQuiet(prefs: Preferences, hour: number) {
  const { quiet, quietStart: start, quietEnd: end } = prefs;
  return quiet && (start < end ? hour >= start && hour < end : hour >= start || hour < end);
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export type Bounds = { left: number; right: number; top: number; bottom: number };

export function snap(x: number, y: number, bounds: Bounds): Position {
  const { left, right, top, bottom } = bounds;
  return {
    edge: x < (left + right) / 2 ? 'left' : 'right',
    heightRatio: clamp((y - top) / Math.max(1, bottom - top), 0, 1),
  };
}

export function anchor(position: Position, bounds: Bounds) {
  return {
    x: bounds[position.edge],
    y: bounds.top + (bounds.bottom - bounds.top) * position.heightRatio,
  };
}

type Entry = Pick<Transaction, 'date' | 'type' | 'fee'>;
type Tip = { text: string; expression: Expression };

export const invitation = {
  gentle: '我在呢～\n陪你看看账？',
  playful: '咕噜～\n戳我查账！',
  brief: '点我查账',
};

// Keep amounts and account names private; break longer lines at a natural pause.
export function companionTip(
  transactions: readonly Entry[],
  now: Date,
  personality: Preferences['personality'],
  turn: number,
): Tip {
  const days = new Set<number>();
  let today = 0;
  let transfer = false;
  let fee = false;
  let income = false;
  for (const entry of transactions) {
    const date = parseTransactionDate(entry.date);
    if (!sameMonth(date, now) || date > now) continue;
    days.add(date.getDate());
    if (date.getDate() !== now.getDate()) continue;
    today++;
    if (entry.type === 'transfer') {
      transfer = true;
      if ((entry.fee ?? 0) > 0) fee = true;
    }
    if (entry.type === 'income') income = true;
  }

  const tips: Tip[] = [];
  function add(expression: Expression, gentle: string, playful: string, brief: string) {
    tips.push({ expression, text: { gentle, playful, brief }[personality] });
  }
  if (today > 0) {
    add('happy', `今天记了 ${today} 笔\n送你一颗星！`, `今天 ${today} 笔！\n来击个鳍～`, `今日已记 ${today} 笔。`);
  } else if (!days.size) {
    add('curious', '本月第一笔\n想记点什么？', '咦，本月第一笔\n藏哪儿啦？', '本月暂无记录。');
  } else {
    add('smile', '今天想记点什么？', '今天的第一笔\n等你投喂～', '今日暂无记录。');
  }
  if (transfer) {
    if (fee) add('curious', '今天转账的手续费\n要核对一下吗？', '转账的小尾巴…\n是手续费呀！', '今日转账含手续费。');
    else add('smile', '转账本金\n不算支出哦～', '钱搬家啦！\n本金不算支出', '转账本金不计支出。');
  }
  if (income) add('happy', '今天有收入\n要存一点吗？', '叮！有收入～\n给存钱罐分点？', '今日有收入。');
  if (days.size > 1) add('happy', `这个月记账\n有 ${days.size} 天啦～`, `这个月记了 ${days.size} 天\n给你鼓鼓鳍！`, `本月已记账 ${days.size} 天。`);
  tips.push({ expression: 'smile', text: invitation[personality] });
  return tips[turn % tips.length];
}
