import type { Transaction } from '@/services/database/schemas/Transaction';
import { useTransactionForm } from './useTransactionForm';

export function useTransactionEditForm(options: { transaction: Transaction; onSuccess?: () => void }) {
  return useTransactionForm(options);
}
