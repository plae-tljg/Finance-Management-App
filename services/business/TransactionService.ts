import { TransactionRepository } from '../database/repositories/TransactionRepository';
import type { Transaction } from '../database/schemas/Transaction';
import { DatabaseServiceType } from '../database/DatabaseService';
import { createServiceCache } from './serviceCache';
import { parseTransactionDate, sameMonth } from '@/utils/transactionDate';
import { validateEntry } from './ledger';

function createTransactionService(databaseService: DatabaseServiceType) {
  const repository = new TransactionRepository(databaseService);
  
  const getTransactions = async () => {
    return await repository.findAll();
  };

  const getTransactionById = async (id: number) => {
    return await repository.findById(id);
  };
  
  const createTransaction = async (transaction: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>) => {
    validateEntry(transaction);
    return await repository.create(transaction);
  };
  
  const updateTransaction = async (id: number, transaction: Partial<Transaction>) => {
    // Do not revalidate unrelated fields when correcting a legacy name/note.
    if (Object.keys(transaction).some(k => !['name', 'description', 'paymentMethod'].includes(k))) {
      const existing = await repository.findById(id);
      if (!existing) return false;
      validateEntry({ ...existing, ...transaction });
    } else if (transaction.name !== undefined && !transaction.name.trim()) {
      throw new Error('请填写交易名称');
    }
    return await repository.update(id, transaction);
  };
  
  const deleteTransaction = async (id: number) => {
    return await repository.delete(id);
  };
  
  const getTotalIncome = async () => {
    return await repository.getTotalIncome();
  };
  
  const getTotalExpense = async () => {
    return await repository.getTotalExpense();
  };

  const getTransactionsByDateRange = async (startDate: string, endDate: string) => {
    return await repository.findByDateRange(startDate, endDate);
  };
  
  const getTransactionsWithCategory = async () => {
    try {
      console.log('开始获取交易记录...');
      const transactions = await repository.findAllWithCategory();
      return transactions;
    } catch (error) {
      console.error('获取交易记录失败:', error);
      return [];
    }
  };

  const getTransactionWithCategory = async (id: number) => {
    return await repository.findByIdWithCategory(id);
  };

  const getTransactionsByDateRangeWithCategory = async (startDate: string, endDate: string) => {
    return await repository.findByDateRangeWithCategory(startDate, endDate);
  };

  const getTransactionsByCategoryId = async (categoryId: number) => {
    return await repository.findByCategoryId(categoryId);
  };

  const getTransactionsByBudgetId = async (budgetId: number) => {
    return await repository.findByBudgetId(budgetId);
  };

  const getTransactionsSummaryByCategory = async (startDate: string, endDate: string) => {
    return await repository.getSummaryByCategory(startDate, endDate);
  };

  const getTransactionsSummaryByBudget = async (startDate: string, endDate: string) => {
    return await repository.getSummaryByBudget(startDate, endDate);
  };

  const getRecentTransactions = async (limit: number) => {
    return repository.findRecent(limit);
  };

  const getTransactionsByMonth = async (year: number, month: number): Promise<Transaction[]> => {
    // Include one adjacent day on each side for UTC offsets. The exact
    // calendar month is local, including legacy spreadsheet timestamps.
    const start = new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10);
    const end = new Date(Date.UTC(year, month, 2)).toISOString().slice(0, 10);
    const target = new Date(year, month - 1, 1);
    const rows = await repository.findByDateRange(start, end);
    return rows.filter(t => sameMonth(parseTransactionDate(t.date), target));
  };

  const getTransactionsByAccountId = async (accountId: number): Promise<Transaction[]> => {
    return await repository.findByAccountId(accountId);
  };

  const getTransactionsByMonthAndAccount = async (year: number, month: number, accountId: number): Promise<Transaction[]> => {
    const rows = await getTransactionsByMonth(year, month);
    return rows.filter(t => t.accountId === accountId || t.toAccountId === accountId);
  };

  return {
    getTransactions,
    getTransactionById,
    createTransaction,
    updateTransaction,
    deleteTransaction,
    getTotalIncome,
    getTotalExpense,
    getTransactionsByDateRange,
    getTransactionsWithCategory,
    getTransactionWithCategory,
    getTransactionsByDateRangeWithCategory,
    getTransactionsByCategoryId,
    getTransactionsByBudgetId,
    getTransactionsSummaryByCategory,
    getTransactionsSummaryByBudget,
    getRecentTransactions,
    getTransactionsByMonth,
    getTransactionsByAccountId,
    getTransactionsByMonthAndAccount
  };
}

const transactionServiceCache = createServiceCache<
  ReturnType<typeof createTransactionService>
>();

export function useTransactionService(
  databaseService: DatabaseServiceType,
): ReturnType<typeof createTransactionService> {
  return transactionServiceCache(databaseService, () =>
    createTransactionService(databaseService),
  );
}
