import React, { memo } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { router } from 'expo-router';
import { Text } from '@/components/base/Text';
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
      <View style={styles.grid}>
        <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: selectedId === null }}
          style={[styles.item, selectedId === null && styles.selected]} onPress={() => onSelect(null)}>
          <Text style={[styles.label, selectedId === null && styles.selectedText]}>不关联预算</Text>
        </TouchableOpacity>
        {budgets.map(budget => (
          <TouchableOpacity key={budget.id} accessibilityRole="button"
            accessibilityState={{ selected: selectedId === budget.id }}
            style={[styles.item, selectedId === budget.id && styles.selected]}
            onPress={() => onSelect(selectedId === budget.id ? null : budget.id)}>
            <Text style={[styles.label, selectedId === budget.id && styles.selectedText]}>
              {budget.name} · ¥{budget.amount.toFixed(2)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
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
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  item: { padding: theme.spacing.sm, borderRadius: theme.borderRadius.sm, backgroundColor: theme.colors.surfaceDark },
  selected: { backgroundColor: theme.colors.primary },
  label: { fontSize: theme.fontSize.sm, color: theme.colors.text },
  selectedText: { color: theme.colors.white },
  link: { fontSize: theme.fontSize.sm, color: theme.colors.primaryDark, paddingVertical: theme.spacing.xs },
});
