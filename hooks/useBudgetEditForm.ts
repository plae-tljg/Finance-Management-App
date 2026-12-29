import { useState, useCallback, useRef } from 'react';
import { BudgetLinkedError, useBudgetService } from '@/services/business/BudgetService';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import type { Budget } from '@/services/database/schemas/Budget';
import { budgetPeriod, budgetRange } from '@/utils/budgetDates';
import { parseTransactionDate } from '@/utils/transactionDate';

interface UseBudgetEditFormOptions {
  budget: Budget;
  onSuccess?: () => void;
}

type Period = 'daily' | 'weekly' | 'monthly' | 'yearly';

interface UseBudgetEditFormReturn {
  name: string;
  description: string;
  amount: string;
  selectedCategory: number | null;
  period: Period;
  date: Date;
  isLoading: boolean;
  setName: (name: string) => void;
  setDescription: (description: string) => void;
  setAmount: (amount: string) => void;
  setSelectedCategory: (id: number | null) => void;
  setPeriod: (period: Period) => void;
  setDate: (date: Date) => void;
  submit: () => Promise<boolean>;
}

export function useBudgetEditForm(
  options: UseBudgetEditFormOptions
): UseBudgetEditFormReturn {
  const { budget, onSuccess } = options;
  const { isReady, databaseService } = useDatabaseSetup();
  const budgetService = useBudgetService(databaseService);

  const [name, setName] = useState(budget.name);
  const [description, setDescription] = useState(budget.description || '');
  const [amount, setAmount] = useState(budget.amount.toString());
  const [selectedCategory, setSelectedCategoryState] = useState<number | null>(budget.categoryId);
  const [period, setPeriod] = useState<Period>(budget.period);
  const [date, setDate] = useState(() => parseTransactionDate(budgetRange(budget).startDate));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);

  const setSelectedCategory = useCallback((id: number | null) => {
    setSelectedCategoryState(id);
  }, []);

  const submit = useCallback(async (): Promise<boolean> => {
    if (submitting.current) return false;
    if (!isReady || !budgetService) {
      console.error('预算服务未初始化');
      return false;
    }

    if (!name.trim()) {
      alert('请输入预算名称');
      return false;
    }

    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      alert('请输入有效金额');
      return false;
    }

    if (!selectedCategory) {
      alert('请选择类别');
      return false;
    }

    submitting.current = true;
    setIsSubmitting(true);

    try {
      const changes: Partial<Budget> = {};
      if (name !== budget.name) changes.name = name.trim();
      if (description !== (budget.description ?? '')) changes.description = description.trim() || null;
      if (Number(amount) !== budget.amount) changes.amount = Number(amount);
      if (selectedCategory !== budget.categoryId) changes.categoryId = selectedCategory;
      const dates = budgetPeriod(date, period);
      const initial = budgetPeriod(parseTransactionDate(budgetRange(budget).startDate), budget.period);
      if (period !== budget.period || dates.startDate !== initial.startDate) {
        Object.assign(changes, dates, { period });
      }
      if (Object.keys(changes).length && !await budgetService.updateBudget(budget.id, changes)) {
        throw new Error('更新预算失败');
      }
      onSuccess?.();
      return true;
    } catch (error) {
      console.error('更新预算失败:', error);
      alert(error instanceof BudgetLinkedError ? error.message : '更新预算失败，请重试');
      return false;
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }, [budgetService, isReady, name, description, amount, selectedCategory, period, date, budget, onSuccess]);

  return {
    name,
    description,
    amount,
    selectedCategory,
    period,
    date,
    isLoading: isSubmitting,
    setName,
    setDescription,
    setAmount,
    setSelectedCategory,
    setPeriod,
    setDate,
    submit,
  };
}
