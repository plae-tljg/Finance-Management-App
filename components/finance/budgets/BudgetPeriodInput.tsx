import React, { useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text } from '@/components/base/Text';
import { MonthYearPicker } from '@/components/common/ui/MonthYearPicker';
import { PeriodSelector } from '@/components/ui/form';
import type { Budget } from '@/services/database/schemas/Budget';
import { budgetPeriod } from '@/utils/budgetDates';
import theme from '@/theme';

interface Props {
  date: Date;
  period: Budget['period'];
  setDate: (date: Date) => void;
  setPeriod: (period: Budget['period']) => void;
}

export function BudgetPeriodInput({ date, period, setDate, setPeriod }: Props) {
  const [open, setOpen] = useState(false);
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const selectDay = period === 'daily' || period === 'weekly';
  const { startDate, endDate } = budgetPeriod(date, period);

  return (
    <View>
      <PeriodSelector value={period} onChange={setPeriod} />
      <View style={styles.row}>
        <Text style={styles.label}>归属月份</Text>
        <TouchableOpacity accessibilityRole="button" onPress={() => setOpen(true)}>
          <Text style={styles.link}>{year}年{month}月 ▾</Text>
        </TouchableOpacity>
        {selectDay && (
          <View style={styles.day}>
            <TouchableOpacity accessibilityLabel="前一天" onPress={() => setDate(new Date(year, month - 1, day - 1))}>
              <Text style={styles.link}>‹</Text>
            </TouchableOpacity>
            <Text>{day}日</Text>
            <TouchableOpacity accessibilityLabel="后一天" onPress={() => setDate(new Date(year, month - 1, day + 1))}>
              <Text style={styles.link}>›</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
      <Text style={styles.label}>{startDate === endDate ? startDate : `${startDate} 至 ${endDate}`}</Text>
      {open && (
        <MonthYearPicker
          visible
          currentYear={year}
          currentMonth={month}
          onClose={() => setOpen(false)}
          onSelect={(y, m) => {
            setDate(new Date(y, m - 1, Math.min(day, new Date(y, m, 0).getDate())));
            setOpen(false);
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: theme.spacing.sm },
  day: { flexDirection: 'row', alignItems: 'center' },
  link: { color: theme.colors.primary, padding: theme.spacing.sm, fontWeight: '600' },
  label: { fontSize: theme.fontSize.sm, color: theme.colors.textSecondary },
});
