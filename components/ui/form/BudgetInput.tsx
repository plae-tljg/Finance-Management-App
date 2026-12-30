import React, { memo } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { router } from 'expo-router';
import { Text } from '@/components/base/Text';
import { ChoiceGrid } from './ChoiceGrid';
import type { Budget } from '@/services/database/schemas/Budget';
import theme from '@/theme';

interface BudgetInputProps {
  budgets: Budget[];
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  date: Date;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}

export const BudgetInput = memo(function BudgetInput({
  budgets, selectedId, onSelect, date, loading, error, onRetry,
}: BudgetInputProps) {
  const missing = selectedId != null && !budgets.some(b => b.id === selectedId);
  return (
    <View style={styles.container}>
      <Text variant="caption">预算（可选）</Text>
      <ChoiceGrid columns={2} choices={[
        { key: 'none', label: '不关联预算', selected: selectedId === null, onPress: () => onSelect(null) },
        ...budgets.map(budget => ({
          key: budget.id, label: `${budget.name} · ¥${budget.amount.toFixed(2)}`,
          selected: selectedId === budget.id, onPress: () => onSelect(selectedId === budget.id ? null : budget.id),
        })),
      ]} />
      {loading ? <Text variant="caption">加载预算中…</Text> : (
        <>
          {missing && <Text variant="caption">保留原预算 #{selectedId}，可选择取消关联。</Text>}
          {error ? (
            <TouchableOpacity onPress={onRetry}>
              <Text style={styles.link}>加载预算失败，点击重试</Text>
            </TouchableOpacity>
          ) : budgets.length === 0 && (
            <>
              <Text variant="caption">该月份没有匹配的预算，可直接保存。</Text>
              <TouchableOpacity onPress={() => router.push(`/budget?year=${date.getFullYear()}&month=${date.getMonth() + 1}`)}>
                <Text style={styles.link}>去预算管理创建</Text>
              </TouchableOpacity>
            </>
          )}
        </>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  container: { gap: theme.spacing.sm },
  link: { fontSize: theme.fontSize.sm, color: theme.colors.primaryDark, paddingVertical: theme.spacing.xs },
});
