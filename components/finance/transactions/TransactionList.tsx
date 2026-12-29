import React, { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Text } from '@/components/base/Text';
import { EmptyState } from '@/components/base/EmptyState';
import { TransactionItem } from './TransactionItem';
import { expenseAmount, type Transaction } from '@/services/database/schemas/Transaction';
import { exportTransactions } from './transactionCsv';
import { formatCurrency } from '@/utils/format';
import theme from '@/theme';

export interface TransactionRow extends Transaction {
  categoryName: string;
  categoryIcon: string;
  accountName: string;
  accountIcon: string;
  toAccountName?: string;
  toAccountIcon?: string;
}

interface TransactionListProps {
  transactions: TransactionRow[];
  isRefreshing: boolean;
  onRefresh: () => void;
  onDeleted: (id: number) => void;
  initialFilters?: {
    categoryId?: string;
    accountId?: string;
    paymentMethod?: string;
    unbudgeted?: boolean;
  };
}

type Option = { id: string; name: string; icon: string; count: number };

function option(map: Map<string, Option>, id: string, name: string, icon = '') {
  if (!map.has(id)) map.set(id, { id, name, icon, count: 0 });
  return map.get(id)!;
}

function FilterPicker({ label, options, selected, onSelect }: {
  label: string;
  options: Option[];
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const active = options.find(option => option.id === selected);
  const title = selected === null ? `全部${label}` : active?.name ?? `${label} ${selected}`;
  const choose = (id: string | null) => {
    onSelect(id);
    setOpen(false);
  };
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}：${title}`}
        style={[styles.picker, selected !== null && styles.selected]} onPress={() => setOpen(true)}>
        <Text numberOfLines={1} style={styles.pickerText}>{title}</Text>
        <Ionicons name="chevron-down" size={16} color={theme.colors.primaryDark} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="关闭筛选" />
          <View style={styles.dialog}>
            <View style={styles.dialogHeader}>
              <Text variant="subtitle">选择{label}</Text>
              <Pressable onPress={() => setOpen(false)} accessibilityLabel="关闭" hitSlop={10}>
                <Ionicons name="close" size={24} />
              </Pressable>
            </View>
            <ScrollView>
              <Pressable style={styles.option} onPress={() => choose(null)}>
                <Text style={styles.grow}>全部{label}</Text>
                {selected === null && <Ionicons name="checkmark" size={20} color={theme.colors.primaryDark} />}
              </Pressable>
              {options.map(option => (
                <Pressable key={option.id} accessibilityRole="button" accessibilityLabel={`${option.name}，${option.count} 笔`}
                  accessibilityState={{ selected: selected === option.id }}
                  style={styles.option} onPress={() => choose(option.id)}>
                  <Text style={styles.grow}>{option.icon}  {option.name}</Text>
                  <Text variant="caption">{option.count} 笔</Text>
                  {selected === option.id && <Ionicons name="checkmark" size={20} color={theme.colors.primaryDark} />}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

export function TransactionList({ transactions, isRefreshing, onRefresh, onDeleted, initialFilters }: TransactionListProps) {
  const [category, setCategory] = useState<string | null>(initialFilters?.categoryId || null);
  const [account, setAccount] = useState<string | null>(initialFilters?.accountId || null);
  const [method, setMethod] = useState<string | null>(initialFilters?.paymentMethod || null);
  const [unbudgeted, setUnbudgeted] = useState(initialFilters?.unbudgeted ?? false);
  const [exporting, setExporting] = useState(false);
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const filtered = category !== null || account !== null || method !== null || unbudgeted || !!query;
  const reset = () => {
    setCategory(null);
    setAccount(null);
    setMethod(null);
    setUnbudgeted(false);
    setSearch('');
  };

  const { rows, income, expense, categories, accounts, methods } = useMemo(() => {
    const categoryOptions = new Map<string, Option>();
    const accountOptions = new Map<string, Option>();
    const methodOptions = new Map<string, Option>();
    const rows: TransactionRow[] = [];
    let income = 0;
    let expense = 0;
    for (const t of transactions) {
      const categoryId = t.type === 'transfer' ? 'transfer' : String(t.categoryId ?? 'unknown');
      const cat = option(categoryOptions, categoryId, t.categoryName, t.categoryIcon);
      const from = option(accountOptions, String(t.accountId ?? 'unknown'), t.accountName, t.accountIcon);
      const to = t.type === 'transfer' && t.toAccountId != null ?
        option(accountOptions, String(t.toAccountId), t.toAccountName ?? `账户 #${t.toAccountId}`, t.toAccountIcon) : null;
      const payment = t.paymentMethod?.trim();
      const channel = option(methodOptions, payment || 'unknown', payment || '未标注');
      const byCategory = category === null || category === cat.id;
      const byAccount = account === null || account === from.id || account === to?.id;
      const byMethod = method === null || method === channel.id;
      const matches = !query || t.name.toLowerCase().includes(query) || t.description?.toLowerCase().includes(query);
      const spent = expenseAmount(t);
      if (!matches || (unbudgeted && (t.budgetId != null || spent <= 0))) continue;
      // Counts preview each choice while keeping the other filters applied.
      if (byAccount && byMethod) cat.count++;
      if (byCategory && byMethod) {
        from.count++;
        if (to && to !== from) to.count++;
      }
      if (byAccount && byCategory) channel.count++;
      if (!byCategory || !byAccount || !byMethod) continue;
      rows.push(t);
      if (t.type === 'income') income += Math.round(t.amount * 100);
      else expense += Math.round(spent * 100);
    }
    const byCount = (a: Option, b: Option) => b.count - a.count;
    return {
      rows, income: income / 100, expense: expense / 100,
      categories: Array.from(categoryOptions.values()).sort(byCount),
      accounts: Array.from(accountOptions.values()).sort(byCount),
      methods: Array.from(methodOptions.values()).sort(byCount),
    };
  }, [transactions, category, account, method, unbudgeted, query]);

  const exportRows = async () => {
    setExporting(true);
    try {
      await exportTransactions(rows);
    } catch {
      alert('导出失败，请检查设备是否支持保存或分享文件。');
    } finally {
      setExporting(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.filters}>
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={theme.colors.textSecondary} />
          <TextInput style={styles.input} value={search} onChangeText={setSearch}
            placeholder="搜索名称或备注" placeholderTextColor={theme.colors.textSecondary}
            accessibilityLabel="搜索名称或备注" returnKeyType="search" />
          {filtered && <Pressable onPress={reset} hitSlop={6} accessibilityRole="button">
            <Text style={styles.reset}>重置</Text>
          </Pressable>}
        </View>
        <View style={styles.controls}>
          <FilterPicker label="类别" options={categories} selected={category} onSelect={setCategory} />
          <FilterPicker label="账户" options={accounts} selected={account} onSelect={setAccount} />
        </View>
        <View style={styles.controls}>
          <FilterPicker label="支付方式" options={methods} selected={method} onSelect={setMethod} />
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: unbudgeted }}
            style={[styles.picker, unbudgeted && styles.selected]} onPress={() => setUnbudgeted(!unbudgeted)}>
            <Text style={styles.pickerText}>未关联预算支出</Text>
            <Ionicons name={unbudgeted ? 'checkbox' : 'square-outline'} size={16} color={theme.colors.primaryDark} />
          </Pressable>
        </View>
        <View style={styles.summary} accessibilityLiveRegion="polite">
          <Text variant="caption">{rows.length} 笔</Text>
          <Text style={styles.expense}>支出 {formatCurrency(expense)}</Text>
          <Text style={styles.income}>收入 {formatCurrency(income)}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="导出筛选结果为 CSV" hitSlop={6}
            onPress={exportRows} disabled={exporting || !rows.length}>
            <Text style={[styles.reset, (!rows.length || exporting) && styles.disabled]}>
              {exporting ? '导出中…' : '导出 CSV'}
            </Text>
          </Pressable>
        </View>
      </View>
      <FlatList
        data={rows}
        keyExtractor={item => String(item.id)}
        keyboardShouldPersistTaps="handled"
        refreshing={isRefreshing}
        onRefresh={onRefresh}
        renderItem={({ item }) => <TransactionItem transaction={item} onDelete={() => onDeleted(item.id)} />}
        ListEmptyComponent={filtered ? (
          <EmptyState title="没有符合条件的交易" actionLabel="清除筛选" onAction={reset} />
        ) : (
          <EmptyState icon="🧾" title="暂无交易记录" actionLabel="记一笔" onAction={() => router.push('/add')} />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.white, borderRadius: 14, overflow: 'hidden' },
  grow: { flex: 1 },
  filters: { padding: 12, gap: 10, borderBottomWidth: 1, borderBottomColor: theme.colors.borderLight },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, backgroundColor: '#F2F4F8', borderRadius: 10 },
  input: { flex: 1, minHeight: 42, fontSize: 15, color: theme.colors.text },
  reset: { color: theme.colors.primaryDark, fontSize: 14, fontWeight: '600' },
  disabled: { color: theme.colors.textTertiary },
  controls: { flexDirection: 'row', gap: 8 },
  picker: { flex: 1, minHeight: 42, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: theme.colors.border, borderRadius: 10, paddingHorizontal: 10 },
  selected: { backgroundColor: '#EDF4FF', borderColor: theme.colors.primary },
  pickerText: { flex: 1, fontSize: 14, color: theme.colors.primaryDark, fontWeight: '500' },
  summary: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6 },
  income: { fontSize: 14, fontWeight: '600', color: '#147947' },
  expense: { fontSize: 14, fontWeight: '600', color: '#B93631' },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.colors.overlay, padding: 20 },
  dialog: { backgroundColor: 'white', width: '100%', maxWidth: 420, maxHeight: '75%', borderRadius: 16, paddingHorizontal: 18, paddingBottom: 12 },
  dialogHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 16 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 14, borderTopWidth: 1, borderColor: theme.colors.borderLight },
});
