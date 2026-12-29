import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Text } from '@/components/base/Text';
import type { Period } from '@/services/business/insights';
import theme from '@/theme';

export const money = (value: number) => `${value < 0 ? '−' : ''}¥${Math.abs(value).toFixed(2)}`;
export const percent = (value: number) => `${(100 * value).toFixed(1)}%`;
export const query = ({ year, month }: Period) => `year=${year}&month=${month}`;
export function compare(value: number, previous: number) {
  const delta = Math.round((value - previous) * 100) / 100;
  return delta === 0 ? '与上月持平'
    : `比上月${delta > 0 ? '多' : '少'} ${money(Math.abs(delta))}${previous > 0 ? `（${percent(Math.abs(delta) / previous)}）` : ''}`;
}

type Filter = { paymentMethod: string } | { accountId: number } | { categoryId: number | 'unknown' | 'transfer' } | { unbudgeted: 1 };
export function openTransactions(period: Period, filter?: Filter) {
  const extra = filter ? Object.entries(filter).map(([key, value]) => `&${key}=${encodeURIComponent(value)}`).join('') : '';
  router.push(`/transaction?${query(period)}${extra}`);
}

export function ReportAction({ title, onPress, primary = false, disabled = false }: {
  title: string; onPress: () => void; primary?: boolean; disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [ui.action, primary && ui.primary, (pressed || disabled) && { opacity: 0.65 }]}>
      <Text style={[ui.link, primary && { color: '#fff' }]}>{title}</Text>
      <Ionicons name="chevron-forward" color={primary ? '#fff' : theme.colors.primaryDark} size={16} />
    </Pressable>
  );
}

export function ReportStatus({ failed, reload }: { failed: boolean; reload: () => void }) {
  return (
    <View style={ui.card}>
      <Text style={ui.note}>{failed ? '无法读取报表，请检查连接后重试。' : '正在整理账单…'}</Text>
      {failed && <ReportAction title="重新加载" onPress={reload} />}
    </View>
  );
}

export const ui = StyleSheet.create({
  page: { width: '100%', maxWidth: 780, alignSelf: 'center', gap: 14, paddingTop: 6 },
  card: { backgroundColor: theme.colors.surface, borderRadius: 18, padding: 18, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  section: { borderTopWidth: 1, borderColor: theme.colors.borderLight, paddingTop: 12, gap: 6 },
  heading: { color: theme.colors.text, fontSize: 19, fontWeight: '700' },
  amount: { color: theme.colors.text, fontWeight: '600', fontVariant: ['tabular-nums'] },
  note: { color: theme.colors.textSecondary, fontSize: 14, lineHeight: 21 },
  warn: { color: '#AB3D23' },
  good: { color: '#067365' },
  link: { color: theme.colors.primaryDark, fontWeight: '600', fontSize: 15, flexShrink: 1 },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
    borderRadius: 12, minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#E8F0FF' },
  primary: { backgroundColor: theme.colors.primaryDark },
  track: { height: 7, backgroundColor: '#DFE6EC', borderRadius: 6, overflow: 'hidden', flexDirection: 'row' },
  hint: { backgroundColor: '#E8F4F1', color: '#165A53', padding: 12, borderRadius: 10, fontSize: 14, lineHeight: 21 },
});
