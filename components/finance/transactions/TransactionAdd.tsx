import React, { memo } from 'react';
import { useTransactionForm } from '@/hooks/useTransactionForm';
import type { Transaction } from '@/services/database/schemas/Transaction';
import { TransactionFields } from './TransactionFields';

interface TransactionAddProps {
  onSubmit: () => void;
  reuse?: Transaction;
}

export const TransactionAdd = memo(function TransactionAdd({ onSubmit, reuse }: TransactionAddProps) {
  const form = useTransactionForm({ onSuccess: onSubmit, reuse });
  return <TransactionFields form={form} mode={reuse ? 'reuse' : 'add'} />;
});
