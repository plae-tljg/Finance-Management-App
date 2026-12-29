import { BudgetDefaultRepository } from '../database/repositories/BudgetDefaultRepository';
import { BudgetDefault } from '../database/schemas/BudgetDefault';
import { DatabaseServiceType } from '../database/DatabaseService';
import { BudgetRepository } from '../database/repositories/BudgetRepository';
import { createServiceCache } from './serviceCache';
import { budgetPeriod } from '@/utils/budgetDates';

function createBudgetDefaultService(databaseService: DatabaseServiceType) {
  const repository = new BudgetDefaultRepository(databaseService);
  const budgetRepository = new BudgetRepository(databaseService);

  const getAllDefaults = async () => {
    return await repository.findAll();
  };

  const getDefaultByCategoryId = async (categoryId: number) => {
    return await repository.findByCategoryId(categoryId);
  };

  const updateDefault = async (categoryId: number, amount: number, period: BudgetDefault['period'] = 'monthly') => {
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('请输入有效金额');
    return await repository.upsert({ categoryId, amount, period });
  };

  const deleteDefault = async (id: number) => {
    return await repository.delete(id);
  };

  const saveMonthlyDefaults = async (changes: { categoryId: number; id?: number; amount: number }[]) => {
    if (changes.some(row => !Number.isFinite(row.amount) || row.amount < 0)) throw new Error('请输入有效金额');
    if (databaseService.saveMonthlyDefaults) return databaseService.saveMonthlyDefaults(changes);
    await databaseService.transaction(async tx => {
      const defaults = new BudgetDefaultRepository(tx);
      for (const { id, categoryId, amount } of changes) {
        if (id == null) {
          if (amount > 0) await defaults.create({ categoryId, amount, period: 'monthly' });
          continue;
        }
        const saved = amount > 0
          ? await defaults.update(id, { amount, period: 'monthly' })
          : await defaults.delete(id);
        if (!saved) throw new Error('预算默认值已被删除，请刷新后重试');
      }
    });
  };

  const createMonthlyBudgetsFromDefaults = async (year: number, month: number) => {
    const defaults = await repository.findAll();
    const dates = budgetPeriod(new Date(year, month - 1, 1), 'monthly');
    const existing = await budgetRepository.findByMonth(dates.month);
    const createdCategories = new Set(existing.map(b => b.categoryId));

    const results = [];
    for (const defaultItem of defaults) {
      if (defaultItem.amount > 0 && !createdCategories.has(defaultItem.categoryId)) {
        const budgetName = defaultItem.categoryName ? `预算-${defaultItem.categoryName}` : `预算`;
        const newBudget = await budgetRepository.create({
          name: budgetName,
          description: '由默认设置创建',
          categoryId: defaultItem.categoryId,
          accountId: null,
          amount: defaultItem.amount,
          period: 'monthly',
          ...dates,
          isRegular: true,
          isBudgetExceeded: false
        });
        results.push(newBudget);
        createdCategories.add(defaultItem.categoryId);
      }
    }
    return results;
  };

  return {
    getAllDefaults,
    getDefaultByCategoryId,
    updateDefault,
    deleteDefault,
    saveMonthlyDefaults,
    createMonthlyBudgetsFromDefaults
  };
}

const budgetDefaultServiceCache = createServiceCache<
  ReturnType<typeof createBudgetDefaultService>
>();

export function useBudgetDefaultService(
  databaseService: DatabaseServiceType,
): ReturnType<typeof createBudgetDefaultService> {
  return budgetDefaultServiceCache(databaseService, () =>
    createBudgetDefaultService(databaseService),
  );
}
