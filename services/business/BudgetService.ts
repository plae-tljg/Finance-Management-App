import { BudgetRepository } from '../database/repositories/BudgetRepository';
import type { Budget } from '../database/schemas/Budget';
import type { BudgetWithCategory } from '../database/repositories/BudgetRepository';
import { DatabaseServiceType } from '../database/DatabaseService';
import { createServiceCache } from './serviceCache';

function createBudgetService(databaseService: DatabaseServiceType) {
  const repository = new BudgetRepository(databaseService);
  
  const getBudgets = async (): Promise<Budget[]> => {
    return await repository.findAll();
  };

  const getBudgetById = async (id: number): Promise<Budget | null> => {
    return await repository.findById(id);
  };
  
  const createBudget = async (
    budget: Omit<Budget, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<Budget> => {
    if (!Number.isFinite(budget.amount) || budget.amount <= 0) throw new Error('请输入有效金额');
    return await repository.create(budget);
  };
  
  const updateBudget = async (
    id: number,
    budget: Partial<Budget>
  ): Promise<boolean> => {
    if (budget.amount !== undefined && (!Number.isFinite(budget.amount) || budget.amount <= 0)) {
      throw new Error('请输入有效金额');
    }
    const assignment = ['categoryId', 'accountId', 'period', 'month', 'startDate', 'endDate'] as const;
    if (assignment.some(key => budget[key] !== undefined) && await repository.hasTransactions(id)) {
      const current = await repository.findById(id);
      if (!current) return false;
      if (assignment.some(key => budget[key] !== undefined && budget[key] !== current[key])) {
        throw new BudgetLinkedError();
      }
    }
    return await repository.update(id, budget);
  };
  
  const deleteBudget = async (id: number): Promise<boolean> => {
    return await repository.delete(id);
  };

  const getBudgetsByCategory = async (categoryId: number) => {
    return await repository.findByCategoryId(categoryId);
  };

  const getBudgetsByCategoryAndMonth = async (categoryId: number, year: number, month: number) => {
    const monthStr = `${year}-${month.toString().padStart(2, '0')}`;
    return await repository.findByCategoryAndMonth(categoryId, monthStr);
  };

  const getBudgetsByDateRange = async (startDate: string, endDate: string) => {
    return await repository.findByDateRange(startDate, endDate);
  };

  const getBudgetsByPeriod = async (period: Budget['period']) => {
    return await repository.findByPeriod(period);
  };

  const getActiveBudgets = async (date: string) => {
    return await repository.getActiveBudgets(date);
  };

  const getBudgetsWithCategory = async () => {
    try {
      const budgets = await repository.findAllWithCategory();
      return budgets;
    } catch (error) {
      console.error('获取预算记录失败:', error);
      return [];
    }
  };

  const getBudgetsByMonth = async (year: number, month: number): Promise<Budget[]> => {
    const monthStr = `${year}-${month.toString().padStart(2, '0')}`;
    return await repository.findByMonth(monthStr);
  };

  const getBudgetsByMonthWithCategory = async (year: number, month: number): Promise<BudgetWithCategory[]> => {
    const monthStr = `${year}-${month.toString().padStart(2, '0')}`;
    return await repository.findByMonthWithCategory(monthStr);
  };

  const getBudgetWithCategory = async (id: number): Promise<BudgetWithCategory | null> => {
    return await repository.findByIdWithCategory(id);
  };

  const getBudgetRevisions = (budgetId: number) => repository.findRevisions(budgetId);
  
  return {
    getBudgets,
    getBudgetById,
    getBudgetRevisions,
    createBudget,
    updateBudget,
    deleteBudget,
    getBudgetsByCategory,
    getBudgetsByCategoryAndMonth,
    getBudgetsByDateRange,
    getBudgetsByPeriod,
    getActiveBudgets,
    getBudgetsWithCategory,
    getBudgetsByMonth,
    getBudgetsByMonthWithCategory,
    getBudgetWithCategory
  };
}

export class BudgetLinkedError extends Error {
  constructor() {
    super('此预算已关联交易。请先解除关联，再修改类别、账户或预算周期。');
  }
}

const budgetServiceCache = createServiceCache<
  ReturnType<typeof createBudgetService>
>();

export function useBudgetService(
  databaseService: DatabaseServiceType,
): ReturnType<typeof createBudgetService> {
  return budgetServiceCache(databaseService, () =>
    createBudgetService(databaseService),
  );
}
