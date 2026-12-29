import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { PageTemplate } from '@/components/base/PageTemplate';
import { Card } from '@/components/base/Card';
import { Text } from '@/components/base/Text';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { useTransactionService } from '@/services/business/TransactionService';
import { useAccountService } from '@/services/business/AccountService';
import { useAccountMonthlyBalanceService } from '@/services/business/AccountMonthlyBalanceService';
import { getPreferences } from '@/services/business/preferences';
import { calculateReconciliation } from '@/services/business/reconciliation';
import { getPendingImportCount } from '@/services/business/importDrafts';
import { reviewItems } from '@/services/business/inbox';
import { parseTransactionDate } from '@/utils/transactionDate';
import theme from '@/theme';

function LinkRow({ title, href, hint }: { title: string; href: string; hint?: string }) {
  return <Pressable accessibilityRole="button" style={s.link} onPress={() => router.push(href as any)}>
    <View style={{ flex: 1, gap: 4 }}>
      <Text>{title}</Text>
      {!!hint && <Text variant="caption" style={s.hint}>{hint}</Text>}
    </View>
    <Ionicons name="chevron-forward" color={theme.colors.primary} size={19} />
  </Pressable>;
}

type Items = ReturnType<typeof reviewItems> & { pending: number; balances: number };

export default function Inbox() {
  const params = useLocalSearchParams<{ year?: string; month?: string }>();
  const now = new Date();
  const year = Number(params.year) || now.getFullYear();
  const month = Number(params.month) || now.getMonth() + 1;
  const query = `year=${year}&month=${month}`;
  const [items, setItems] = useState<Items>();
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const { isReady, databaseService } = useDatabaseSetup();
  const ledger = useTransactionService(databaseService);
  const accounts = useAccountService(databaseService);
  const monthly = useAccountMonthlyBalanceService(databaseService);
  useFocusEffect(useCallback(() => {
    if (!isReady) return;
    let active = true;
    setFailed(false);
    Promise.all([ledger.getTransactionsByMonth(year, month), getPreferences(), getPendingImportCount(),
      accounts.getAccounts(), monthly.getAccountBalancesByMonth(year, month)])
      .then(([rows, prefs, pending, funds, balances]) => {
        if (!active) return;
        const unresolved = calculateReconciliation(funds, balances, rows).filter(r => r.difference !== 0);
        setItems({ ...reviewItems(rows, prefs, year, month), pending, balances: unresolved.length });
      })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [year, month, isReady, ledger, accounts, monthly, reload]));
  return <PageTemplate title="待处理事项">
    <View style={s.body}>
      <Card>
        <Text variant="subtitle">{year} 年 {month} 月</Text>
        {failed ? <Pressable onPress={() => setReload(n => n + 1)}><Text>加载失败，点击重试</Text></Pressable>
          : !items ? <Text>正在检查账本…</Text> : <>
            {items.pending > 0 && <LinkRow href="/add?import=1" title={`${items.pending} 笔截图草稿待确认`} hint="此设备 · 所有月份" />}
            {items.reminders.map((r, i) => <LinkRow key={i} href="/add" title={`${r.name} · ${r.type === 'expense' ? '支出' : '收入'}`}
              hint={`每月 ${r.day} 日提醒 · 尚未找到同名记录，点击记账`} />)}
            {items.unplanned > 0 && <LinkRow title={`${items.unplanned} 笔未分配预算的支出`} href={`/transaction?${query}&unbudgeted=1`} />}
            {items.balances > 0 && <LinkRow title={`${items.balances} 个账户待核对`} hint="缺少实测余额或仍有差额" href={`/accounts/monthly-balances?${query}`} />}
            {items.duplicates.length > 0 && <Text style={s.hint}>以下记录同日、同名、同金额，可能重复。请逐笔核实。</Text>}
            {items.duplicates.map(group => <View key={group[0].id} style={s.group}>
              <Text>{group[0].name} · ¥{group[0].amount.toFixed(2)} × {group.length}</Text>
              <View style={s.wrap}>{group.map(t => <Pressable key={t.id} onPress={() => router.push(`/transaction/${t.id}`)}>
                <Text style={s.detail}>{parseTransactionDate(t.date).toLocaleDateString()} · #{t.id}</Text>
              </Pressable>)}</View>
            </View>)}
            {!items.pending && !items.reminders.length && !items.unplanned && !items.balances && !items.duplicates.length &&
              <Text style={s.hint}>暂时没有待处理事项。</Text>}
          </>}
      </Card>
      <Card>
        <LinkRow title="月度回顾" hint="查看支付习惯，写下感受和下月目标" href={`/reports/review?${query}`} />
        <LinkRow title="操作记录" hint="检查最近变更，撤销整批截图导入" href="/activity" />
        <LinkRow title="每月提醒与商户规则" href="/settings/preferences" />
        <LinkRow title="请小助手分析" href={`/assistant?prompt=${encodeURIComponent(`帮我分析${year}年${month}月的消费`)}`} />
      </Card>
    </View>
  </PageTemplate>;
}
const s = StyleSheet.create({
  body: { gap: 14, padding: 16 }, link: { paddingVertical: 13, flexDirection: 'row', alignItems: 'center' },
  group: { marginTop: 12, borderRadius: 12, padding: 12, backgroundColor: '#F2F6FC' },
  hint: { color: theme.colors.textSecondary, lineHeight: 21, marginVertical: 4 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 }, detail: { color: theme.colors.primary, paddingVertical: 10 },
});
