import React, { useState, useEffect, useCallback } from 'react';
import { View, StyleSheet, TextInput, TouchableOpacity, Alert, Platform } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Text } from '@/components/base/Text';
import { PageTemplate } from '@/components/base/PageTemplate';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { useBudgetDefaultService } from '@/services/business/BudgetDefaultService';
import { useCategoryService } from '@/services/business/CategoryService';
import { ErrorView } from '@/components/base/ErrorView';
import { LoadingView } from '@/components/base/LoadingView';
import { reportPeriod, shiftMonth } from '@/services/business/insights';
import type { BudgetDefaultWithCategory } from '@/services/database/schemas/BudgetDefault';
import type { Category } from '@/services/database/schemas/Category';
import theme from '@/theme';

export default function BudgetDefaultsPage() {
  const { isReady, databaseService, error, retry } = useDatabaseSetup();
  const params = useLocalSearchParams();
  const [defaults, setDefaults] = useState<BudgetDefaultWithCategory[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [period, setPeriod] = useState(() => reportPeriod(params));
  const { year: currentYear, month: currentMonth } = period;

  const budgetDefaultService = useBudgetDefaultService(databaseService);
  const categoryService = useCategoryService(databaseService);

  const loadData = useCallback(async () => {
    if (!isReady) return;

    try {
      setIsLoading(true);
      setLoadError(null);
      const [defaultsData, categoriesData] = await Promise.all([
        budgetDefaultService.getAllDefaults(),
        categoryService.getCategories()
      ]);

      setDefaults(defaultsData);
      setCategories(categoriesData);

      const amountsMap: Record<number, string> = {};
      defaultsData.forEach(d => {
        amountsMap[d.categoryId] = d.amount.toString();
      });
      setAmounts(amountsMap);
    } catch (error) {
      setLoadError(error instanceof Error ? error : new Error('加载数据失败'));
    } finally {
      setIsLoading(false);
    }
  }, [isReady, budgetDefaultService, categoryService]);

  useEffect(() => { void loadData(); }, [loadData]);

  const byCategory = new Map(defaults.map(d => [d.categoryId, d]));
  const changes = categories.map(category => ({
    id: byCategory.get(category.id)?.id,
    categoryId: category.id,
    amount: Number(amounts[category.id] || '0'),
  })).filter(row => row.amount !== (byCategory.get(row.categoryId)?.amount ?? 0));

  const handleSaveDefaults = async () => {
    if (busy) return;
    if (!changes.length) return alert('默认值没有变化。');
    if (changes.some(row => !Number.isFinite(row.amount))) return alert('请输入有效金额。');

    setBusy(true);
    try {
      await budgetDefaultService.saveMonthlyDefaults(changes);
      alert('默认值已保存。');
    } catch (error) {
      console.error('保存失败:', error);
      alert('保存失败，请核对已保存的默认值后重试。');
    } finally {
      await loadData();
      setBusy(false);
    }
  };

  const handleCreateMonthlyBudgets = () => {
    if (busy) return;
    if (changes.length) return alert('请先保存修改后的默认值。');
    if (!defaults.length) return alert('请先设置并保存默认值。');
    const monthStr = `${currentYear}年${currentMonth}月`;
    const message = `将为 ${monthStr} 创建预算，确定继续吗？`;
    const create = async () => {
      setBusy(true);
      try {
        const results = await budgetDefaultService.createMonthlyBudgetsFromDefaults(currentYear, currentMonth);
        alert(results.length ? `已为 ${monthStr} 创建 ${results.length} 个预算。` : `${monthStr} 没有需要补充的预算。`);
      } catch (error) {
        console.error('创建预算失败:', error);
        alert('创建预算失败，请重试。');
      } finally {
        setBusy(false);
      }
    };
    if (Platform.OS === 'web') {
      if (window.confirm(message)) void create();
      return;
    }
    Alert.alert('确认', message, [
      { text: '取消', style: 'cancel' },
      { text: '确定', onPress: create },
    ]);
  };

  if (error || loadError) {
    return <ErrorView error={(error ?? loadError)!} onRetry={error ? retry : loadData} message="加载默认值失败" />;
  }
  if (!isReady || isLoading) return <LoadingView message="加载默认值..." />;

  return (
    <PageTemplate
      title="预算默认值设置"
    >
      <View style={styles.content}>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>设置每月预算默认值</Text>
          <Text style={styles.sectionDescription}>
            清空金额或填 0 后保存，即可移除该分类的默认值。已创建的预算不会改变。
          </Text>
        </View>

        {(['expense', 'income'] as const).map(type => {
          const rows = categories.filter(category => category.type === type);
          if (!rows.length) return null;
          return (
            <View key={type} style={styles.categorySection}>
              <View style={[styles.categoryHeader, type === 'income' && styles.incomeHeader]}>
                <Text style={styles.categoryHeaderText}>{type === 'income' ? '预期收入' : '支出预算'}</Text>
              </View>
              <View style={styles.categoriesContainer}>
                {rows.map(({ id, icon, name }) => (
                  <View key={id} style={styles.row}>
                    <Text style={styles.category}>{icon} {name}</Text>
                    <Text>¥</Text>
                    <TextInput
                      style={styles.amount}
                      accessibilityLabel={`${name}默认金额`}
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                      editable={!busy}
                      value={amounts[id] ?? ''}
                      onChangeText={value => {
                        if (/^\d*(\.\d{0,2})?$/.test(value)) setAmounts(prev => ({ ...prev, [id]: value }));
                      }}
                    />
                  </View>
                ))}
              </View>
            </View>
          );
        })}

        <TouchableOpacity style={styles.saveButton} disabled={busy} onPress={handleSaveDefaults}>
          <Text style={styles.saveButtonText}>保存默认值</Text>
        </TouchableOpacity>

        <View style={styles.divider} />

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>批量创建月预算</Text>
          <Text style={styles.sectionDescription}>
            根据保存的默认值，为指定月份创建预算（如已存在则跳过）
          </Text>
        </View>

        <View style={styles.monthSelector}>
          <TouchableOpacity style={styles.monthButton} disabled={busy} onPress={() => setPeriod(shiftMonth(period, -1))}>
            <Text style={styles.monthButtonText}>◀</Text>
          </TouchableOpacity>
          <View style={styles.monthDisplay}>
            <Text style={styles.monthText}>
              {currentYear}年{currentMonth}月
            </Text>
          </View>
          <TouchableOpacity style={styles.monthButton} disabled={busy} onPress={() => setPeriod(shiftMonth(period, 1))}>
            <Text style={styles.monthButtonText}>▶</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity style={styles.createButton} disabled={busy} onPress={handleCreateMonthlyBudgets}>
          <Text style={styles.createButtonText}>为所选月份创建预算</Text>
        </TouchableOpacity>
      </View>
    </PageTemplate>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: theme.spacing.lg,
  },
  section: {
    marginBottom: theme.spacing.lg,
  },
  sectionTitle: {
    fontSize: theme.fontSize.lg,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.text,
    marginBottom: theme.spacing.xs,
  },
  sectionDescription: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.textSecondary,
  },
  categoriesContainer: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.lg,
  },
  categorySection: {
    marginBottom: theme.spacing.md,
  },
  categoryHeader: {
    backgroundColor: theme.colors.expense,
    paddingVertical: theme.spacing.xs,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.borderRadius.sm,
    marginBottom: theme.spacing.xs,
  },
  categoryHeaderText: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.white,
  },
  incomeHeader: {
    backgroundColor: theme.colors.income,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, paddingVertical: theme.spacing.xs,
  },
  category: { flex: 1 },
  amount: {
    width: 108, textAlign: 'right', color: theme.colors.text, fontSize: theme.fontSize.md,
    borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.borderRadius.sm, padding: theme.spacing.sm,
  },
  saveButton: {
    backgroundColor: theme.colors.primary,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    alignItems: 'center',
  },
  saveButtonText: {
    color: theme.colors.white,
    fontSize: theme.fontSize.md,
    fontWeight: theme.fontWeight.semibold,
  },
  divider: {
    height: 1,
    backgroundColor: theme.colors.border,
    marginVertical: theme.spacing.lg,
  },
  monthSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.lg,
  },
  monthButton: {
    padding: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.sm,
  },
  monthButtonText: {
    fontSize: theme.fontSize.lg,
    color: theme.colors.primary,
  },
  monthDisplay: {
    paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.sm,
  },
  monthText: {
    fontSize: theme.fontSize.lg,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.text,
  },
  createButton: {
    backgroundColor: theme.colors.secondary,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    alignItems: 'center',
  },
  createButtonText: {
    color: theme.colors.white,
    fontSize: theme.fontSize.md,
    fontWeight: theme.fontWeight.semibold,
  },
});
