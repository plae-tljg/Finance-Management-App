import React, { useEffect } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { useNavigation, useRouter } from 'expo-router';
import { Text } from '@/components/base/Text';
import { useMonthPreparation } from '@/hooks/useMonthPreparation';
import theme from '@/theme';

interface MonthPrepChecklistProps {
  year: number;
  month: number;
  /** Tapping a row jumps to the screen where the remaining work happens. */
  onPressBudgets?: () => void;
  onPressBalances?: () => void;
}

/**
 * A quiet, always-visible summary of whether the month is fully set up.
 *
 * It is not a nag — it just states the current state, so the month-over
 * ritual becomes visible instead of something you have to remember.
 */
export function MonthPrepChecklist({
  year,
  month,
  onPressBudgets,
  onPressBalances,
}: MonthPrepChecklistProps) {
  const { status, refresh } = useMonthPreparation(year, month);
  const router = useRouter();
  const navigation = useNavigation();
  useEffect(() => navigation.addListener('focus', refresh), [navigation, refresh]);

  if (!status || status.year !== year || status.month !== month) return null;

  const budgetsDone = !status.missingBudgets;
  const balancesDone = !status.missingBalances;

  const rows: Array<{
    key: string;
    label: string;
    done: boolean;
    onPress?: () => void;
  }> = [
    {
      key: 'budgets',
      label:
        status.expectedBudgetCount > 0
          ? budgetsDone
            ? `已创建 ${status.budgetCount} 个预算`
            : '仍有预算待创建'
          : status.budgetCount > 0
            ? `已创建 ${status.budgetCount} 个预算`
            : '无需创建预算',
      done: budgetsDone,
      onPress: onPressBudgets ?? (() => router.push(`/budget?year=${year}&month=${month}`)),
    },
    {
      key: 'balances',
      label:
        status.totalAccounts === 0
          ? '暂无账户参与对账，去管理账户'
          : `期初余额已确认（${status.accountsWithBalance}/${status.totalAccounts}）`,
      done: balancesDone,
      onPress: status.totalAccounts === 0
        ? () => router.push('/accounts')
        : onPressBalances ?? (() => router.push(`/accounts/monthly-balances?year=${year}&month=${month}`)),
    },
  ];

  const allDone = budgetsDone && balancesDone;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>{status.monthLabel}准备</Text>
        <Text style={[styles.state, allDone && styles.stateDone]}>
          {allDone ? '已完成' : '待处理'}
        </Text>
      </View>

      {rows.map((row) => (
        <TouchableOpacity
          key={row.key}
          style={styles.row}
          onPress={row.onPress}
          disabled={!row.onPress}
          activeOpacity={row.onPress ? 0.7 : 1}
        >
          <Text style={[styles.mark, row.done ? styles.markDone : styles.markTodo]}>
            {row.done ? '✓' : '○'}
          </Text>
          <Text style={[styles.label, row.done && styles.labelDone]}>
            {row.label} ›
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.lg,
    marginTop: theme.spacing.lg,
    ...theme.shadows.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: theme.spacing.sm,
  },
  title: {
    fontSize: theme.fontSize.md,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.text,
  },
  state: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.warning,
  },
  stateDone: {
    color: theme.colors.success,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.xs,
  },
  mark: {
    fontSize: theme.fontSize.md,
    width: 22,
  },
  markDone: {
    color: theme.colors.success,
  },
  markTodo: {
    color: theme.colors.textTertiary,
  },
  label: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.text,
  },
  labelDone: {
    color: theme.colors.textSecondary,
  },
});
