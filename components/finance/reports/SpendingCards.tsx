import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/base/Text';
import { SMALL_PURCHASE, sumMoney, type Period, type SpendingInsights } from '@/services/business/insights';
import { compare, money, openTransactions, percent, query, ReportAction, ui } from './ReportUI';
import type { MonthlyData } from './useMonthlyReport';

type Props = { report: SpendingInsights; period: Period };

export function CashSummary({ report, period }: Props) {
  const { income, expense, balance, prior, hasPrevious, fees } = report;
  return (
    <View style={[ui.card, styles.hero]}>
      <View style={ui.row}>
        <Text style={styles.muted}>本月结余 · 全部账户</Text>
        <Pressable accessibilityRole="button" onPress={() => openTransactions(period)} hitSlop={10}>
          <Text style={styles.white}>查看流水 ›</Text>
        </Pressable>
      </View>
      <Text style={styles.large}>{money(balance)}</Text>
      <View style={styles.totals}>
        {[{ name: '收入', amount: income, past: prior.income }, { name: '支出', amount: expense, past: prior.expense }].map(item => (
          <View key={item.name} style={styles.total}>
            <Text style={styles.muted}>{item.name}</Text>
            <Text style={[ui.heading, styles.white]}>{money(item.amount)}</Text>
            {hasPrevious && <Text style={styles.muted}>{compare(item.amount, item.past)}</Text>}
          </View>
        ))}
      </View>
      <Text style={styles.muted}>
        {hasPrevious ? '按整月账单比较，月中数据仍会变化。' : '上月暂无流水。'}
        转账本金不计收支。{fees.count > 0 && `支出含手续费 ${money(fees.amount)}。`}
      </Text>
    </View>
  );
}

const methodColors: Record<string, string> = {
  微信支付: '#169569', 支付宝: '#3075DA', 现金: '#D78A28', 银行卡: '#7350B9', 其他: '#B45777',
};
const colorOf = (name: string | null) => name == null ? '#97A3B7' : methodColors[name] ?? '#B45777';

export function PaymentBreakdown({ report, period }: Props) {
  const { coverage, expenseCount, methods, missing } = report;
  return (
    <View style={ui.card}>
      <View style={ui.row}>
        <Text style={ui.heading}>支付方式</Text>
        {coverage != null && <Text style={[ui.amount, ui.good]}>已标注 {percent(coverage)}</Text>}
      </View>
      {coverage == null ? <Text style={ui.note}>本月还没有支出，记账时可选择支付方式。</Text> : (
        <>
          <Text style={ui.note}>共 {expenseCount} 笔支出，{missing} 笔未标注。色条表示各方式占总支出的比例。</Text>
          <View style={[ui.track, styles.strip]}>
            {methods.map(({ name, share }) => (
              <View key={name ?? 'missing'} style={{ flex: share, backgroundColor: colorOf(name) }} />
            ))}
          </View>
          {methods.map(item => {
            const name = item.name;
            return (
              <Pressable key={name ?? 'missing'} accessibilityRole="button"
                accessibilityLabel={`${name || '未标注'}，${item.count} 笔，${money(item.amount)}，占比 ${percent(item.share)}，笔均 ${money(item.average)}`}
                onPress={() => openTransactions(period, { paymentMethod: name ?? 'unknown' })} style={ui.section}>
                <View style={ui.row}>
                  <View style={styles.label}>
                    <View style={[styles.dot, { backgroundColor: colorOf(name) }]} />
                    <Text style={ui.link}>{name || '未标注'} ›</Text>
                  </View>
                  <Text style={ui.amount}>{money(item.amount)} · {percent(item.share)}</Text>
                </View>
                <Text style={ui.note}>{item.count} 笔 · 笔均 {money(item.average)}{report.hasPrevious ? ` · ${compare(item.amount, item.previous)}` : ''}</Text>
              </Pressable>
            );
          })}
          {missing > 0 && <Text style={ui.hint}>支付方式和扣款账户可以不同。补记支付方式后，再比较各渠道的消费频率。</Text>}
        </>
      )}
    </View>
  );
}

export function Habits({ report }: Pick<Props, 'report'>) {
  const { small, weekend, merchants, recurring } = report;
  return (
    <View style={ui.card}>
      <Text style={ui.heading}>消费习惯</Text>
      <Text style={ui.note}>仅统计消费，金额占比以全部支出为基准。</Text>
      {[{ name: `小额消费（≤ ¥${SMALL_PURCHASE}）`, item: small }, { name: '周末消费', item: weekend }].map(({ name, item }) => (
        <View key={name} style={ui.section}>
          <Text style={ui.amount}>{name}</Text>
          <Text style={ui.note}>{item.count} 笔 · {money(item.amount)} · 占支出 {percent(item.share)}</Text>
        </View>
      ))}
      {small.count > 0 && <Text style={ui.hint}>小额消费笔均 {money(small.average)}。如果其中有四分之一可以省下，下月就能多留约 {money(small.amount / 4)}。先挑一项不影响生活的开销试试。</Text>}
      <View style={ui.section}>
        <Text style={ui.amount}>常去商户 · 按交易名称统计</Text>
        {merchants.slice(0, 3).map(item => (
          <View key={item.name} style={ui.row}>
            <Text style={[ui.note, { flexShrink: 1 }]}>{item.name}</Text>
            <Text style={ui.note}>{item.count} 笔 · {money(item.amount)}</Text>
          </View>
        ))}
        {!merchants.length && <Text style={ui.note}>暂无有名称的消费记录。</Text>}
      </View>
      <View style={ui.section}>
        <Text style={ui.amount}>可能的固定扣款</Text>
        {recurring.length ? (
          <>
            <Text style={ui.note}>上月也有同名、同金额的消费，可核对是否仍需要续费。</Text>
            {recurring.slice(0, 3).map(item => (
              <Text style={ui.note} key={`${item.name}-${item.average}`}>{item.name} · {money(item.average)} × {item.count}</Text>
            ))}
          </>
        ) : <Text style={ui.note}>未发现连续两个月同名、同金额的消费。</Text>}
      </View>
    </View>
  );
}

function budgetLabel(budget: SpendingInsights['budget']) {
  if (!budget.count) return '未设预算';
  return `初始 ${budget.original == null ? '未记录' : money(budget.original)} · 现预算 ${money(budget.amount)}`;
}

export function BudgetBreakdown({ report, period }: Props) {
  const { budget, unplanned, breakdown } = report;
  return (
    <View style={ui.card}>
      <Text style={ui.heading}>分类支出与预算</Text>
      <Text style={ui.note}>{budgetLabel(budget)}</Text>
      <Text style={ui.note}>分类支出包含该类全部消费和手续费。未关联预算的支出也计入相应分类。</Text>
      <ReportAction title={`未关联预算 · ${unplanned.count} 笔 ${money(unplanned.amount)}`}
        onPress={() => openTransactions(period, { unbudgeted: 1 })} />
      {breakdown.map(({ name, id, amount, budget: plan, previous, count }) => {
        const over = amount > plan.amount;
        return (
          <Pressable key={id ?? 'none'} style={ui.section} accessibilityRole="button"
            onPress={() => openTransactions(period, { categoryId: id ?? 'unknown' })}>
            <View style={ui.row}>
              <Text style={ui.link}>{name} ›</Text>
              <Text style={ui.amount}>{money(amount)} · {count} 笔</Text>
            </View>
            {report.hasPrevious && <Text style={ui.note}>{compare(amount, previous)}</Text>}
            {plan.count > 0 && (
              <View style={ui.track}>
                <View style={{ backgroundColor: over ? '#C95841' : '#138376',
                  width: `${plan.amount > 0 ? Math.min(100, (amount / plan.amount) * 100) : over ? 100 : 0}%` }} />
              </View>
            )}
            <View style={ui.row}>
              <Text style={ui.note}>{budgetLabel(plan)}</Text>
              {plan.count > 0 && <Text style={[ui.note, over ? ui.warn : ui.good]}>
                {over ? '超支' : '剩余'} {money(Math.abs(plan.amount - amount))}
              </Text>}
            </View>
          </Pressable>
        );
      })}
      <ReportAction title="管理本月预算" onPress={() => router.push(`/budget?${query(period)}`)} />
    </View>
  );
}

export function ReconciliationCard({ period, reconciliations }: Pick<MonthlyData, 'period' | 'reconciliations'>) {
  const display = (value: number | null) => value == null ? '待确认' : money(value);
  const total = (field: 'opening' | 'closing' | 'expected' | 'difference') =>
    reconciliations.some(item => item[field] == null) ? '待确认' : money(sumMoney(reconciliations, item => item[field] ?? 0));
  return (
    <View style={ui.card}>
      <View style={ui.row}>
        <Text style={ui.heading}>账户对账</Text>
        <Ionicons name="calculator-outline" size={20} color="#16746C" />
      </View>
      <Text style={ui.note}>{reconciliations.length
        ? '仅核对已跟踪账户。预计期末 = 期初 + 该账户净变动（含转账）。差额 = 实际 − 预计。点账户查看流水。'
        : '还没有跟踪余额的账户。'}</Text>
      {reconciliations.length > 1 && (
        <View style={ui.section}>
          <Text style={ui.amount}>跟踪账户合计 · {reconciliations.length} 个</Text>
          <Text style={ui.note}>期初 {total('opening')} · 预计期末 {total('expected')}</Text>
          <Text style={ui.note}>实际期末 {total('closing')} · 净差额 {total('difference')}</Text>
        </View>
      )}
      {reconciliations.map(item => {
        const matches = item.difference != null && Math.abs(item.difference) < 0.005;
        return (
          <Pressable key={item.accountId} accessibilityRole="button" style={ui.section}
            onPress={() => openTransactions(period, { accountId: item.accountId })}>
            <View style={ui.row}>
              <Text style={ui.link}>{item.name} ›</Text>
              <Text style={[ui.amount, matches ? ui.good : ui.warn]}>
                {matches ? '已对平' : item.difference == null ? '待确认余额' : `差额 ${money(item.difference)}`}
              </Text>
            </View>
            <Text style={ui.note}>期初 {display(item.opening)} · 净变动 {money(item.change)}</Text>
            <Text style={ui.note}>预计期末 {display(item.expected)} · 实际 {display(item.closing)}</Text>
          </Pressable>
        );
      })}
      <ReportAction title="核对月初和月末余额" onPress={() => router.push(`/accounts/monthly-balances?${query(period)}`)} />
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: '#103B4B' },
  white: { color: 'white' },
  muted: { color: '#C4E4E8', fontSize: 14, lineHeight: 21 },
  large: { color: 'white', fontWeight: '700', fontSize: 32, fontVariant: ['tabular-nums'] },
  totals: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  total: { flexGrow: 1, flexBasis: 120, gap: 4 },
  strip: { height: 14, borderRadius: 8, gap: 2 },
  label: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
