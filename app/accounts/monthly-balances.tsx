import React, { useCallback, useState } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Text } from '@/components/base/Text';
import { PageTemplate } from '@/components/base/PageTemplate';
import { BalanceInputRow } from '@/components/ui/form/BalanceInputRow';
import { MonthYearPicker } from '@/components/common/ui/MonthYearPicker';
import { MonthPrepPrompt } from '@/components/finance/common/MonthPrepPrompt';
import { previewBalance, type BalanceDraft } from '@/components/accounts/balanceDraft';
import { useFinance } from '@/contexts/FinanceContext';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { useAccountMonthlyBalanceService } from '@/services/business/AccountMonthlyBalanceService';
import { useAccountService } from '@/services/business/AccountService';
import { useTransactionService } from '@/services/business/TransactionService';
import { calculateReconciliation, confirmedClosing, unknownFunding } from '@/services/business/reconciliation';
import { reportPeriod, shiftMonth, sumMoney } from '@/services/business/insights';
import theme from '@/theme';

export default function MonthlyBalancesScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const [period, setPeriod] = useState(() => reportPeriod(params));
  const { year, month } = period;
  const { isReady, databaseService, error, retry } = useDatabaseSetup();
  const { loadAccountMonthlyBalances } = useFinance();
  const accounts = useAccountService(databaseService);
  const balances = useAccountMonthlyBalanceService(databaseService);
  const transactions = useTransactionService(databaseService);
  const [showPicker, setShowPicker] = useState(false);
  const [unknownLimit, setUnknownLimit] = useState(3);
  const [drafts, setDrafts] = useState<Record<number, BalanceDraft>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  const load = useCallback(async () => {
    const [all, statements, previous, entries] = await Promise.all([
      accounts.getAccounts(),
      balances.getAccountBalancesByMonth(year, month),
      balances.getPreviousMonthBalances(year, month),
      transactions.getTransactionsByMonth(year, month),
    ]);
    const byId = new Map(all.map(account => [account.id, account]));
    const suggestions = new Map(previous.map(row => [row.accountId, confirmedClosing(row)]));
    const rows = calculateReconciliation(all, statements, entries).map(saved => ({
      account: byId.get(saved.accountId)!,
      saved,
      suggestion: suggestions.get(saved.accountId) ?? null,
    }));
    return { rows, unknown: unknownFunding(all, entries) };
  }, [accounts, balances, transactions, year, month]);
  const [data, setData] = useState<Awaited<ReturnType<typeof load>>>();

  useFocusEffect(useCallback(() => {
    if (!isReady) return;
    let active = true;
    setFailed(false);
    setData(undefined);
    load().then(result => {
      if (active) setData(result);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [isReady, load, revision]));

  if (error || failed || !data) {
    return (
      <PageTemplate title="月度对账">
        <View style={styles.card}>
          {error || failed ? (
            <TouchableOpacity onPress={error ? retry : refresh}>
              <Text style={styles.link}>加载失败，点击重试</Text>
            </TouchableOpacity>
          ) : <Text>正在加载余额和交易…</Text>}
        </View>
      </PageTemplate>
    );
  }

  const rows = data.rows.map(row => ({
    ...row, preview: previewBalance(row.saved, drafts[row.saved.accountId]),
  }));
  const changed = rows.filter(row => row.preview.dirty);
  const pending = changed.length > 0;
  const invalid = changed.some(row => row.preview.invalid);
  const review = () => router.push(`/transaction?year=${year}&month=${month}`);
  const selectMonth = (next: typeof period) => {
    setShowPicker(false);
    if (pending || saving) {
      setMessage('请先保存或撤销修改，再切换月份。');
      return;
    }
    setDrafts({});
    setUnknownLimit(3);
    setMessage('');
    setPeriod(next);
  };
  const save = async () => {
    if (!pending || saving || invalid) return;
    setSaving(true);
    try {
      await balances.saveBalanceEdits(year, month, changed.map(row => row.preview.edit));
      setDrafts({});
      setMessage('已保存修改，留空的余额仍待确认。');
      refresh();
      void loadAccountMonthlyBalances();
    } catch {
      setMessage('保存失败，修改已保留。请检查账户设置和连接后重试。');
    } finally {
      setSaving(false);
    }
  };
  const total = (side: 'opening' | 'closing', label: string) => {
    const confirmed = rows.filter(({ saved }) => saved[side] != null);
    return (
      <View style={styles.row}>
        <Text style={styles.hint}>{label}已确认（{confirmed.length}/{rows.length}）</Text>
        <Text style={styles.strong}>
          {confirmed.length ? `¥${sumMoney(confirmed, row => row.saved[side]!).toFixed(2)}` : '待确认'}
        </Text>
      </View>
    );
  };

  return (
    <PageTemplate
      title="月度对账"
      rightAccessory={
        <TouchableOpacity disabled={saving} onPress={() => router.push('/accounts')}>
          <Text style={styles.link}>管理账户</Text>
        </TouchableOpacity>
      }
      footer={pending && (
        <View style={styles.footer}>
          {!!message && <Text style={styles.hint}>{message}</Text>}
          <View style={styles.row}>
            <TouchableOpacity disabled={saving} onPress={() => { setDrafts({}); setMessage(''); }}>
              <Text style={styles.link}>撤销修改</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.save, invalid && styles.disabled]} disabled={saving || invalid} onPress={save}>
              <Text style={styles.saveText}>{saving ? '保存中…' : invalid ? '请检查金额' : '确认并保存'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    >
      <View style={[styles.card, styles.row]}>
        <TouchableOpacity accessibilityLabel="上个月" onPress={() => selectMonth(shiftMonth(period, -1))}>
          <Text style={styles.link}>‹ 上月</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityLabel="选择月份" onPress={() => setShowPicker(true)}>
          <Text style={styles.strong}>{year}年{month}月 ▾</Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityLabel="下个月" onPress={() => selectMonth(shiftMonth(period, 1))}>
          <Text style={styles.link}>下月 ›</Text>
        </TouchableOpacity>
      </View>

      {!pending && <MonthPrepPrompt year={year} month={month} onPrepared={refresh} onBalanceScreen />}
      <View style={styles.card}>
        {rows.length > 0 ? (
          <>
            {total('opening', '期初')}
            {total('closing', '期末')}
            <Text style={styles.hint}>按对账单填写实际余额。留空表示待确认，余额为零请填 0。保存后才会更新合计。</Text>
            <Text style={styles.hint}>预计期末 = 期初 + 收入 − 支出 + 转入 − 转出 − 转出手续费。</Text>
          </>
        ) : (
          <TouchableOpacity onPress={() => router.push('/accounts')}>
            <Text style={styles.link}>暂无参与对账的账户，去开启 ›</Text>
          </TouchableOpacity>
        )}
        {!!message && !pending && <Text style={styles.hint}>{message}</Text>}
        <View style={styles.row}>
          <TouchableOpacity disabled={saving} onPress={review}><Text style={styles.link}>查看本月交易 ›</Text></TouchableOpacity>
          <TouchableOpacity disabled={saving} onPress={() => router.push(`/reports?year=${year}&month=${month}`)}>
            <Text style={styles.link}>查看月报 ›</Text>
          </TouchableOpacity>
        </View>
      </View>

      {!!data.unknown.length && (
        <View style={styles.card}>
          <Text style={styles.strong}>资金账户不明 · {data.unknown.length} 笔</Text>
          <Text style={styles.hint}>未知账户部分未计入对账。点击交易补充账户，再核对差额。</Text>
          {data.unknown.slice(0, unknownLimit).map(entry => (
            <TouchableOpacity key={entry.id} disabled={saving} onPress={() => router.push(`/transaction/${entry.id}`)}>
              <Text style={styles.link}>{entry.name} · ¥{entry.amount.toFixed(2)} · 补充账户 ›</Text>
            </TouchableOpacity>
          ))}
          {data.unknown.length > unknownLimit && (
            <TouchableOpacity onPress={() => setUnknownLimit(limit => limit + 10)}>
              <Text style={styles.link}>显示更多（剩余 {data.unknown.length - unknownLimit} 笔）</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {rows.map(({ account, saved, suggestion, preview }) => (
        <BalanceInputRow
          key={account.id}
          account={account}
          saved={saved}
          suggestion={suggestion}
          preview={preview}
          disabled={saving}
          onReview={() => router.push(`/transaction?year=${year}&month=${month}&accountId=${account.id}`)}
          onChange={edit => {
            setMessage('');
            setDrafts(prev => ({ ...prev, [account.id]: { ...prev[account.id], ...edit } }));
          }}
        />
      ))}

      {showPicker && <MonthYearPicker
        visible
        onClose={() => setShowPicker(false)}
        onSelect={(y, m) => selectMonth({ year: y, month: m })}
        currentYear={year}
        currentMonth={month}
      />}
    </PageTemplate>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    flexWrap: 'wrap', gap: theme.spacing.sm,
  },
  hint: { color: theme.colors.textSecondary, fontSize: theme.fontSize.sm, lineHeight: 21 },
  link: { color: theme.colors.primaryDark, fontSize: theme.fontSize.sm, paddingVertical: theme.spacing.sm },
  strong: { color: theme.colors.text, fontWeight: theme.fontWeight.semibold },
  footer: { padding: theme.spacing.md, gap: theme.spacing.sm, backgroundColor: theme.colors.surface },
  save: {
    padding: theme.spacing.md, borderRadius: theme.borderRadius.md, backgroundColor: theme.colors.primaryDark,
    alignItems: 'center', flex: 1,
  },
  disabled: { opacity: 0.55 },
  saveText: { color: theme.colors.white, fontWeight: theme.fontWeight.semibold },
});
