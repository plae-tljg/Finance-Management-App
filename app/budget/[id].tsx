import React, { useCallback, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { useBudgetService } from '@/services/business/BudgetService';
import type { BudgetRevision, BudgetWithCategory } from '@/services/database/schemas/Budget';
import { LoadingView } from '@/components/base/LoadingView';
import { ErrorView } from '@/components/base/ErrorView';
import { PageTemplate } from '@/components/base/PageTemplate';
import { Card } from '@/components/base/Card';
import { Text } from '@/components/base/Text';
import { BudgetProgress } from '@/components/finance/budgets/BudgetProgress';
import { PERIOD_TEXTS } from '@/components/finance/budgets/BudgetItem';
import { formatCurrency } from '@/utils/format';
import { budgetRange } from '@/utils/budgetDates';
import theme from '@/theme';

function localTimestamp(timestamp: string) {
  const utc = timestamp.replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)$/, '$1T$2Z');
  const date = new Date(utc);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN') : timestamp;
}

export default function BudgetDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { isReady, error, databaseService, retry } = useDatabaseSetup();
  const service = useBudgetService(databaseService);
  const [budget, setBudget] = useState<BudgetWithCategory | null>(null);
  const [revisions, setRevisions] = useState<BudgetRevision[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const request = React.useRef(0);

  const load = useCallback(async () => {
    if (!isReady) return;
    const current = ++request.current;
    const budgetId = Number(id);
    setLoadError(null);
    if (!Number.isSafeInteger(budgetId) || budgetId <= 0) {
      setBudget(null);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const [data, history] = await Promise.all([
        service.getBudgetWithCategory(budgetId), service.getBudgetRevisions(budgetId),
      ]);
      if (request.current !== current) return;
      setBudget(data);
      setRevisions(history);
    } catch (err) {
      if (request.current === current) setLoadError(err instanceof Error ? err : new Error('加载预算详情失败'));
    } finally {
      if (request.current === current) setIsLoading(false);
    }
  }, [isReady, service, id]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { request.current++; };
  }, [load]));

  if (error || loadError) {
    return <ErrorView error={(error ?? loadError)!} message="加载预算详情失败"
      onRetry={error ? retry : load} />;
  }
  if (!isReady || isLoading) return <LoadingView message="加载中..." />;
  if (!budget) return <PageTemplate title="预算详情"><Text>未找到预算记录</Text></PageTemplate>;

  const { startDate, endDate } = budgetRange(budget);
  const income = budget.categoryType === 'income';
  const status = income ? (budget.spent >= budget.amount ? '已达标' : '未达标')
    : budget.isBudgetExceeded ? '已超支' : budget.spent === budget.amount ? '已用完' : '预算内';

  return (
    <PageTemplate title="预算详情" rightAccessory={
      <TouchableOpacity accessibilityRole="button" onPress={() => router.push(`/budget/edit/${budget.id}`)}>
        <Text style={styles.link}>编辑</Text>
      </TouchableOpacity>
    }>
      <Card style={styles.card}>
        <Text variant="subtitle">{budget.name}</Text>
        <Text variant="caption">{budget.categoryName} · {PERIOD_TEXTS[budget.period]}预算 · {status}</Text>
        <Text variant="caption">{startDate} 至 {endDate}</Text>
        {budget.description ? <Text>{budget.description}</Text> : null}
        <BudgetProgress budget={budget} />
        <Text variant="caption">仅统计此期间关联本预算的{income ? '收入' : '支出'}，不含转账。</Text>
      </Card>
      <Card style={styles.card}>
        <Text variant="subtitle">金额调整记录</Text>
        {revisions.length === 0 && <Text variant="caption">暂无调整记录</Text>}
        {revisions.map(revision => (
          <View key={revision.id} style={styles.revision}>
            <Text>
              {revision.oldAmount == null ? '创建预算  ' : `${formatCurrency(revision.oldAmount)} → `}
              {formatCurrency(revision.newAmount)}
            </Text>
            <Text variant="caption">{localTimestamp(revision.changedAt)}</Text>
          </View>
        ))}
      </Card>
    </PageTemplate>
  );
}

const styles = StyleSheet.create({
  card: { gap: theme.spacing.sm, marginVertical: theme.spacing.sm },
  link: { color: theme.colors.primary, padding: theme.spacing.xs },
  revision: {
    gap: theme.spacing.xs, borderTopColor: theme.colors.border,
    borderTopWidth: StyleSheet.hairlineWidth, paddingTop: theme.spacing.sm,
  },
});
