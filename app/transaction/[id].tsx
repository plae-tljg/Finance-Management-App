import React, { useState, useEffect } from 'react';
import { View, ActivityIndicator, TouchableOpacity } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { useTransactionService } from '@/services/business/TransactionService';
import { TransactionEdit } from '@/components/finance/transactions/TransactionEdit';
import { TransactionAdd } from '@/components/finance/transactions/TransactionAdd';
import { Text } from '@/components/base/Text';
import theme from '@/theme';
import { PageTemplate } from '@/components/base/PageTemplate';
import type { Transaction } from '@/services/database/schemas/Transaction';

export default function TransactionEditScreen() {
  const { id, reuse } = useLocalSearchParams<{ id: string; reuse?: string }>();
  const copying = reuse === '1';
  const router = useRouter();
  const { databaseService, isReady } = useDatabaseSetup();
  const transactionService = useTransactionService(databaseService);

  const [transaction, setTransaction] = useState<Transaction | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const loadTransaction = async () => {
      if (!isReady || !transactionService || !id) {
        return;
      }

      try {
        setIsLoading(true);
        const transactionId = Number(id);
        if (!Number.isSafeInteger(transactionId) || transactionId <= 0) {
          throw new Error('无效的交易ID');
        }

        const loadedTransaction = await transactionService.getTransactionById(transactionId);
        if (!loadedTransaction) {
          throw new Error('未找到交易');
        }

        if (active) setTransaction(loadedTransaction);
      } catch (error) {
        if (!active) return;
        console.error('加载交易失败:', error);
        alert('加载交易失败，请重试');
        if (router.canGoBack()) router.back();
        else router.replace('/transaction');
      } finally {
        if (active) setIsLoading(false);
      }
    };

    loadTransaction();
    return () => { active = false; };
  }, [isReady, transactionService, id, router]);

  const handleSave = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/transaction');
  };

  if (isLoading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (!transaction) {
    return null;
  }

  return (
    <PageTemplate title={copying ? '再记一笔' : '编辑交易'} scrollable={false} onBack={handleSave}
      rightAccessory={!copying && (
        <TouchableOpacity accessibilityRole="button" hitSlop={8}
          onPress={() => router.push({ pathname: '/transaction/[id]', params: { id, reuse: '1' } })}>
          <Text style={{ color: theme.colors.primaryDark }}>再记一笔</Text>
        </TouchableOpacity>
      )}>
      {copying ? <TransactionAdd key={transaction.id} reuse={transaction} onSubmit={handleSave} />
        : <TransactionEdit key={transaction.id} transaction={transaction} onSave={handleSave} />}
    </PageTemplate>
  );
}
