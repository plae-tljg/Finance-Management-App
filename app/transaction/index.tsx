import React, { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useLocalSearchParams } from 'expo-router';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { useTransactionService } from '@/services/business/TransactionService';
import { useAccountService } from '@/services/business/AccountService';
import { useCategoryService } from '@/services/business/CategoryService';
import { LoadingView } from '@/components/base/LoadingView';
import { ErrorView } from '@/components/base/ErrorView';
import { PageTemplate } from '@/components/base/PageTemplate';
import { TransactionList, type TransactionRow } from '@/components/finance/transactions/TransactionList';
import { parseTransactionDate } from '@/utils/transactionDate';

export default function TransactionsScreen() {
  const { year, month, categoryId, accountId, paymentMethod, unbudgeted } = useLocalSearchParams<{
    year?: string; month?: string; categoryId?: string; accountId?: string;
    paymentMethod?: string; unbudgeted?: string;
  }>();
  const { isReady, error, databaseService, retry } = useDatabaseSetup();
  const transactionService = useTransactionService(databaseService);
  const accountService = useAccountService(databaseService);
  const categoryService = useCategoryService(databaseService);
  const [rows, setRows] = useState<TransactionRow[] | null>(null);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const request = useRef(0);

  const load = useCallback(async () => {
    if (!isReady) return;
    const current = ++request.current;
    setRefreshing(true);
    setLoadError(null);
    try {
      // Load labels once per visit, including retired categories used by older records.
      const [transactions, categories, accounts] = await Promise.all([
        year && month
          ? transactionService.getTransactionsByMonth(Number(year), Number(month))
          : transactionService.getTransactions(),
        categoryService.getCategories(),
        accountService.getAccounts(),
      ]);
      if (current !== request.current) return;
      const categoryMap = new Map(categories.map(c => [c.id, c]));
      const accountMap = new Map(accounts.map(a => [a.id, a]));
      const data = transactions.map(t => {
        const category = t.categoryId == null ? undefined : categoryMap.get(t.categoryId);
        const account = t.accountId == null ? undefined : accountMap.get(t.accountId);
        const destination = t.toAccountId == null ? undefined : accountMap.get(t.toAccountId);
        return {
          ...t,
          timestamp: parseTransactionDate(t.date).getTime(),
          categoryName: t.type === 'transfer' ? '转账' : category?.name || (t.categoryId == null ? '未分类' : `类别 #${t.categoryId}`),
          categoryIcon: t.type === 'transfer' ? '⇄' : category?.icon || '📦',
          accountName: account?.name || (t.accountId == null ? '未知账户' : `账户 #${t.accountId}`),
          accountIcon: account?.icon || '💳',
          toAccountName: destination?.name || (t.toAccountId == null ? undefined : `账户 #${t.toAccountId}`),
          toAccountIcon: destination?.icon,
        };
      });
      setRows(data.sort((a, b) => b.timestamp - a.timestamp || b.id - a.id));
    } catch (err) {
      if (current === request.current) setLoadError(err instanceof Error ? err : new Error('加载交易失败'));
    } finally {
      if (current === request.current) setRefreshing(false);
    }
  }, [isReady, year, month, transactionService, accountService, categoryService]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { request.current++; };
  }, [load]));

  const handleDeleted = useCallback((id: number) => {
    setRows(previous => previous?.filter(row => row.id !== id) ?? null);
  }, []);

  if (error) return <ErrorView error={error} onRetry={retry} />;
  return (
    <PageTemplate title={year && month ? `${year}年${month}月交易记录` : '交易记录'} scrollable={false}>
      {loadError ? (
        <ErrorView error={loadError} message="加载交易失败" onRetry={load} />
      ) : !rows ? (
        <LoadingView message="加载交易中…" />
      ) : (
        <TransactionList
          key={JSON.stringify([year, month, categoryId, accountId, paymentMethod, unbudgeted])}
          transactions={rows}
          initialFilters={{ categoryId, accountId, paymentMethod, unbudgeted: unbudgeted === '1' }}
          isRefreshing={refreshing}
          onRefresh={load}
          onDeleted={handleDeleted}
        />
      )}
    </PageTemplate>
  );
}
