import React, { memo } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { Text } from '@/components/base/Text';
import { LoadingView } from '@/components/base/LoadingView';
import { ChoiceGrid } from './ChoiceGrid';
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
  const choices = accounts
    .filter(a => a.id !== excludeId && ((a.isActive ?? true) || a.id === selectedId))
    .map(a => ({
      key: a.id, label: a.name, selected: selectedId === a.id, onPress: () => onSelect(a.id),
    }));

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
      <ChoiceGrid columns={4} outlined choices={allowUnknown ? [...choices, {
        key: 'unknown', label: '未知账户', selected: selectedId == null, onPress: () => onSelect(null),
      }] : choices} />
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
});
