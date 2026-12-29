import React, { useEffect, useState } from 'react';
import { StyleSheet, View, TouchableOpacity, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { Text } from '@/components/base/Text';
import { PageTemplate } from '@/components/base/PageTemplate';
import { TransactionAdd } from '@/components/finance/transactions/TransactionAdd';
import { BudgetAdd } from '@/components/finance/budgets/BudgetAdd';
import { ImageImport } from '@/components/finance/transactions/ImageImport';
import { router, useLocalSearchParams } from 'expo-router';
import theme from '@/theme';

type AddType = 'transaction' | 'budget' | 'imageImport';

export default function AddScreen() {
  const { import: importFlag } = useLocalSearchParams<{ import?: string }>();
  const [addType, setAddType] = useState<AddType>(importFlag === '1' ? 'imageImport' : 'transaction');
  useEffect(() => {
    setAddType(importFlag === '1' ? 'imageImport' : 'transaction');
  }, [importFlag]);

  const handleSubmit = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/transaction');
  };

  return (
    <PageTemplate title="添加记录" showBack={false} scrollable={false}>
      <View style={styles.typeSelector}>
        <TouchableOpacity
          style={[
            styles.typeButton,
            addType === 'transaction' && styles.activeTypeButton
          ]}
          onPress={() => setAddType('transaction')}
        >
          <Text style={[
            styles.typeButtonText,
            addType === 'transaction' && styles.activeTypeButtonText
          ]}>交易</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.typeButton,
            addType === 'budget' && styles.activeTypeButton
          ]}
          onPress={() => setAddType('budget')}
        >
          <Text style={[
            styles.typeButtonText,
            addType === 'budget' && styles.activeTypeButtonText
          ]}>预算</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.typeButton,
            addType === 'imageImport' && styles.activeTypeButton
          ]}
          onPress={() => setAddType('imageImport')}
        >
          <Text style={[
            styles.typeButtonText,
            addType === 'imageImport' && styles.activeTypeButtonText
          ]}>图片导入</Text>
        </TouchableOpacity>
      </View>

      {addType === 'imageImport' ? (
        <ImageImport onSubmit={handleSubmit} />
      ) : addType === 'transaction' ? (
        <TransactionAdd onSubmit={handleSubmit} />
      ) : (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.keyboardAvoidingView}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}
        >
          <ScrollView
            style={styles.list}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            <BudgetAdd onSubmit={handleSubmit} />
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </PageTemplate>
  );
}

const styles = StyleSheet.create({
  keyboardAvoidingView: {
    flex: 1,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: theme.spacing.sm,
  },
  typeSelector: {
    flexDirection: 'row',
    marginVertical: theme.spacing.sm,
    backgroundColor: theme.colors.surfaceDark,
    borderRadius: theme.borderRadius.sm,
    overflow: 'hidden',
  },
  typeButton: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
    padding: theme.spacing.sm,
    alignItems: 'center',
    borderRadius: theme.borderRadius.sm,
  },
  activeTypeButton: {
    backgroundColor: theme.colors.primary,
  },
  typeButtonText: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.textSecondary,
  },
  activeTypeButtonText: {
    color: theme.colors.white,
  },
});
