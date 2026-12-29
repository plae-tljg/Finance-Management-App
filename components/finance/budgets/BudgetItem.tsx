import React, { memo } from 'react';
import { StyleSheet, View, TouchableOpacity, Alert, Platform } from 'react-native';
import { Text } from '@/components/base/Text';
import type { BudgetWithCategory } from '@/services/database/schemas/Budget';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { BudgetProgress } from './BudgetProgress';
import theme from '@/theme';

interface BudgetItemProps {
  budget: BudgetWithCategory;
  onDelete: () => void;
  onEdit: () => void;
}

export const PERIOD_TEXTS = { daily: '日', weekly: '周', monthly: '月', yearly: '年' };

export const BudgetItem = memo(function BudgetItem({ budget, onDelete, onEdit }: BudgetItemProps) {
  const handleDelete = () => {
    const message = `确定要删除「${budget.name}」吗？已关联交易的预算无法删除。`;
    if (Platform.OS === 'web') {
      if (window.confirm(message)) onDelete();
      return;
    }
    Alert.alert('删除预算', message, [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: onDelete },
    ]);
  };
  const details = () => router.push({ pathname: '/budget/[id]', params: { id: budget.id } });

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" onPress={details} style={styles.info}>
          <Text style={styles.name}>{budget.name}</Text>
          {budget.description ? <Text variant="caption" numberOfLines={1}>{budget.description}</Text> : null}
          <Text variant="caption">{budget.categoryName} · {PERIOD_TEXTS[budget.period]}预算</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityLabel="编辑预算" onPress={onEdit} style={styles.action}>
          <Ionicons name="pencil" size={22} color={theme.colors.primary} />
        </TouchableOpacity>
        <TouchableOpacity accessibilityLabel="删除预算" onPress={handleDelete} style={styles.action}>
          <Ionicons name="trash" size={22} color={theme.colors.danger} />
        </TouchableOpacity>
      </View>
      <TouchableOpacity accessibilityRole="button" onPress={details}>
        <BudgetProgress budget={budget} />
        <Text style={styles.link}>查看详情与调整记录 ›</Text>
      </TouchableOpacity>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.md,
    marginBottom: theme.spacing.sm,
    padding: theme.spacing.md,
    ...theme.shadows.sm,
  },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: theme.spacing.sm },
  info: { flex: 1, gap: theme.spacing.xs },
  name: { fontSize: theme.fontSize.md, fontWeight: theme.fontWeight.semibold, color: theme.colors.text },
  action: { padding: theme.spacing.sm, marginLeft: theme.spacing.xs },
  link: { fontSize: theme.fontSize.sm, color: theme.colors.primary, marginTop: theme.spacing.md },
});
