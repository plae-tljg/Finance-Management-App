import React from 'react';
import { View, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/base/Text';
import { PageTemplate } from '@/components/base/PageTemplate';
import { FinanceOverview } from '@/components/finance/summary/FinanceOverview';
import { RecentTransactions } from '@/components/finance/transactions/RecentTransactions';
import { MonthPrepPrompt } from '@/components/finance/common/MonthPrepPrompt';
import { useFinance } from '@/contexts/FinanceContext';
import theme from '@/theme';

export default function DashboardScreen() {
  // FinanceProvider loads the ledger once. Keep the dashboard mounted on refresh.
  const { isReady, error } = useFinance();
  const now = new Date();

  if (error) {
    return (
      <PageTemplate title="错误" showBack={false}>
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>数据库初始化失败: {error.message}</Text>
        </View>
      </PageTemplate>
    );
  }

  if (!isReady) {
    return (
      <PageTemplate title="加载中..." showBack={false}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={styles.loadingText}>正在加载数据...</Text>
        </View>
      </PageTemplate>
    );
  }

  return (
    <PageTemplate title="财务概览" showBack={false} rightAccessory={
      <TouchableOpacity accessibilityLabel="待处理事项" onPress={() => router.push('/inbox' as any)} hitSlop={10}>
        <Ionicons name="file-tray-outline" size={25} color={theme.colors.primary} />
      </TouchableOpacity>
    }>
      <MonthPrepPrompt year={now.getFullYear()} month={now.getMonth() + 1} />
      <FinanceOverview isReady={isReady} />
      <RecentTransactions isReady={isReady} />
    </PageTemplate>
  );
}

const styles = StyleSheet.create({
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing.lg,
  },
  errorText: {
    color: theme.colors.danger,
    textAlign: 'center',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: theme.spacing.md,
    color: theme.colors.textSecondary,
  },
});
