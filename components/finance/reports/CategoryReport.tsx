import React, { useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, Pressable } from 'react-native';
import { Text } from '@/components/base/Text';
import { useTransactionService } from '@/services/business/TransactionService';
import { useCategoryService } from '@/services/business/CategoryService';
import { cashTotals } from '@/services/business/insights';
import { expenseAmount, type Transaction } from '@/services/database/schemas/Transaction';
import { openTransactions } from './ReportUI';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';

interface CategorySummary {
  categoryId: number | null;
  categoryName: string;
  income: number;
  expense: number;
  count: number;
}

interface CategoryReportProps {
  month: Date;
}

export function CategoryReport({ month }: CategoryReportProps) {
  const { databaseService, isReady } = useDatabaseSetup();
  const [categorySummaries, setCategorySummaries] = useState<CategorySummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const transactionService = useTransactionService(databaseService);
  const categoryService = useCategoryService(databaseService);
  const year = month.getFullYear();
  const number = month.getMonth() + 1;

  useEffect(() => {
    if (!isReady) return;
    let active = true;

    const loadCategoryData = async () => {
      try {
        setIsLoading(true);
        
        const [rows, categories] = await Promise.all([
          transactionService.getTransactionsByMonth(year, number), categoryService.getCategories(),
        ]);
        if (!active) return;
        const groups = new Map<number | null, Transaction[]>();
        for (const row of rows) {
          if (row.type === 'transfer' && !expenseAmount(row)) continue;
          const items = groups.get(row.categoryId) ?? [];
          items.push(row);
          groups.set(row.categoryId, items);
        }
        setCategorySummaries(Array.from(groups, ([categoryId, items]) => ({
          categoryId, categoryName: categories.find(c => c.id === categoryId)?.name ?? '未分类',
          ...cashTotals(items), count: items.length,
        })).sort((a, b) => b.expense - a.expense || b.income - a.income));
      } catch (error) {
        console.error('加载分类报告失败:', error);
      } finally {
        if (active) setIsLoading(false);
      }
    };

    loadCategoryData();
    return () => { active = false; };
  }, [transactionService, categoryService, year, number, isReady]);

  if (isLoading) {
    return (
      <View style={styles.container}>
        <Text>加载中...</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container}>
      <View style={styles.section}>
        <Text variant="title" style={styles.sectionTitle}>分类统计</Text>
        {categorySummaries.map((summary) => (
          <Pressable key={summary.categoryId ?? 'none'} style={styles.categoryCard}
            disabled={summary.categoryId == null}
            onPress={() => summary.categoryId != null && openTransactions({ year, month: number }, { categoryId: summary.categoryId })}>
            <View style={styles.categoryHeader}>
              <Text style={styles.categoryName}>{summary.categoryName}</Text>
              <Text style={styles.transactionCount}>{summary.count}笔交易</Text>
            </View>
            <View style={styles.amountContainer}>
              {summary.income > 0 && <Text style={[styles.amount, styles.income]}>收入 ¥{summary.income.toFixed(2)}</Text>}
              {summary.expense > 0 && <Text style={[styles.amount, styles.expense]}>支出 ¥{summary.expense.toFixed(2)}</Text>}
            </View>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 16,
    color: '#333',
  },
  categoryCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  categoryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  categoryName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  transactionCount: {
    fontSize: 14,
    color: '#666',
  },
  amountContainer: {
    alignItems: 'flex-end',
  },
  amount: {
    fontSize: 18,
    fontWeight: '600',
  },
  income: {
    color: '#34C759',
  },
  expense: {
    color: '#FF3B30',
  },
});
