import React from 'react';
import { View, StyleSheet, TextInput, TouchableOpacity } from 'react-native';
import { Text } from '@/components/base/Text';
import type { previewBalance, BalanceDraft } from '@/components/accounts/balanceDraft';
import type { Account } from '@/services/database/schemas/Account';
import type { Reconciliation } from '@/services/business/reconciliation';
import theme from '@/theme';

interface BalanceInputRowProps {
  account: Account;
  saved: Reconciliation;
  preview: ReturnType<typeof previewBalance>;
  suggestion: number | null;
  disabled: boolean;
  onChange: (draft: BalanceDraft) => void;
  onReview: () => void;
}

function money(value: number | null, signed = false) {
  if (value == null) return '待确认';
  return `${signed && value > 0 ? '+' : ''}¥${value.toFixed(2)}`;
}

export function BalanceInputRow({
  account, saved, preview, suggestion, disabled, onChange, onReview,
}: BalanceInputRowProps) {
  const { openingText, closingText, dirty, invalid, expected, difference, edit } = preview;
  const hasDifference = difference != null && difference !== 0;
  const field = (key: keyof BalanceDraft, label: string, text: string) => (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label} · {edit[key] !== undefined ? '未保存' : saved[key] == null ? '待确认' : '已确认'}
      </Text>
      <TextInput
        style={styles.input}
        accessibilityLabel={`${account.name}${label}余额`}
        keyboardType="numeric"
        value={text}
        editable={!disabled}
        onChangeText={value => onChange({ [key]: value })}
        placeholder="留空待确认"
        placeholderTextColor={theme.colors.textTertiary}
      />
    </View>
  );

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.name}>{account.icon} {account.name}</Text>
        <Text style={styles.label}>{dirty ? '对账预览' : '月度对账'}</Text>
      </View>
      <View style={styles.row}>
        {field('opening', '期初', openingText)}
        {field('closing', '期末', closingText)}
      </View>
      {saved.opening == null && !openingText && suggestion != null && (
        <TouchableOpacity disabled={disabled} onPress={() => onChange({ opening: String(suggestion) })}>
          <Text style={styles.link}>用上月已确认期末 {money(suggestion)} 填入期初</Text>
        </TouchableOpacity>
      )}
      {invalid && <Text style={styles.warning}>请输入有效金额，最多保留两位小数。</Text>}
      <View style={styles.row}>
        <Text style={styles.label}>本月净变动</Text>
        <Text>{money(saved.change, true)}</Text>
      </View>
      <View style={styles.row}>
        <Text style={styles.label}>预计期末</Text>
        <Text>{money(expected)}</Text>
      </View>
      <View style={styles.row}>
        <Text style={styles.label}>差额（实际 − 预计）</Text>
        <Text style={hasDifference && styles.warning}>
          {difference === 0 ? '账目相符' : money(difference, true)}
        </Text>
      </View>
      {hasDifference && (
        <TouchableOpacity onPress={onReview} disabled={disabled}>
          <Text style={styles.link}>核对本月交易、转账和手续费 ›</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
    flexWrap: 'wrap',
  },
  name: {
    flexShrink: 1,
    fontSize: theme.fontSize.lg,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.text,
  },
  field: { flex: 1, minWidth: 115, gap: theme.spacing.xs },
  label: { fontSize: theme.fontSize.sm, color: theme.colors.textSecondary },
  input: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    fontSize: theme.fontSize.md,
    color: theme.colors.text,
    backgroundColor: theme.colors.surfaceDark,
  },
  link: { color: theme.colors.primaryDark, fontSize: theme.fontSize.sm, paddingVertical: theme.spacing.xs },
  warning: { color: theme.colors.danger, fontSize: theme.fontSize.sm },
});
