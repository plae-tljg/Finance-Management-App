import React, { useState, useCallback } from 'react';
import { View, StyleSheet } from 'react-native';
import { LineChart } from 'react-native-chart-kit';
import { useLocalSearchParams } from 'expo-router';
import { Card } from '@/components/base/Card';
import { Text } from '@/components/base/Text';
import { PageTemplate } from '@/components/base/PageTemplate';
import { ReportStatus } from '@/components/finance/reports/ReportUI';
import { useReportData } from '@/components/finance/reports/useReportData';
import { cashTotals, reportPeriod, shiftMonth } from '@/services/business/insights';
import { useTransactionService } from '@/services/business/TransactionService';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { parseTransactionDate } from '@/utils/transactionDate';
import theme from '@/theme';

export default function CashFlowPage() {
  const { year, month } = reportPeriod(useLocalSearchParams());
  const setup = useDatabaseSetup();
  const transactionService = useTransactionService(setup.databaseService);
  const [chartWidth, setChartWidth] = useState(0);
  const load = useCallback(async () => {
    const today = new Date();
    const periods = Array.from({ length: 6 }, (_, i) => shiftMonth({ year, month }, i - 5));
    const totals = await Promise.all(periods.map(async p => {
      const rows = await transactionService.getTransactionsByMonth(p.year, p.month);
      return cashTotals(rows.filter(t => parseTransactionDate(t.date) <= today));
    }));
    return {
      labels: periods.map(p => `${p.month}月`),
      income: totals.map(t => t.income),
      expense: totals.map(t => t.expense),
      current: totals[totals.length - 1],
    };
  }, [transactionService, year, month]);
  const { data: monthlyData, failed, reload } = useReportData(setup, load);
  if (!monthlyData || failed) return (
    <PageTemplate title="现金流">
      <ReportStatus failed={failed} reload={reload} />
    </PageTemplate>
  );
  const currentMonthSummary = monthlyData.current;
  const first = shiftMonth({ year, month }, -5);

  const chartData = {
    labels: monthlyData.labels,
    datasets: [
      {
        data: monthlyData.income,
        color: () => theme.colors.income,
        strokeWidth: 2,
      },
      {
        data: monthlyData.expense,
        color: () => theme.colors.expense,
        strokeWidth: 2,
      },
    ],
    legend: ['收入', '支出'],
  };

  return (
    <PageTemplate title="现金流">
      <Card style={styles.summaryCard}>
        <Text style={styles.sectionTitle}>{year}年{month}月概况</Text>
        <Text style={styles.summaryLabel}>仅统计截至当前时间的流水，转账仅计手续费。</Text>
        <View style={styles.summaryRow}>
          <View style={styles.summaryItem}>
            <Text style={styles.summaryLabel}>收入</Text>
            <Text style={[styles.summaryValue, { color: theme.colors.income }]}>
              ¥{currentMonthSummary.income.toFixed(2)}
            </Text>
          </View>
          <View style={styles.summaryItem}>
            <Text style={styles.summaryLabel}>支出</Text>
            <Text style={[styles.summaryValue, { color: theme.colors.expense }]}>
              ¥{currentMonthSummary.expense.toFixed(2)}
            </Text>
          </View>
          <View style={styles.summaryItem}>
            <Text style={styles.summaryLabel}>结余</Text>
            <Text style={[styles.summaryValue, {
              color: currentMonthSummary.balance >= 0 ? theme.colors.income : theme.colors.expense
            }]}>
              ¥{currentMonthSummary.balance.toFixed(2)}
            </Text>
          </View>
        </View>
      </Card>

      <Card style={styles.chartCard}>
        <Text style={styles.sectionTitle}>收支趋势 · {first.year}.{first.month} 至 {year}.{month}</Text>
        <View onLayout={event => setChartWidth(event.nativeEvent.layout.width)}>
        {chartWidth > 0 && <LineChart
          data={chartData}
          width={chartWidth}
          height={220}
          chartConfig={{
            backgroundColor: theme.colors.surface,
            backgroundGradientFrom: theme.colors.surface,
            backgroundGradientTo: theme.colors.surface,
            decimalPlaces: 0,
            color: () => theme.colors.primary,
            labelColor: () => theme.colors.textSecondary,
            style: {
              borderRadius: theme.borderRadius.md,
            },
            propsForDots: {
              r: '4',
              strokeWidth: '2',
            },
          }}
          style={styles.chart}
        />}
        </View>
      </Card>

      <Card style={styles.statsCard}>
        <Text style={styles.sectionTitle}>统计</Text>
        <View style={styles.statRow}>
          <Text style={styles.statLabel}>平均月收入</Text>
          <Text style={styles.statValue}>
            ¥{monthlyData.income.length > 0
              ? (monthlyData.income.reduce((a, b) => a + b, 0) / monthlyData.income.length).toFixed(2)
              : '0.00'
            }
          </Text>
        </View>
        <View style={styles.statRow}>
          <Text style={styles.statLabel}>平均月支出</Text>
          <Text style={styles.statValue}>
            ¥{monthlyData.expense.length > 0
              ? (monthlyData.expense.reduce((a, b) => a + b, 0) / monthlyData.expense.length).toFixed(2)
              : '0.00'
            }
          </Text>
        </View>
        <View style={styles.statRow}>
          <Text style={styles.statLabel}>最高收入</Text>
          <Text style={[styles.statValue, { color: theme.colors.income }]}>
            ¥{Math.max(...monthlyData.income).toFixed(2)}
          </Text>
        </View>
        <View style={styles.statRow}>
          <Text style={styles.statLabel}>最高支出</Text>
          <Text style={[styles.statValue, { color: theme.colors.expense }]}>
            ¥{Math.max(...monthlyData.expense).toFixed(2)}
          </Text>
        </View>
      </Card>
    </PageTemplate>
  );
}

const styles = StyleSheet.create({
  summaryCard: {
    marginTop: theme.spacing.sm,
    marginBottom: theme.spacing.md,
  },
  sectionTitle: {
    fontSize: theme.fontSize.md,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.text,
    marginBottom: theme.spacing.md,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  summaryItem: {
    alignItems: 'center',
    flex: 1,
  },
  summaryLabel: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.textSecondary,
    marginBottom: theme.spacing.xs,
  },
  summaryValue: {
    fontSize: theme.fontSize.lg,
    fontWeight: theme.fontWeight.bold,
  },
  chartCard: {
    marginBottom: theme.spacing.md,
  },
  chart: {
    marginVertical: theme.spacing.sm,
    borderRadius: theme.borderRadius.md,
  },
  statsCard: {
    marginTop: theme.spacing.md,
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
});
