import React, { memo } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { Text } from '@/components/base/Text';
import { LoadingView } from '@/components/base/LoadingView';
import type { Account } from '@/services/database/schemas/Account';
import theme from '@/theme';

interface AccountSelectorProps {
  accounts: Account[] | null;
  error: boolean;
  onRetry: () => void;
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  label?: string;
  excludeId?: number | null;
  allowUnknown?: boolean;
}

export const AccountSelector = memo(function AccountSelector({
  accounts, error, onRetry, selectedId, onSelect, label = '资金账户', excludeId, allowUnknown = true,
}: AccountSelectorProps) {
  if (!accounts) {
    return <LoadingView message="加载账户..." />;
  }
  const choices = accounts.filter(a => a.id !== excludeId && ((a.isActive ?? true) || a.id === selectedId));
  const count = choices.length + Number(allowUnknown);
  const width = count <= 4 ? styles.even : styles.extra;

  return (
    <View style={styles.container}>
      <Text style={styles.label}>{label}</Text>
      {error && <TouchableOpacity onPress={onRetry}>
        <Text variant="caption">账户加载失败，点击重试</Text>
      </TouchableOpacity>}
      {!error && !allowUnknown && excludeId === undefined && accounts.length < 2 &&
        <Text variant="caption">转账需要至少两个账户，请先在账户管理中添加。</Text>}
      {selectedId != null && !accounts.some(a => a.id === selectedId) &&
        <Text variant="caption">当前账户 #{selectedId} 不在列表中，请核对。</Text>}
      <View style={styles.selector}>
        {choices.map((account) => (
          <TouchableOpacity
            key={account.id}
            accessibilityRole="button"
            accessibilityState={{ selected: selectedId === account.id }}
            style={[
              styles.accountButton, width,
              selectedId === account.id && styles.activeAccountButton,
            ]}
            onPress={() => onSelect(account.id)}
          >
            <Text style={[
              styles.accountName,
              selectedId === account.id && styles.activeLabel,
            ]}>
              {account.name}
            </Text>
          </TouchableOpacity>
        ))}
        {allowUnknown && (
          <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: selectedId == null }}
            onPress={() => onSelect(null)}
            style={[styles.accountButton, width, selectedId == null && styles.activeAccountButton]}>
            <Text style={[styles.accountName, selectedId == null && styles.activeLabel]}>未知账户</Text>
          </TouchableOpacity>
        )}
      </View>
      {allowUnknown && selectedId === null && <Text variant="caption">计入收支，不影响账户余额。</Text>}
    </View>
  );
});

const styles = StyleSheet.create({
  container: { gap: theme.spacing.xs },
  label: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.textSecondary,
    marginBottom: theme.spacing.sm,
  },
  selector: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  even: { flex: 1, minWidth: 0 },
  extra: { flexBasis: '23%', flexGrow: 1 },
  accountButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: 2,
    borderRadius: theme.borderRadius.md,
    backgroundColor: '#F0F3F8',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  activeAccountButton: {
    backgroundColor: '#E5F1FF',
    borderColor: theme.colors.primary,
  },
  activeLabel: { color: theme.colors.primaryDark, fontWeight: '600' },
  accountName: {
    textAlign: 'center',
    fontSize: theme.fontSize.sm,
    color: theme.colors.text,
  },
});
