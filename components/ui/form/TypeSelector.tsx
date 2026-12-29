import React, { memo } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { Text } from '@/components/base/Text';
import theme from '@/theme';
import type { Transaction } from '@/services/database/schemas/Transaction';

interface TypeSelectorProps {
  value: Transaction['type'];
  onChange: (type: Transaction['type']) => void;
}

const labels = { expense: '支出', income: '收入', transfer: '转账' };

export const TypeSelector = memo(function TypeSelector({ value, onChange }: TypeSelectorProps) {
  return (
    <View style={styles.container}>
      <Text style={styles.label}>类型</Text>
      <View style={styles.selector}>
        {(['expense', 'income', 'transfer'] as const).map(type => (
          <TouchableOpacity key={type} accessibilityRole="button" accessibilityState={{ selected: value === type }}
            style={[styles.button, value === type && styles.activeButton]} onPress={() => onChange(type)}>
            <Text style={[styles.buttonText, value === type && styles.activeButtonText]}>{labels[type]}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  label: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.textSecondary,
  },
  selector: {
    flexDirection: 'row',
    backgroundColor: theme.colors.surfaceDark,
    borderRadius: theme.borderRadius.sm,
    padding: 3,
    flex: 1,
    marginLeft: theme.spacing.md,
  },
  button: {
    flex: 1,
    padding: theme.spacing.sm,
    alignItems: 'center',
    borderRadius: theme.borderRadius.sm - 2,
  },
  activeButton: {
    backgroundColor: theme.colors.primary,
  },
  buttonText: {
    fontSize: theme.fontSize.md,
    color: theme.colors.textSecondary,
  },
  activeButtonText: {
    color: theme.colors.white,
    fontWeight: theme.fontWeight.medium,
  },
});
