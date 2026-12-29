import React from 'react';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { useBudgetService } from '@/services/business/BudgetService';
import { useMonthPreparationService } from '@/services/business/MonthPreparationService';
import { LoadingView } from '@/components/base/LoadingView';
import { ErrorView } from '@/components/base/ErrorView';
import { EmptyState } from '@/components/base/EmptyState';
import { BudgetList } from '@/components/finance/budgets/BudgetList';
import { MonthPrepPrompt } from '@/components/finance/common/MonthPrepPrompt';
import type { BudgetWithCategory } from '@/services/database/repositories/BudgetRepository';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { TouchableOpacity } from 'react-native';
import { PageTemplate } from '@/components/base/PageTemplate';
import { Text } from '@/components/base/Text';
import { MonthYearPicker } from '@/components/common/ui/MonthYearPicker';
import { reportPeriod } from '@/services/business/insights';
import theme from '@/theme';

export default function BudgetsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { isReady, error, databaseService, retry } = useDatabaseSetup();
  const [budgets, setBudgets] = React.useState<BudgetWithCategory[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);

  const { year: currentYear, month: currentMonth } = reportPeriod(params);
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [loadError, setLoadError] = React.useState<Error | null>(null);
  const [preparing, setPreparing] = React.useState(false);
  const request = React.useRef(0);
  const budgetService = useBudgetService(databaseService);
  const monthPreparationService = useMonthPreparationService(databaseService);

  const loadBudgets = React.useCallback(async (refreshing = false) => {
    if (!isReady) return;
    const current = ++request.current;
    try {
      setLoadError(null);
      setIsLoading(!refreshing);
      setIsRefreshing(refreshing);
      const data = await budgetService.getBudgetsByMonthWithCategory(
        currentYear,
        currentMonth,
      );
      if (current === request.current) setBudgets(data);
    } catch (err) {
      if (current === request.current) setLoadError(err instanceof Error ? err : new Error('加载预算失败'));
    } finally {
      if (current === request.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [isReady, budgetService, currentYear, currentMonth]);

  useFocusEffect(React.useCallback(() => {
    void loadBudgets();
    return () => { request.current++; };
  }, [loadBudgets]));

  const handleDelete = React.useCallback(async (id: number) => {
    try {
      const success = await budgetService.deleteBudget(id);
      if (success) {
        setBudgets(prev => prev.filter(budget => budget.id !== id));
      } else {
        alert('预算已关联交易或不存在。请先解除关联，或刷新后重试。');
      }
    } catch (err) {
      console.error('删除预算失败:', err);
      alert('删除预算失败，请刷新后重试。');
    }
  }, [budgetService]);

  const handleCarryOverBudgets = React.useCallback(async () => {
    if (preparing) return;
    setPreparing(true);
    const current = request.current;
    try {
      const created = await monthPreparationService.carryOverBudgets(
        currentYear,
        currentMonth,
      );
      if (current !== request.current) return;
      await loadBudgets();
      alert(
        created > 0
          ? `已创建 ${created} 个预算，可以按需调整金额。`
          : '这个月的预算已经存在，或上月没有可沿用的预算。',
      );
    } catch (err) {
      console.error('沿用上月预算失败:', err);
      alert('沿用上月预算失败，请重试');
    } finally {
      setPreparing(false);
    }
  }, [monthPreparationService, currentYear, currentMonth, loadBudgets, preparing]);

  if (error || loadError) {
    return <ErrorView 
      error={(error ?? loadError)!}
      onRetry={error ? retry : () => loadBudgets()}
      message="加载预算失败" 
    />;
  }

  if (!isReady) {
    return <LoadingView message="加载中..." />;
  }

  return (
    <PageTemplate
      title="预算管理"
      rightAccessory={
        <TouchableOpacity accessibilityRole="button" onPress={() => setPickerOpen(true)}>
          <Text style={{ color: theme.colors.primary }}>{currentYear}年{currentMonth}月 ▾</Text>
        </TouchableOpacity>
      }
      scrollable={false}
    >
      {pickerOpen && <MonthYearPicker visible currentYear={currentYear} currentMonth={currentMonth}
        onClose={() => setPickerOpen(false)}
        onSelect={(year, month) => {
          router.setParams({ year: String(year), month: String(month) });
          setPickerOpen(false);
        }}
      />}
      <MonthPrepPrompt year={currentYear} month={currentMonth} onPrepared={loadBudgets} />

      <BudgetList
        budgets={budgets}
        isLoading={isLoading}
        isRefreshing={isRefreshing}
        onRefresh={() => loadBudgets(true)}
        onDelete={handleDelete}
        onEdit={(id) => router.push(`/budget/edit/${id}`)}
        emptyComponent={
          <EmptyState
            icon="📊"
            title={`${currentYear}年${currentMonth}月还没有预算`}
            description="沿用上个月的预算，或者从默认设置重新生成一份。"
            actionLabel={preparing ? '正在创建…' : '沿用上月预算'}
            onAction={handleCarryOverBudgets}
            secondaryActionLabel="设置预算默认值"
            onSecondaryAction={() => router.push({
              pathname: '/budget/defaults', params: { year: currentYear, month: currentMonth },
            })}
          />
        }
      />
    </PageTemplate>
  );
}
