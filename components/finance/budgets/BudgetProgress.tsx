import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/base/Text';
import type { BudgetWithCategory } from '@/services/database/schemas/Budget';
import { formatCurrency } from '@/utils/format';
import theme from '@/theme';

export function BudgetProgress({ budget }: { budget: BudgetWithCategory }) {
  const { amount, originalAmount, spent } = budget;
  const income = budget.categoryType === 'income';
  const progress = amount > 0 ? (spent / amount) * 100 : 0;
  const tint = income ? theme.colors.income : spent > amount ? theme.colors.danger : theme.colors.primary;
  const remaining = (limit: number) => {
    const delta = Math.round(limit * 100) - Math.round(spent * 100);
    const label = income ? (delta < 0 ? '超收' : '待收') : (delta < 0 ? '超支' : '剩余');
    return `${label} ${formatCurrency(Math.abs(delta) / 100)}`;
  };
  return (
    <View>
      <View style={styles.row}>
        <Text style={styles.amount}>{income ? '已收入' : '已支出'} {formatCurrency(spent)}</Text>
        <Text style={{ color: tint }}>{progress.toFixed(1)}%</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.bar, { width: `${Math.min(100, Math.max(0, progress))}%`, backgroundColor: tint }]} />
      </View>
      <View style={styles.row}>
        <Text variant="caption">原始预算 {originalAmount == null ? '未记录' : formatCurrency(originalAmount)}</Text>
        {originalAmount != null && <Text variant="caption">{remaining(originalAmount)}</Text>}
      </View>
      <View style={styles.row}>
        <Text style={styles.current}>当前预算 {formatCurrency(amount)}</Text>
        <Text style={[styles.current, { color: tint }]}>{remaining(amount)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between',
    gap: theme.spacing.xs, marginTop: theme.spacing.xs,
  },
  amount: { fontWeight: theme.fontWeight.semibold },
  current: { fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold },
  track: {
    marginVertical: theme.spacing.sm, borderRadius: 4, overflow: 'hidden',
    backgroundColor: theme.colors.borderLight,
  },
  bar: { height: 6, borderRadius: 4 },
});
