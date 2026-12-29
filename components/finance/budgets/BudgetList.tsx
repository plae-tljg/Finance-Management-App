import React from 'react';
import { View, Text, FlatList, StyleSheet, RefreshControl } from 'react-native';
import { BudgetItem } from './BudgetItem';
import { EmptyState } from '@/components/base/EmptyState';
import type { BudgetWithCategory } from '@/services/database/repositories/BudgetRepository';
import theme from '@/theme';

interface BudgetListProps {
  budgets: BudgetWithCategory[];
  isLoading: boolean;
  isRefreshing: boolean;
  onRefresh: () => void;
  onDelete: (id: number) => void;
  onEdit: (id: number) => void;
  /** Replaces the default "暂无预算记录" placeholder. */
  emptyComponent?: React.ReactElement | null;
}

export function BudgetList({
  budgets,
  isLoading,
  isRefreshing,
  onRefresh,
  onDelete,
  onEdit,
  emptyComponent,
}: BudgetListProps) {
  if (isLoading) {
    return (
      <View style={styles.emptyContainer}>
        <Text style={styles.loadingText}>加载中...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={budgets}
        renderItem={({ item }) => (
          <BudgetItem
            budget={item}
            onDelete={() => onDelete(item.id)}
            onEdit={() => onEdit(item.id)}
          />
        )}
        keyExtractor={(item) => item.id.toString()}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
          />
        }
        ListEmptyComponent={
          emptyComponent ?? (
            <EmptyState
              icon="📊"
              title="暂无预算记录"
              description="为这个月设置预算，记账时就能自动统计各类支出用了多少。"
            />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing.xl,
  },
  loadingText: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.md,
  },
});
