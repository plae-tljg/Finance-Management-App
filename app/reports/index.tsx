import React from 'react';
import { View } from 'react-native';
import { router, type Href } from 'expo-router';
import { PageTemplate } from '@/components/base/PageTemplate';
import { BudgetBreakdown, CashSummary, Habits, PaymentBreakdown, ReconciliationCard } from '@/components/finance/reports/SpendingCards';
import { query, ReportAction, ReportStatus, ui } from '@/components/finance/reports/ReportUI';
import { useMonthlyReport } from '@/components/finance/reports/useMonthlyReport';

export default function MonthlySummaryScreen() {
  const { year, month, data, failed, reload } = useMonthlyReport();
  const params = query({ year, month });
  const prompt = `请帮我复盘${year}年${month}月的支出，比较上月，找出可以调整的消费习惯，并建议下月预算。`;
  return (
    <PageTemplate title={`${year}年${month}月财务概览`}>
      <View style={ui.page}>
        {failed || !data ? <ReportStatus failed={failed} reload={reload} /> : (
          <>
            <CashSummary {...data} />
            <ReportAction primary title="开始月末复盘" onPress={() => router.push(`/reports/review?${params}` as Href)} />
            <PaymentBreakdown {...data} />
            <Habits report={data.report} />
            <BudgetBreakdown {...data} />
            <ReconciliationCard {...data} />
            <View style={ui.card}>
              <ReportAction title="向助手咨询本月消费" onPress={() => router.push(`/assistant?prompt=${encodeURIComponent(prompt)}` as Href)} />
              <ReportAction title="查看待处理事项" onPress={() => router.push(`/inbox?${params}` as Href)} />
              <ReportAction title="近六个月现金流" onPress={() => router.push(`/reports/cashflow?${params}`)} />
              <ReportAction title="年度总结" onPress={() => router.push(`/reports/yearly_summary?year=${year}`)} />
            </View>
          </>
        )}
      </View>
    </PageTemplate>
  );
}
