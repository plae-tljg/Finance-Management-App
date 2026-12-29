import React, { useCallback, useEffect } from 'react';
import { Alert } from 'react-native';
import { useNavigation, useRouter } from 'expo-router';
import { useMonthPreparation } from '@/hooks/useMonthPreparation';
import { useFinance } from '@/contexts/FinanceContext';
import { MonthPrepBanner } from './MonthPrepBanner';

interface MonthPrepPromptProps {
  year: number;
  month: number;
  onBalanceScreen?: boolean;
  /**
   * Called after the month was prepared. Screens that keep their own copy of
   * the data (like 银行余额) need to reload it, otherwise the form would
   * still show the old values.
   */
  onPrepared?: () => void | Promise<void>;
}

/**
 * Drop-in version of the month-preparation nudge: wires up the status check,
 * the one-tap action, the confirmation dialog and the data refresh.
 *
 * Renders nothing when the month is already prepared or when the user has
 * dismissed the nudge for this month.
 */
export function MonthPrepPrompt({ year, month, onPrepared, onBalanceScreen }: MonthPrepPromptProps) {
  const { status, isPreparing, isActionable, prepare, dismiss, refresh } =
    useMonthPreparation(year, month);
  const { refreshAllData } = useFinance();
  const router = useRouter();
  const navigation = useNavigation();
  const openBalances = useCallback(() => {
    router.push(`/accounts/monthly-balances?year=${year}&month=${month}`);
  }, [router, year, month]);

  useEffect(() => navigation.addListener('focus', refresh), [navigation, refresh]);

  const handlePrepare = useCallback(async () => {
    try {
      const result = await prepare();
      if (!result) return;
      await refreshAllData();
      await onPrepared?.();
      if (status?.missingBalances && !onBalanceScreen) {
        openBalances();
      } else {
        Alert.alert('已处理', result.summary);
      }
    } catch (error) {
      console.error('准备本月失败:', error);
      Alert.alert('准备失败', '请稍后再试，或手动创建预算和期初余额。');
    }
  }, [prepare, refreshAllData, onPrepared, status, openBalances, onBalanceScreen]);

  if (!isActionable || status?.year !== year || status.month !== month) return null;
  if (onBalanceScreen && !status.missingBudgets) return null;

  return (
    <MonthPrepBanner
      status={status}
      isPreparing={isPreparing}
      onPrepare={handlePrepare}
      onDismiss={dismiss}
      onBalances={onBalanceScreen ? undefined : openBalances}
    />
  );
}
