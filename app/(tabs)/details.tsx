import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { Text } from '@/components/base/Text';
import { PageTemplate } from '@/components/base/PageTemplate';
import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { MonthYearPicker } from '@/components/common/ui/MonthYearPicker';
import { MonthPrepChecklist } from '@/components/finance/common/MonthPrepChecklist';
import theme from '@/theme';

export default function DetailsScreen() {
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth() + 1;
  const params = `year=${year}&month=${month}`;

  const changeMonth = (offset: number) => {
    setCurrentMonth(prev => new Date(prev.getFullYear(), prev.getMonth() + offset, 1));
  };

  const closeDatePicker = () => {
    setShowDatePicker(false);
  };

  const selectDate = (year: number, month: number) => {
    const newDate = new Date(year, month - 1, 1);
    setCurrentMonth(newDate);
    closeDatePicker();
  };

  return (
    <PageTemplate
      title={`${year}年${month}月详情`}
      showBack={false}
      leftAccessory={
        <TouchableOpacity onPress={() => changeMonth(-1)}>
          <Ionicons name="chevron-back" size={24} color={theme.colors.primary} />
        </TouchableOpacity>
      }
      rightAccessory={
        <TouchableOpacity onPress={() => changeMonth(1)}>
          <Ionicons name="chevron-forward" size={24} color={theme.colors.primary} />
        </TouchableOpacity>
      }
    >
      <View style={styles.buttonContainer}>
        <TouchableOpacity style={styles.button} onPress={() => setShowDatePicker(true)}>
          <Ionicons name="calendar-outline" size={22} color={theme.colors.primary} />
          <Text style={styles.buttonText}>选择月份</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.button}
          onPress={() => router.push(`/reports?${params}`)}
        >
          <Ionicons name="stats-chart" size={22} color={theme.colors.primary} />
          <Text style={styles.buttonText}>月度概览</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.button}
          onPress={() => router.push(`/reports/review?${params}` as Href)}
        >
          <Ionicons name="journal-outline" size={22} color={theme.colors.primary} />
          <Text style={styles.buttonText}>月末复盘与下月计划</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.button}
          onPress={() => router.push(`/transaction?${params}`)}
        >
          <Ionicons name="cash-outline" size={22} color={theme.colors.primary} />
          <Text style={styles.buttonText}>交易记录</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.button}
          onPress={() => router.push(`/budget?${params}`)}
        >
          <Ionicons name="wallet-outline" size={22} color={theme.colors.primary} />
          <Text style={styles.buttonText}>预算管理</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.button}
          onPress={() => router.push(`/accounts/monthly-balances?${params}`)}
        >
          <Ionicons name="calculator-outline" size={22} color={theme.colors.primary} />
          <Text style={styles.buttonText}>账户余额与对账</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.button} onPress={() => router.push(`/inbox?${params}` as Href)}>
          <Ionicons name="file-tray-outline" size={22} color={theme.colors.primary} />
          <Text style={styles.buttonText}>待处理事项</Text>
        </TouchableOpacity>
      </View>

      <MonthPrepChecklist
        year={year}
        month={month}
        onPressBudgets={() => router.push(`/budget?${params}`)}
        onPressBalances={() => router.push(`/accounts/monthly-balances?${params}`)}
      />

      {showDatePicker && <MonthYearPicker
        visible={showDatePicker}
        onClose={closeDatePicker}
        onSelect={selectDate}
        currentYear={year}
        currentMonth={month}
      />}
    </PageTemplate>
  );
}

const styles = StyleSheet.create({
  buttonContainer: {
    gap: theme.spacing.sm,
    marginTop: theme.spacing.xs,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing.lg,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.md,
    gap: theme.spacing.md,
  },
  buttonText: {
    flexShrink: 1,
    fontSize: theme.fontSize.lg,
    color: theme.colors.text,
  },
});
