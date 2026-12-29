import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from '@/components/base/Text';
import { Card } from '@/components/base/Card';
import { LineChart } from 'react-native-chart-kit';
import { useFinance } from '@/contexts/FinanceContext';
import { withDataLoading } from '@/components/base/withDataLoading';
import theme from '@/theme';

const WeeklyChart = React.memo(function WeeklyChart({ chartData }: { chartData: ReturnType<typeof useFinance>['chartData'] }) {
  const [width, setWidth] = useState(0);
  const peak = Math.max(0, ...chartData.datasets[0].data);

  return (
      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>本周支出趋势</Text>
        <View onLayout={event => setWidth(event.nativeEvent.layout.width)}>
        {width > 0 && chartData.datasets[0]?.data.length > 0 && <LineChart
          data={chartData}
          fromZero
          width={width}
          // Chart Kit puts weekday baselines at 75% height + 40 dp.
          // Leave space below the glyphs inside the SVG viewport.
          height={176}
          xLabelsOffset={-5}
          withVerticalLines={false}
          chartConfig={{
            backgroundColor: theme.colors.surface,
            backgroundGradientFrom: theme.colors.surface,
            backgroundGradientTo: theme.colors.surface,
            decimalPlaces: peak > 0 && peak < 4 ? 2 : 0,
            color: () => theme.colors.primary,
            labelColor: () => theme.colors.textSecondary,
            propsForBackgroundLines: { stroke: '#DFE6F0', strokeDasharray: '4 4' },
            style: {
              borderRadius: theme.borderRadius.md,
            },
            propsForDots: {
              r: '3',
              strokeWidth: '2',
              stroke: theme.colors.primary,
            },
          }}
          style={styles.chart}
        />}
        </View>
      </Card>
  );
});

function FinanceOverviewBase() {
  const { chartData } = useFinance();
  return <WeeklyChart chartData={chartData} />;
}

const styles = StyleSheet.create({
  card: {
    padding: theme.spacing.lg,
    marginTop: theme.spacing.xs,
    marginBottom: theme.spacing.md,
    borderRadius: theme.borderRadius.lg,
  },
  sectionTitle: {
    fontSize: theme.fontSize.md,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.text,
    marginBottom: theme.spacing.xs,
  },
  chart: {
    borderRadius: theme.borderRadius.md,
  },
});

export const FinanceOverview = withDataLoading(FinanceOverviewBase, {
  loadingMessage: "加载财务概览...",
  errorMessage: "加载财务概览失败"
});
