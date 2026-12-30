import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { useTransactionService } from '@/services/business/TransactionService';
import { useBudgetService } from '@/services/business/BudgetService';
import { useAccountService } from '@/services/business/AccountService';
import { useCategoryService } from '@/services/business/CategoryService';
import { getPreferences } from '@/services/business/preferences';
import { defaultFundingAccount, type Account } from '@/services/database/schemas/Account';
import type { Budget } from '@/services/database/schemas/Budget';
import type { Transaction } from '@/services/database/schemas/Transaction';
import { parseTransactionDate, sameMonth } from '@/utils/transactionDate';
import { budgetDate, budgetRange } from '@/utils/budgetDates';

interface UseTransactionFormOptions {
  onSuccess?: () => void;
  transaction?: Transaction;
  reuse?: Transaction;
}

// Only send changed columns. In particular, retain imported local timestamps,
// source metadata, and optional fields absent from older records.
function changesFor(original: Transaction, values: Partial<Transaction>) {
  const changes: Partial<Transaction> = {};
  for (const field of Object.keys(values) as (keyof Transaction)[]) {
    const oldValue = field === 'fee' ? original.fee ?? 0 : original[field] ?? null;
    if (values[field] !== oldValue) Object.assign(changes, { [field]: values[field] });
  }
  return changes;
}

export function useTransactionForm({ transaction, reuse, onSuccess }: UseTransactionFormOptions = {}) {
  const { isReady, databaseService } = useDatabaseSetup();
  const transactionService = useTransactionService(databaseService);
  const budgetService = useBudgetService(databaseService);
  const accountService = useAccountService(databaseService);
  const categoryService = useCategoryService(databaseService);
  const initial = transaction ?? reuse;
  const useDefaults = !initial;
  const [initialDate] = useState(() => transaction ? parseTransactionDate(transaction.date) : new Date());
  const [type, setTypeState] = useState<Transaction['type']>(initial?.type ?? 'expense');
  const [manualName, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [amount, setAmount] = useState(initial?.amount.toString() ?? '');
  const [fee, setFee] = useState(initial?.fee?.toString() ?? '');
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(initialDate);
  const [selectedCategory, setCategory] = useState(initial?.categoryId ?? null);
  const [selectedCategoryName, setCategoryName] = useState('');
  const [templateEnabled, setTemplate] = useState(useDefaults);
  // Transfers temporarily suspend templates. Editing and copying always use
  // the original name, even when the associated category has been renamed.
  const templateMode = useDefaults && type !== 'transfer' && templateEnabled;
  const name = templateMode ? selectedCategoryName : manualName;
  const [toAccountId, setToAccountId] = useState(initial?.toAccountId ?? null);
  const [isLoading, setLoading] = useState(false);
  const submitting = useRef(false);

  // undefined follows preferences; null is an explicit choice of “未知”.
  const [account, setAccount] = useState(initial ? initial.accountId : undefined);
  const [method, setMethod] = useState(initial ? initial.paymentMethod ?? null : undefined);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [accountError, setAccountError] = useState(false);
  const [defaults, setDefaults] = useState<{ account: number | null; method: string | null }>({
    account: null, method: null,
  });
  const selectedAccount = account === undefined ? defaults.account : account;
  const paymentMethod = method === undefined ? defaults.method : method;
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    if (!isReady) return;
    let active = true;
    async function load() {
      const [rows, prefs] = await Promise.all([
        accountService.getAccounts(),
        useDefaults ? getPreferences().catch(() => null) : null,
      ]);
      if (!active) return;
      setAccounts(rows);
      setAccountError(false);
      if (prefs) {
        const valid = defaultFundingAccount(rows, prefs.defaultAccountId);
        setDefaults({ account: valid?.id ?? null, method: prefs.defaultPaymentMethod ?? null });
      }
    }
    load().catch(() => {
      if (!active) return;
      setAccounts([]);
      setAccountError(true);
    });
    return () => { active = false; };
  }, [isReady, accountService, useDefaults, revision]);

  // Only a fresh entry auto-selects the first compatible budget. A copied
  // budget must still cover the new date and account before it can be used.
  const [budget, setBudget] = useState<number | null | undefined>(initial ? initial.budgetId : undefined);
  const [choices, setChoices] = useState<Budget[] | null>(null);
  const [budgetError, setBudgetError] = useState(false);
  useEffect(() => {
    if (!isReady || selectedCategory == null) return;
    let active = true;
    setChoices(null);
    setBudgetError(false);
    // Weekly and yearly budgets can extend beyond their starting month.
    Promise.all([budgetService.getBudgetsByCategory(selectedCategory), categoryService.getCategoryById(selectedCategory)])
      .then(([rows, category]) => {
        if (!active) return;
        setChoices(category?.type === type ? rows : []);
        if (category) setCategoryName(category.name);
      })
      .catch(() => {
        if (!active) return;
        setBudgetError(true);
        setChoices([]);
      });
    return () => { active = false; };
  }, [isReady, budgetService, categoryService, selectedCategory, type, revision]);

  const day = budgetDate(date);
  const budgets = useMemo(() => choices?.filter(b => {
    if (b.accountId != null && b.accountId !== selectedAccount) return false;
    const { startDate, endDate } = budgetRange(b);
    return day >= startDate && day <= endDate;
  }) ?? [], [choices, day, selectedAccount]);
  const unchangedBudget = transaction && transaction.accountId === selectedAccount &&
    transaction.budgetId === budget && transaction.categoryId === selectedCategory &&
    transaction.type === type && day === budgetDate(initialDate);
  const pendingSameMonth = transaction && choices === null && sameMonth(date, initialDate) &&
    transaction.accountId === selectedAccount && transaction.budgetId === budget;
  const selectedBudget = budget === undefined ? budgets[0]?.id ?? null
    : unchangedBudget || pendingSameMonth || budgets.some(b => b.id === budget) ? budget : null;

  const setSelectedCategory = (id: number | null, label = '') => {
    if (id !== selectedCategory) {
      setBudget(initial ? null : undefined);
      setChoices(null);
    }
    setCategory(id);
    setCategoryName(label);
  };
  const setType = (value: Transaction['type']) => {
    if (value === type) return;
    setTypeState(value);
    setBudget(null);
    setChoices(null);
    setCategory(null);
    setCategoryName('');
    if (value !== 'transfer') {
      setToAccountId(null);
      setFee('');
    }
  };
  const setTemplateMode = (enabled: boolean) => {
    if (!enabled && templateMode && !manualName) setName(selectedCategoryName);
    setTemplate(enabled);
  };
  const resetForm = () => {
    const now = new Date();
    setTypeState('expense');
    setName('');
    setAmount('');
    setFee('');
    setDescription('');
    setCategory(null);
    setCategoryName('');
    setChoices(null);
    setBudget(undefined);
    setAccount(undefined);
    setToAccountId(null);
    setMethod(undefined);
    setDate(now);
    setTime(now);
    setTemplate(useDefaults);
  };

  const transfer = type === 'transfer';
  const submit = async (): Promise<boolean> => {
    if (!isReady || submitting.current) return false;
    const invalid = (message: string) => {
      if (Platform.OS === 'web') window.alert(message);
      else Alert.alert('无法保存', message);
      return false;
    };
    if (!transfer && !selectedCategory) return invalid('请选择类别');
    if (transfer && (!selectedAccount || !toAccountId)) return invalid('请选择转出和转入账户');
    if (transfer && selectedAccount === toAccountId) return invalid('转出和转入账户不能相同');
    if (transfer && (!/^\d*\.?\d{0,2}$/.test(fee) || !Number.isFinite(Number(fee)))) {
      return invalid('请输入有效手续费，最多两位小数');
    }
    if (!transfer && !name.trim()) return invalid('请输入交易名称');
    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) return invalid('请输入有效金额');
    if (!transfer && budget !== null && !unchangedBudget && choices === null) {
      return invalid('正在核对预算，请稍后保存');
    }
    if (budget != null && !unchangedBudget && budgetError) {
      return invalid('预算加载失败，请重试或选择不关联预算');
    }

    submitting.current = true;
    setLoading(true);
    try {
      const timestamp = new Date(date);
      timestamp.setHours(time.getHours(), time.getMinutes(), time.getSeconds(), time.getMilliseconds());
      const values = {
        name: transaction && name === transaction.name ? name : name.trim() || '转账',
        description: transaction && description === (transaction.description ?? '')
          ? transaction.description : description.trim() || null,
        amount: Number(amount),
        type,
        categoryId: transfer ? null : selectedCategory,
        budgetId: transfer ? null : selectedBudget,
        accountId: selectedAccount,
        toAccountId: transfer ? toAccountId : null,
        paymentMethod,
        fee: transfer ? Number(fee) : 0,
        date: transaction && ((date === initialDate && time === initialDate) || timestamp.getTime() === initialDate.getTime())
          ? transaction.date : timestamp.toISOString(),
      };
      if (transaction) {
        const changes = changesFor(transaction, values);
        if (Object.keys(changes).length && !await transactionService.updateTransaction(transaction.id, changes)) {
          throw new Error('更新交易失败');
        }
      } else {
        if (!await transactionService.createTransaction(values)) throw new Error('创建交易失败');
        resetForm();
      }
    } catch (error) {
      console.error('保存交易失败:', error);
      return invalid('保存交易失败，请重试');
    } finally {
      submitting.current = false;
      setLoading(false);
    }
    onSuccess?.();
    return true;
  };

  return {
    type, name, amount, fee, description, date, time, templateMode, isLoading,
    selectedCategory, selectedCategoryName, selectedBudget, selectedAccount, toAccountId, paymentMethod,
    accounts, accountError, budgets, loadingBudgets: choices === null, budgetError, refresh,
    setType, setName, setAmount, setFee, setDescription, setDate, setTime, setTemplateMode,
    setSelectedCategory, setSelectedBudget: (id: number | null) => setBudget(id),
    setSelectedAccount: (id: number | null) => {
      setAccount(id);
      if (id === toAccountId) setToAccountId(null);
    },
    setToAccountId, setPaymentMethod: setMethod, resetForm, submit,
  };
}
