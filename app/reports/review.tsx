import React, { useState } from 'react';
import { View } from 'react-native';
import { router, type Href } from 'expo-router';
import { Text } from '@/components/base/Text';
import { PageTemplate } from '@/components/base/PageTemplate';
import { useMonthlyReport } from '@/components/finance/reports/useMonthlyReport';
import { CashSummary, ReconciliationCard } from '@/components/finance/reports/SpendingCards';
import { money, openTransactions, query, ReportAction, ReportStatus, ui } from '@/components/finance/reports/ReportUI';
import { Reflection } from '@/components/finance/review/Reflection';
import { NextMonthPlan } from '@/components/finance/review/NextMonthPlan';

const steps = ['核对账单', '记录感受', '规划下月'];

export default function ReviewScreen() {
  const { year, month, data, failed, reload, budgets } = useMonthlyReport(true);
  const [step, setStep] = useState(0);
  const period = { year, month };
  const prompt = `请引导我复盘${year}年${month}月的消费，找出预算外支出和可能重复的扣款，帮我定一个可执行的下月目标。`;
  return (
    <PageTemplate key={`${year}-${month}-${step}`} title={`${year}年${month}月复盘`}>
      <View style={ui.page}>
        <View style={ui.card}>
          <View style={ui.row}>
            {steps.map((title, index) => (
              <Text key={title} style={index === step ? ui.link : ui.note}>{index + 1} {title}</Text>
            ))}
          </View>
          <View style={ui.track}>
            <View style={{ backgroundColor: '#16746C', width: `${(step + 1) / steps.length * 100}%` }} />
          </View>
        </View>
        {!data || failed ? <ReportStatus failed={failed} reload={reload} /> : step === 0 ? (
          <>
            <CashSummary {...data} />
            <View style={ui.card}>
              <Text style={ui.heading}>这笔支出在计划里吗？</Text>
              <Text style={ui.note}>有 {data.report.unplanned.count} 笔支出未关联预算，合计 {money(data.report.unplanned.amount)}。检查是否漏选了预算，或要为下个月留出一笔钱。</Text>
              <ReportAction title="检查未关联的支出" onPress={() => openTransactions(period, { unbudgeted: 1 })} />
              <ReportAction title="查看消费习惯与支付方式" onPress={() => router.push(`/reports?${query(period)}`)} />
              <ReportAction title="查看本月待处理事项" onPress={() => router.push(`/inbox?${query(period)}` as Href)} />
            </View>
            <ReconciliationCard {...data} />
            <ReportAction title="请助手引导复盘" onPress={() => router.push(`/assistant?prompt=${encodeURIComponent(prompt)}` as Href)} />
            <ReportAction primary title="下一步 · 写复盘笔记" onPress={() => setStep(1)} />
          </>
        ) : step === 1 ? (
          <Reflection period={period} onBack={() => setStep(0)} onNext={() => setStep(2)} />
        ) : (
          <NextMonthPlan data={data} budgets={budgets} reload={reload} back={() => setStep(1)} />
        )}
      </View>
    </PageTemplate>
  );
}
