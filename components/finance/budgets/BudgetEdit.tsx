import React, { useCallback, memo } from 'react';
import { StyleSheet, View, TextInput } from 'react-native';
import { useBudgetEditForm } from '@/hooks/useBudgetEditForm';
import {
  FormCard,
  AmountInput,
  CategoryInput,
  SubmitButton,
} from '@/components/ui/form';
import { BudgetPeriodInput } from './BudgetPeriodInput';
import { formatCurrency } from '@/utils/format';
import { Text } from '@/components/base/Text';
import type { Budget } from '@/services/database/schemas/Budget';
import theme from '@/theme';

interface BudgetEditProps {
  budget: Budget;
  onSave: () => void;
}

export const BudgetEdit = memo(function BudgetEdit({ budget, onSave }: BudgetEditProps) {
  const {
    name,
    description,
    amount,
    selectedCategory,
    period,
    date,
    setDate,
    isLoading,
    setName,
    setDescription,
    setAmount,
    setSelectedCategory,
    setPeriod,
    submit,
  } = useBudgetEditForm({ budget, onSuccess: onSave });

  const handleSubmit = useCallback(async () => {
    await submit();
  }, [submit]);

  return (
    <View style={styles.container}>
      <FormCard>
        <View style={styles.row}>
          <Text style={styles.label}>预算名称</Text>
          <TextInput
            style={[styles.input, styles.nameInput]}
            placeholder="输入预算名称"
            placeholderTextColor="#666"
            value={name}
            onChangeText={setName}
          />
        </View>
      </FormCard>

      <FormCard>
        <AmountInput
          value={amount}
          onChange={setAmount}
        />
        <Text style={styles.hint}>
          原始预算 {budget.originalAmount == null ? '未记录' : formatCurrency(budget.originalAmount)}，修改金额后会自动记录调整历史。
        </Text>
      </FormCard>

      <FormCard>
        <CategoryInput
          selectedId={selectedCategory}
          onSelect={(category) => setSelectedCategory(category?.id || null)}
        />
      </FormCard>

      <FormCard>
        <BudgetPeriodInput date={date} setDate={setDate} period={period} setPeriod={setPeriod} />
      </FormCard>

      <FormCard>
        <View style={styles.row}>
          <Text style={styles.label}>描述</Text>
          <TextInput
            style={[styles.input, styles.nameInput]}
            placeholder="输入描述（可选）"
            placeholderTextColor="#666"
            value={description}
            onChangeText={setDescription}
          />
        </View>
      </FormCard>

      <SubmitButton
        onPress={handleSubmit}
        loading={isLoading}
      />
    </View>
  );
});

BudgetEdit.displayName = 'BudgetEdit';

const styles = StyleSheet.create({
  container: {
    paddingVertical: theme.spacing.md,
  },
  hint: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.sm,
    marginTop: theme.spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.textSecondary,
  },
  input: {
    height: 40,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.sm,
    paddingHorizontal: theme.spacing.md,
    fontSize: theme.fontSize.md,
    color: theme.colors.text,
    backgroundColor: theme.colors.surfaceDark,
  },
  nameInput: {
    flex: 1,
    marginLeft: theme.spacing.md,
  },
});
