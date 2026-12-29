import React, { useContext, useEffect } from 'react';
import { ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import { Text } from '@/components/base/Text';
import {
  AccountSelector, AmountInput, BudgetInput, CategoryInput, DateTimeSelector, DescriptionInput,
  FormCard, NameInput, SubmitButton, TemplateToggle, TypeSelector,
} from '@/components/ui/form';
import type { useTransactionForm } from '@/hooks/useTransactionForm';
import { PAYMENT_METHODS } from '@/services/database/schemas/Transaction';
import theme from '@/theme';

interface Props {
  form: ReturnType<typeof useTransactionForm>;
  mode: 'add' | 'reuse' | 'edit';
}

export function TransactionFields({ form, mode }: Props) {
  const navigation = useContext(NavigationContext);
  const { refresh, type, paymentMethod, templateMode } = form;
  useEffect(() => navigation?.addListener('focus', refresh), [navigation, refresh]);
  const transfer = type === 'transfer';
  const accountProps = { accounts: form.accounts, error: form.accountError, onRetry: refresh };
  const methods: (string | null)[] = [null, ...PAYMENT_METHODS];
  if (paymentMethod && !methods.includes(paymentMethod)) methods.push(paymentMethod);

  return (
    <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
      contentContainerStyle={styles.content}>
      {mode === 'reuse' && (
        <Text style={styles.notice} variant="caption">日期已更新，请核对预算。保存后将新增一笔交易。</Text>
      )}
      <FormCard>
        <TypeSelector value={type} onChange={form.setType} />
      </FormCard>
      <FormCard>
        <AmountInput value={form.amount} onChange={form.setAmount} />
        {transfer && (
          <View style={styles.fee}>
            <Text variant="caption">手续费（可选，计入支出）</Text>
            <TextInput value={form.fee} onChangeText={form.setFee} keyboardType="decimal-pad"
              accessibilityLabel="转账手续费" placeholder="0.00" style={styles.input} />
          </View>
        )}
      </FormCard>
      <FormCard style={styles.group}>
        <AccountSelector {...accountProps} selectedId={form.selectedAccount} onSelect={form.setSelectedAccount}
          label={transfer ? '转出账户' : '资金账户'} allowUnknown={!transfer} />
        {transfer && (
          <AccountSelector {...accountProps} label="转入账户" selectedId={form.toAccountId} onSelect={form.setToAccountId}
            excludeId={form.selectedAccount} allowUnknown={false} />
        )}
        <Text variant="caption">支付方式</Text>
        <View style={styles.methods}>
          {methods.map(method => (
            <TouchableOpacity key={method ?? ''} accessibilityRole="button"
              accessibilityState={{ selected: paymentMethod === method }}
              style={[styles.method, paymentMethod === method && styles.selected]}
              onPress={() => form.setPaymentMethod(method)}>
              <Text style={[styles.methodLabel, paymentMethod === method && styles.selectedLabel]}>
                {method ?? '未知'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </FormCard>
      <FormCard>
        <DateTimeSelector date={form.date} time={form.time} onDateChange={form.setDate} onTimeChange={form.setTime} />
      </FormCard>
      {!transfer && (
        <FormCard style={styles.group}>
          {mode === 'add' && (
            <View style={styles.template}>
              <TemplateToggle active={templateMode} onToggle={() => form.setTemplateMode(!templateMode)} />
            </View>
          )}
          <CategoryInput type={type} selectedId={form.selectedCategory}
            onSelect={category => form.setSelectedCategory(category?.id ?? null, category?.name)} />
          {form.selectedCategory != null && (
            <BudgetInput key={form.selectedCategory} selectedId={form.selectedBudget} budgets={form.budgets}
              onSelect={form.setSelectedBudget} date={form.date} loading={form.loadingBudgets}
              error={form.budgetError} onRetry={refresh} />
          )}
        </FormCard>
      )}
      <FormCard style={styles.group}>
        <NameInput value={form.name} onChange={form.setName} disabled={templateMode}
          placeholder={transfer ? '转账（可选）' : templateMode ? '点击类别自动填充' : '输入交易名称'} />
        <DescriptionInput value={form.description} onChange={form.setDescription} templateMode={templateMode} />
      </FormCard>
      <SubmitButton onPress={form.submit} loading={form.isLoading} label={mode === 'reuse' ? '保存为新交易' : '保存'} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingVertical: theme.spacing.sm },
  notice: { marginBottom: theme.spacing.sm },
  group: { gap: theme.spacing.md },
  fee: { marginTop: theme.spacing.sm, gap: theme.spacing.sm },
  input: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.borderRadius.sm,
    padding: theme.spacing.md, color: theme.colors.text, fontSize: theme.fontSize.md },
  template: { alignItems: 'flex-end' },
  methods: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  method: { backgroundColor: '#F0F3F8', flexGrow: 1, flexBasis: '30%', minHeight: 42,
    alignItems: 'center', justifyContent: 'center', padding: 6, borderRadius: theme.borderRadius.md },
  methodLabel: { color: theme.colors.text, fontSize: theme.fontSize.sm },
  selected: { backgroundColor: theme.colors.primary },
  selectedLabel: { color: theme.colors.white },
});
