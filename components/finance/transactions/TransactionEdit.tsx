import React, { memo } from 'react';
import { useTransactionEditForm } from '@/hooks/useTransactionEditForm';
import type { Transaction } from '@/services/database/schemas/Transaction';
import { TransactionFields } from './TransactionFields';

interface TransactionEditProps {
  transaction: Transaction;
  onSave: () => void;
}

export const TransactionEdit = memo(function TransactionEdit({ transaction, onSave }: TransactionEditProps) {
  const form = useTransactionEditForm({ transaction, onSuccess: onSave });
  return <TransactionFields form={form} mode="edit" />;
});
