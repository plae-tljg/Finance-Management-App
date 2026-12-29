import React, { useEffect, useState, useCallback, memo } from 'react';
import { StyleSheet, View, TouchableOpacity, Alert, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { parseTransactionDate } from '@/utils/transactionDate';
import { Text } from '@/components/base/Text';
import type { Transaction } from '@/services/database/schemas/Transaction';
import { router } from 'expo-router';
import { useTransactionService } from '@/services/business/TransactionService';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { useCategoryService } from '@/services/business/CategoryService';
import theme from '@/theme';

interface TransactionItemProps {
  transaction: Transaction & {
    categoryName?: string;
    categoryIcon?: string;
    accountName?: string;
    accountIcon?: string;
    toAccountName?: string;
  };
  onDelete?: () => void;
  showActions?: boolean;
  compact?: boolean;
}

export const TransactionItem: React.FC<TransactionItemProps> = memo(({
  transaction,
  onDelete,
  showActions = true,
  compact = false,
}) => {
  const { databaseService } = useDatabaseSetup();
  const transactionService = useTransactionService(databaseService);
  const categoryService = useCategoryService(databaseService);
  const [categoryName, setCategoryName] = useState(transaction.categoryName || '未分类');
  const [categoryIcon, setCategoryIcon] = useState(transaction.categoryIcon || '📦');
  const transfer = transaction.type === 'transfer';
  const from = transaction.accountName || (transaction.accountId == null ? '未知账户' : `账户 #${transaction.accountId}`);
  const to = transaction.toAccountName || (transaction.toAccountId == null ? '未知账户' : `账户 #${transaction.toAccountId}`);

  useEffect(() => {
    if (transaction.categoryName) {
      setCategoryName(transaction.categoryName);
      setCategoryIcon(transaction.categoryIcon || '📦');
      return;
    }

    const loadCategoryName = async () => {
      if (transaction.categoryId && categoryService) {
        try {
          const category = await categoryService.getCategoryById(transaction.categoryId);
          if (category) {
            setCategoryName(category.name);
            setCategoryIcon(category.icon);
          }
        } catch (error) {
          console.error('加载类别名称失败:', error);
        }
      }
    };

    loadCategoryName();
  }, [transaction.categoryId, categoryService, transaction.categoryName, transaction.categoryIcon]);

  const handlePress = useCallback(() => {
    router.push({
      pathname: '/transaction/[id]',
      params: { id: transaction.id }
    });
  }, [transaction.id]);

  const handleDelete = () => {
    const remove = async () => {
      try {
        if (!await transactionService.deleteTransaction(transaction.id)) throw new Error('删除交易失败');
        onDelete?.();
      } catch {
        alert('删除交易失败，请重试');
      }
    };
    const message = `确定要删除「${transaction.name}」吗？`;
    if (Platform.OS === 'web') {
      if (window.confirm(message)) void remove();
      return;
    }
    Alert.alert('删除交易', message, [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: remove },
    ]);
  };

  return (
    <View style={[styles.container, !showActions && styles.recent]}>
      <TouchableOpacity accessibilityRole="button" accessibilityHint="编辑交易" onPress={handlePress} style={styles.row}>
        {!compact && <View style={styles.iconContainer}>
          <Text style={styles.icon}>{transfer ? '⇄' : categoryIcon}</Text>
        </View>}
        <View style={styles.content}>
          <View style={styles.info}>
            <Text style={styles.name} numberOfLines={2}>
              {transaction.name || transaction.description || categoryName}
            </Text>
            {transaction.description && transaction.name && (
              <Text style={styles.description} numberOfLines={1}>{transaction.description}</Text>
            )}
            {!showActions ? (
              <Text variant="caption" style={styles.category}>
                {transfer ? `${from} → ${to}` : `${categoryName} · ${from}`} · {parseTransactionDate(transaction.date).toLocaleDateString()}
              </Text>
            ) : (
              <>
                <View style={styles.metaRow}>
                  <Text style={styles.category} numberOfLines={1}>{transfer ? '转账' : categoryName}</Text>
                  <Text style={styles.separator}>•</Text>
                  <Text style={styles.date}>{parseTransactionDate(transaction.date).toLocaleDateString()}</Text>
                </View>
                <Text variant="caption" style={styles.description} numberOfLines={2}>
                  {transfer ? `${from} → ${to}` : from}
                </Text>
              </>
            )}
          </View>
          <View style={styles.amountContainer}>
            <Text style={[styles.amount, transfer ? styles.transfer : transaction.type === 'expense' ? styles.expense : styles.income]}>
              {transfer ? '' : transaction.type === 'expense' ? '-' : '+'}¥{transaction.amount.toFixed(2)}
            </Text>
            {transfer && !!transaction.fee && (
              <Text style={[styles.accountName, styles.expense]}>手续费 ¥{transaction.fee.toFixed(2)}</Text>
            )}
            {(showActions || !!transaction.paymentMethod) && (
              <Text style={styles.accountName} numberOfLines={1}>{transaction.paymentMethod || '支付方式未知'}</Text>
            )}
          </View>
        </View>
      </TouchableOpacity>
      {showActions && (
        <View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`再记一笔：${transaction.name}`}
            style={styles.actionButton}
            onPress={() => router.push({ pathname: '/transaction/[id]', params: { id: transaction.id, reuse: '1' } })}>
            <Ionicons name="copy-outline" size={18} color={theme.colors.primaryDark} />
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`删除${transaction.name}`}
            style={styles.actionButton} onPress={handleDelete}>
            <Ionicons name="trash-outline" size={18} color={theme.colors.textSecondary} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
});

TransactionItem.displayName = 'TransactionItem';

const styles = StyleSheet.create({
  recent: { paddingLeft: 0, backgroundColor: 'transparent', borderBottomWidth: StyleSheet.hairlineWidth },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    paddingLeft: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderLight,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.md,
  },
  iconContainer: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#EDF3FF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: theme.spacing.md,
  },
  icon: {
    fontSize: 20,
  },
  content: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  info: {
    flex: 1,
    marginRight: theme.spacing.sm,
  },
  name: {
    fontSize: theme.fontSize.md,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.text,
    marginBottom: 2,
  },
  description: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.textSecondary,
    marginBottom: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  category: {
    flexShrink: 1,
    fontSize: theme.fontSize.xs,
    color: theme.colors.textSecondary,
  },
  separator: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.textTertiary,
    marginHorizontal: theme.spacing.xs,
  },
  date: {
    fontSize: theme.fontSize.xs,
    color: theme.colors.textSecondary,
  },
  amountContainer: {
    alignItems: 'flex-end',
  },
  amount: {
    fontVariant: ['tabular-nums'],
    fontSize: theme.fontSize.md,
    fontWeight: theme.fontWeight.semibold,
  },
  expense: {
    color: '#B93631',
  },
  income: {
    color: '#147947',
  },
  transfer: { color: theme.colors.primaryDark },
  accountName: {
    fontSize: theme.fontSize.xs,
    maxWidth: 100,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  actionButton: {
    width: 44,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
