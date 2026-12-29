import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import {
  destinations, localDate, money, typeLabel,
  type Destination, type Draft, type Message, type Usage,
} from '@/services/assistant/types';
import type { useSecretary } from './useSecretary';

type Secretary = ReturnType<typeof useSecretary>;
type Icon = keyof typeof Ionicons.glyphMap;
export const primary = '#1755B5';

export function Button({ title, icon, onPress, disabled, filled, compact, danger }: {
  title: string; icon?: Icon; onPress(): void; disabled?: boolean;
  filled?: boolean; compact?: boolean; danger?: boolean;
}) {
  const color = filled ? 'white' : danger ? '#A32F24' : primary;
  return (
    <Pressable accessibilityLabel={title} accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.button, compact && styles.compact,
        filled && { backgroundColor: danger ? '#A32F24' : primary }, (pressed || disabled) && { opacity: 0.45 }]}>
      {icon && <Ionicons name={icon} color={color} size={compact ? 21 : 16} />}
      {!compact && <Text style={{ color, fontWeight: '600' }}>{title}</Text>}
    </Pressable>
  );
}

export function Links({ items, period }: { items: Destination[]; period?: string }) {
  return (
    <View style={styles.row}>
      {items.map(key => {
        const route = destinations[key];
        const query = period && /^\d{4}-\d{2}$/.test(period) && ['review', 'inbox', 'balances'].includes(key)
          ? `?year=${period.slice(0, 4)}&month=${Number(period.slice(5))}` : '';
        return route && <Button key={key} title={route.label} onPress={() => router.push(`${route.href}${query}` as Href)} />;
      })}
    </View>
  );
}

function DraftCard({ draft, secretary }: { draft: Draft; secretary: Secretary }) {
  const [choosing, setChoosing] = useState(false);
  const { entry, state } = draft;
  const transfer = entry.type === 'transfer';
  const select = !transfer && !entry.categoryId;
  const disabled = secretary.busy;
  const categories = secretary.categories.filter(c => c.type === entry.type && c.isActive);
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text selectable style={[styles.heading, { flex: 1 }]}>{entry.name}</Text>
        <Text style={styles.heading}>{typeLabel[entry.type]} {money(entry.amount)}</Text>
      </View>
      <Text style={styles.note}>{localDate(new Date(entry.date))} · {entry.paymentMethod ?? '未指定支付方式'}</Text>
      <Text style={styles.note}>{draft.account ?? '未指定账户'}{transfer
        ? ` → ${draft.toAccount} · 手续费 ${money(entry.fee ?? 0)}`
        : ` · ${draft.category ?? '待选分类'} · ${draft.budget ?? '未关联预算'}`}</Text>
      {state === 'pending' ? (
        <>
          {!transfer && (select || choosing) && (
            <View style={styles.row}>
              {categories.length ? categories.map(c => (
                <Button title={c.name} key={c.id} disabled={disabled} onPress={() => {
                  if (entry.categoryId !== c.id) {
                    void secretary.review(draft, { ...draft, category: c.name, budget: undefined,
                      entry: { ...entry, categoryId: c.id, budgetId: null } });
                  }
                  setChoosing(false);
                }} />
              )) : <Text style={styles.note}>请先在分类管理中启用收支分类。</Text>}
            </View>
          )}
          <View style={styles.row}>
            <Button title={select ? '请先选分类' : '确认入账'} filled disabled={disabled || select}
              onPress={() => secretary.review(draft, { ...draft, state: 'saved' })} />
            {!transfer && !select && <Button title={choosing ? '收起' : '换分类'} disabled={disabled} onPress={() => setChoosing(!choosing)} />}
            <Button title="放弃" disabled={disabled} onPress={() => secretary.review(draft, { ...draft, state: 'discarded' })} />
          </View>
        </>
      ) : <Text style={styles.note}>{state === 'saved' ? '✓ 已入账' : '已放弃'}</Text>}
    </View>
  );
}

function usageLabel(u: Usage) {
  const partial = (count: number) => count < u.requests ? '（部分）' : '';
  const tokens = u.withTokens ? `${u.tokens} tokens${partial(u.withTokens)}` : '未返回用量';
  const cost = u.withCost ? `费用 ${Number(u.cost.toPrecision(6))} ${u.currency || '（单位以服务商为准）'}${partial(u.withCost)}` : '未返回费用';
  return `${tokens} · ${cost}`;
}

export function Bubble({ message, secretary, showActivity }: {
  message: Message; secretary: Secretary; showActivity: boolean;
}) {
  if (message.role === 'user') return (
    <View style={styles.sent}><Text selectable style={styles.body}>{message.text}</Text></View>
  );
  return (
    <View style={styles.answer}>
      <View style={styles.row}>
        <Ionicons name="sparkles" size={16} color={primary} />
        <Text style={styles.note}>{message.provider || '本地助手'}</Text>
      </View>
      {showActivity && !!message.activity?.length && (
        <Text style={styles.activity}>{message.activity.join('\n')}</Text>
      )}
      <Text style={styles.body} selectable>{message.text}</Text>
      {message.drafts?.map(d => <DraftCard draft={d} key={d.entry.externalId} secretary={secretary} />)}
      {!!message.links?.length && <Links items={message.links} period={message.period} />}
      {!!message.usage?.requests && <Text style={styles.note}>{usageLabel(message.usage)}</Text>}
    </View>
  );
}

const skills: { name: string; prompt: string; icon: Icon }[] = [
  { name: '分析收支', prompt: '本月的钱花在哪了？', icon: 'pie-chart-outline' },
  { name: '检查预算', prompt: '本月哪些预算快用完了？', icon: 'speedometer-outline' },
  { name: '一句话记账', prompt: '午餐 28，地铁 4', icon: 'create-outline' },
  { name: '核对余额', prompt: '帮我核对本月账户余额', icon: 'wallet-outline' },
];

export function Welcome({ prefill }: { prefill(value: string): void }) {
  return (
    <View style={styles.welcome}>
      <Ionicons name="sparkles" size={32} color={primary} />
      <Text style={styles.title}>今天想整理哪笔账？</Text>
      <Text style={styles.note}>默认在本地处理。记账前，我会先把草稿交给你核对。</Text>
      <View style={styles.skills}>
        {skills.map(s => (
          <Pressable key={s.name} accessibilityRole="button" onPress={() => prefill(s.prompt)}
            style={({ pressed }) => [styles.card, styles.skill, pressed && { backgroundColor: '#EFF5FE' }]}>
            <Ionicons name={s.icon} size={21} color={primary} />
            <Text style={styles.heading}>{s.name}</Text>
            <Text style={styles.note}>{s.prompt}</Text>
          </Pressable>
        ))}
      </View>
      <Links items={['inbox', 'review', 'preferences', 'config']} />
    </View>
  );
}

export const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  title: { fontSize: 23, fontWeight: '700', color: '#192E4D' },
  heading: { fontSize: 16, fontWeight: '600', color: '#192E4D', flexShrink: 1 },
  body: { fontSize: 16, lineHeight: 25, color: '#192E4D' },
  note: { fontSize: 13, lineHeight: 20, color: '#546781', flexShrink: 1 },
  activity: { color: '#526581', fontSize: 13, lineHeight: 21, paddingLeft: 10,
    borderLeftWidth: 2, borderLeftColor: '#B7C9E3' },
  card: { borderRadius: 16, padding: 14, gap: 8, borderWidth: 1, borderColor: '#DBE4F0', backgroundColor: '#FFF' },
  sent: { alignSelf: 'flex-end', backgroundColor: '#E3EFFF', borderRadius: 18,
    borderBottomRightRadius: 4, maxWidth: '90%', paddingVertical: 10, paddingHorizontal: 15 },
  answer: { gap: 10, paddingHorizontal: 3 },
  button: { borderRadius: 12, backgroundColor: '#ECF3FF', paddingHorizontal: 12,
    minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  compact: { minWidth: 40, paddingHorizontal: 8, backgroundColor: 'transparent' },
  welcome: { flex: 1, justifyContent: 'center', gap: 12, paddingVertical: 10 },
  skills: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginVertical: 8 },
  skill: { flexGrow: 1, flexBasis: '46%', minWidth: 130 },
});
