import React, { useState, useEffect } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { useBudgetService } from '@/services/business/BudgetService';
import { BudgetEdit } from '@/components/finance/budgets/BudgetEdit';
import { PageTemplate } from '@/components/base/PageTemplate';
import { ErrorView } from '@/components/base/ErrorView';
import type { Budget } from '@/services/database/schemas/Budget';

export default function BudgetEditScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { databaseService, isReady, error, retry } = useDatabaseSetup();
  const budgetService = useBudgetService(databaseService);

  const [budget, setBudget] = useState<Budget | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!isReady) return;
    let active = true;
    const loadBudget = async () => {
      try {
        setIsLoading(true);
        const budgetId = Number(id);
        if (!Number.isSafeInteger(budgetId) || budgetId < 1) {
          throw new Error('无效的预算ID');
        }

        const loadedBudget = await budgetService.getBudgetById(budgetId);
        if (!loadedBudget) {
          throw new Error('未找到预算');
        }

        if (active) setBudget(loadedBudget);
      } catch (error) {
        if (!active) return;
        setBudget(null);
        console.error('加载预算失败:', error);
        alert('加载预算失败，请重试');
        router.back();
      } finally {
        if (active) setIsLoading(false);
      }
    };

    loadBudget();
    return () => { active = false; };
  }, [isReady, budgetService, id, router]);

  const handleSave = () => {
    router.back();
  };

  if (error) return <ErrorView error={error} onRetry={retry} message="加载预算失败" />;
  if (!isReady || isLoading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (!budget) {
    return null;
  }

  return (
    <PageTemplate title="编辑预算">
      <BudgetEdit key={budget.id} budget={budget} onSave={handleSave} />
    </PageTemplate>
  );
}
