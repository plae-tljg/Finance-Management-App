import React, { useState, useCallback } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Card } from '@/components/base/Card';
import { Text } from '@/components/base/Text';
import { PageTemplate } from '@/components/base/PageTemplate';
import { ReportStatus } from '@/components/finance/reports/ReportUI';
import { useReportData } from '@/components/finance/reports/useReportData';
import { reportPeriod, yearBreakdown } from '@/services/business/insights';
import { useTransactionService } from '@/services/business/TransactionService';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import theme from '@/theme';

export default function YearlySummaryPage() {
  const { year } = reportPeriod(useLocalSearchParams());
  const setup = useDatabaseSetup();
  const transactionService = useTransactionService(setup.databaseService);
  const [selectedYear, setSelectedYear] = useState(year);
  const load = useCallback(async () => {
    // Pad both boundaries for UTC timestamps, then group by the local year.
    const rows = await transactionService.getTransactionsByDateRange(`${year - 3}-12-31`, `${year + 1}-01-02`);
    return [year - 2, year - 1, year].map(y => yearBreakdown(rows, y));
  }, [transactionService, year]);
  const { data: yearlyStats, failed, reload } = useReportData(setup, load);

  const selectedYearStat = yearlyStats?.find(y => y.year === selectedYear) ?? yearlyStats?.[2];
  if (!yearlyStats || !selectedYearStat || failed) return (
    <PageTemplate title="年度总结">
      <ReportStatus failed={failed} reload={reload} />
    </PageTemplate>
  );
  const monthlyBreakdown = selectedYearStat.months.filter(m => m.income > 0 || m.expense > 0);
  const now = new Date();
  const months = selectedYearStat.year === now.getFullYear()
    ? Math.max(now.getMonth() + 1, ...monthlyBreakdown.map(m => m.month)) : 12;

  return (
    <PageTemplate title="年度总结">
      <View style={styles.yearSelector}>
        {yearlyStats.map((stat) => (
          <TouchableOpacity
            key={stat.year}
            style={[
              styles.yearButton,
              selectedYearStat.year === stat.year && styles.yearButtonActive,
            ]}
            onPress={() => setSelectedYear(stat.year)}
          >
            <Text style={[
              styles.yearButtonText,
              selectedYearStat.year === stat.year && styles.yearButtonTextActive,
            ]}>
              {stat.year}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <Card style={styles.summaryCard}>
        <Text style={styles.sectionTitle}>{selectedYearStat.year}年总结</Text>

        <View style={styles.yearTotalRow}>
          <View style={styles.yearTotalItem}>
            <Text style={styles.yearTotalLabel}>总收入</Text>
            <Text style={[styles.yearTotalValue, { color: theme.colors.income }]}>
              ¥{selectedYearStat.totalIncome.toFixed(2)}
            </Text>
          </View>
          <View style={styles.yearTotalItem}>
            <Text style={styles.yearTotalLabel}>总支出</Text>
            <Text style={[styles.yearTotalValue, { color: theme.colors.expense }]}>
              ¥{selectedYearStat.totalExpense.toFixed(2)}
            </Text>
          </View>
        </View>

        <View style={[styles.yearTotalRow, styles.balanceRow]}>
          <Text style={styles.yearTotalLabel}>年度结余</Text>
          <Text style={[
            styles.balanceValue,
            { color: selectedYearStat.balance >= 0 ? theme.colors.income : theme.colors.expense }
          ]}>
            ¥{selectedYearStat.balance.toFixed(2)}
          </Text>
        </View>

        <View style={styles.statRow}>
          <Text style={styles.statLabel}>交易笔数</Text>
          <Text style={styles.statValue}>{selectedYearStat.transactionCount} 笔</Text>
        </View>
        <View style={styles.statRow}>
          <Text style={styles.statLabel}>月均支出（{months}个月）</Text>
          <Text style={styles.statValue}>
            ¥{(selectedYearStat.totalExpense / months).toFixed(2)}
          </Text>
        </View>
        <View style={styles.statRow}>
          <Text style={styles.statLabel}>月均收入（{months}个月）</Text>
          <Text style={styles.statValue}>
            ¥{(selectedYearStat.totalIncome / months).toFixed(2)}
          </Text>
        </View>
      </Card>

      {monthlyBreakdown.length > 0 && (
        <Card style={styles.monthlyCard}>
          <Text style={styles.sectionTitle}>月度明细</Text>
          {monthlyBreakdown.map(item => (
            <TouchableOpacity key={item.month} style={styles.monthlyRow}
              onPress={() => router.push(`/reports?year=${selectedYearStat.year}&month=${item.month}`)}>
              <Text style={styles.monthlyMonth}>{item.month}月</Text>
              <View style={styles.monthlyValues}>
                <Text style={[styles.monthlyValue, { color: theme.colors.income }]}>
                  +¥{item.income.toFixed(2)}
                </Text>
                <Text style={[styles.monthlyValue, { color: theme.colors.expense }]}>
                  -¥{item.expense.toFixed(2)}
                </Text>
                <Text style={[
                  styles.monthlyBalance,
                  { color: (item.income - item.expense) >= 0 ? theme.colors.income : theme.colors.expense }
                ]}>
                  ¥{item.balance.toFixed(2)}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </Card>
      )}
    </PageTemplate>
  );
}

const styles = StyleSheet.create({
  yearSelector: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingTop: theme.spacing.sm,
    paddingBottom: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  yearButton: {
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  yearButtonActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  yearButtonText: {
    fontSize: theme.fontSize.md,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.text,
  },
  yearButtonTextActive: {
    color: theme.colors.white,
  },
  summaryCard: {
    marginBottom: theme.spacing.md,
  },
  sectionTitle: {
    fontSize: theme.fontSize.md,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.text,
    marginBottom: theme.spacing.md,
  },
  yearTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: theme.spacing.md,
  },
  yearTotalItem: {
    flex: 1,
    alignItems: 'center',
  },
  yearTotalLabel: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.textSecondary,
    marginBottom: theme.spacing.xs,
  },
  yearTotalValue: {
    fontSize: theme.fontSize.xl,
    fontWeight: theme.fontWeight.bold,
  },
  balanceRow: {
    paddingTop: theme.spacing.md,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    marginTop: theme.spacing.sm,
  },
  balanceValue: {
    fontSize: theme.fontSize.xxl,
    fontWeight: theme.fontWeight.bold,
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderLight,
  },
  statLabel: {
    fontSize: theme.fontSize.md,
    color: theme.colors.textSecondary,
  },
  statValue: {
    fontSize: theme.fontSize.md,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.text,
  },
  monthlyCard: {
    marginBottom: theme.spacing.xxl,
  },
  monthlyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: theme.spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderLight,
  },
  monthlyMonth: {
    fontSize: theme.fontSize.md,
    color: theme.colors.text,
    width: 40,
  },
  monthlyValues: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    flexShrink: 1,
    justifyContent: 'flex-end',
    gap: theme.spacing.sm,
  },
  monthlyValue: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  monthlyBalance: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.semibold,
    minWidth: 60,
    textAlign: 'right',
  },
});
