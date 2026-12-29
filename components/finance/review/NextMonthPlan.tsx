import React, { useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Text } from '@/components/base/Text';
import { sumMoney } from '@/services/business/insights';
import { money, query, ReportAction, ui } from '../reports/ReportUI';
import type { MonthlyData } from '../reports/useMonthlyReport';
import { confirmPlan, preparePlan, type PlanService } from './plan';

interface Props {
  data: MonthlyData;
  budgets: PlanService;
  reload: () => void;
  back: () => void;
}

export function NextMonthPlan({ data: { next, suggestions, report }, budgets, reload, back }: Props) {
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [status, setStatus] = useState<'editing' | 'saving' | 'failed' | 'done'>('editing');
  const [result, setResult] = useState('');
  const busy = useRef(false);
  const { lines, error } = preparePlan(suggestions, edits);
  const added = sumMoney(lines, line => line.amount);
  const existing = sumMoney(suggestions, item => item.existing ?? 0);
  const saving = status === 'saving';

  const confirm = async () => {
    if (busy.current || error || !lines.length) return;
    busy.current = true;
    setStatus('saving');
    try {
      const created = await confirmPlan(budgets, next, lines);
      const skipped = lines.length - created;
      setResult(`已新增 ${created} 项预算${skipped ? `，保留了 ${skipped} 项已有预算` : ''}。`);
      setStatus('done');
      reload();
    } catch {
      setStatus('failed');
    } finally {
      busy.current = false;
    }
  };

  return (
    <View style={ui.card}>
      <Text style={ui.heading}>{next.year}年{next.month}月预算计划</Text>
      {status === 'done' ? <Text style={ui.hint}>{result}</Text> : (
        <>
          <Text style={ui.note}>两个月都有消费时，取平均数；否则参考有消费的月份或本月预算。先扣除一次性大额支出，再决定要留多少。</Text>
          <Text style={ui.note}>可修改建议金额，留空跳过。仅新增，已有预算会保留。</Text>
          {!suggestions.length && <Text style={ui.hint}>暂无可参考的分类支出或预算，可直接到预算管理添加。</Text>}
          {suggestions.map(item => (
            <View key={item.categoryId} style={[ui.section, ui.row]}>
              <View style={{ flexShrink: 1 }}>
                <Text style={ui.amount}>{item.name}</Text>
                <Text style={ui.note}>{item.existing != null ? '已有预算' : `${item.reason} · ${money(item.suggested)}`}</Text>
              </View>
              {item.existing != null ? <Text style={ui.good}>{money(item.existing)}</Text> : (
                <TextInput style={styles.amount} keyboardType="decimal-pad" accessibilityLabel={`${item.name}下月预算`}
                  editable={!saving} placeholder="跳过" placeholderTextColor="#687487" maxLength={13}
                  value={edits[item.categoryId] ?? item.suggested.toFixed(2)}
                  onChangeText={text => setEdits(prev => ({ ...prev, [item.categoryId]: text }))} />
              )}
            </View>
          ))}
          {error ? <Text style={ui.warn}>{error}</Text> : (
            <>
              <Text style={ui.amount}>计划合计 {money(existing + added)}</Text>
              <Text style={ui.note}>已有 {money(existing)} · 拟新增 {money(added)}</Text>
              {report.income > 0 && existing + added > report.income && (
                <Text style={ui.warn}>计划总额已超过本月收入 {money(report.income)}，请核对下月预计收入。</Text>
              )}
            </>
          )}
          {status === 'failed' && <Text accessibilityRole="alert" style={ui.warn}>保存中断，部分预算可能已创建。重试会跳过已保存的分类。</Text>}
          {lines.length > 0 && <ReportAction primary disabled={saving}
            title={saving ? '正在创建…' : `确认新增 ${lines.length} 项预算 · ${money(added)}`} onPress={confirm} />}
        </>
      )}
      <ReportAction title="查看下月预算" disabled={saving} onPress={() => router.push(`/budget?${query(next)}`)} />
      <ReportAction title="返回复盘笔记" disabled={saving} onPress={back} />
      <ReportAction title={status !== 'done' && (lines.length || error) ? '跳过新增预算，完成复盘' : '完成复盘'}
        primary={(!lines.length && !error) || status === 'done'} disabled={saving}
        onPress={() => router.back()} />
    </View>
  );
}

const styles = StyleSheet.create({
  amount: { color: '#193C50', padding: 10, minHeight: 44, minWidth: 108, fontSize: 17,
    borderWidth: 1, borderRadius: 10, borderColor: '#B5C8DA', textAlign: 'right' },
});
