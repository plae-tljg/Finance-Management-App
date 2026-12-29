import React from 'react';
import { View, StyleSheet, TouchableOpacity, useWindowDimensions } from 'react-native';
import { Text } from '@/components/base/Text';
import { Card } from '@/components/base/Card';
import { EmptyState } from '@/components/base/EmptyState';
import { TransactionItem } from './TransactionItem';
import { useFinance } from '@/contexts/FinanceContext';
import { withDataLoading } from '@/components/base/withDataLoading';
import { router } from 'expo-router';
import theme from '@/theme';

function RecentTransactionsBase() {
  const { transactions, accounts, categories, isLoadingTransactions } = useFinance();
  const { width } = useWindowDimensions();
  const accountNames = new Map(accounts.map(a => [a.id, a.name]));
  const categoryById = new Map(categories.map(c => [c.id, c]));
  
  const recentTransactions = transactions.slice(0, 3);

  const handleViewAll = () => {
    router.push('/transaction');
  };

  return (
    <Card style={styles.card}>
      <View style={styles.sectionHeader}>
        <Text style={styles.title}>最近交易</Text>
        <TouchableOpacity onPress={handleViewAll} hitSlop={10}>
          <Text style={styles.viewAll}>查看全部</Text>
        </TouchableOpacity>
      </View>
      <View>
        {recentTransactions.length > 0 ? (
          recentTransactions.map((transaction) => (
            <TransactionItem
              key={transaction.id}
              transaction={{
                ...transaction,
                categoryName: transaction.categoryId == null ? undefined : categoryById.get(transaction.categoryId)?.name,
                categoryIcon: transaction.categoryId == null ? undefined : categoryById.get(transaction.categoryId)?.icon,
                accountName: transaction.accountId == null ? undefined : accountNames.get(transaction.accountId),
                toAccountName: transaction.toAccountId == null ? undefined : accountNames.get(transaction.toAccountId),
              }}
              showActions={false}
              compact={width < 365}
            />
          ))
        ) : isLoadingTransactions ? (
          <Text style={styles.loadingText}>加载中…</Text>
        ) : (
          <EmptyState
            compact
            icon="🧾"
            title="暂无交易记录"
            description="记一笔账，首页和报表就会开始更新。"
            actionLabel="记一笔"
            onAction={() => router.push('/add')}
          />
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: theme.spacing.lg,
    paddingBottom: theme.spacing.sm,
    borderRadius: theme.borderRadius.lg,
  },
  title: { fontSize: theme.fontSize.md, color: theme.colors.text, fontWeight: theme.fontWeight.semibold },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.xs,
  },
  viewAll: {
    color: theme.colors.primaryDark,
    fontSize: theme.fontSize.sm,
  },
  loadingText: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.sm,
  },
});

export const RecentTransactions = withDataLoading(RecentTransactionsBase, {
  loadingMessage: "加载最近交易...",
  errorMessage: "加载交易失败"
});
