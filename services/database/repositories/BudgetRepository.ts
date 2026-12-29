import { Budget, BudgetFields, BudgetQueries, BudgetRevision, BudgetWithCategory } from '../schemas/Budget';
import type { Transaction } from '../schemas/Transaction';
import { budgetDate, budgetRange } from '@/utils/budgetDates';
import { parseTransactionDate } from '@/utils/transactionDate';
import { BaseRepository } from './BaseRepository';
import { QueryExecutor } from '../types';

export type { BudgetWithCategory } from '../schemas/Budget';

type Activity = Pick<Transaction, 'budgetId' | 'date' | 'type' | 'amount'>;

export class BudgetRepository implements BaseRepository<Budget> {
  constructor(private db: QueryExecutor) {}

  getDatabase(): QueryExecutor {
    return this.db;
  }

  async findById(id: number): Promise<Budget | null> {
    const result = await this.db.executeQuery<Budget>(
      BudgetQueries.FIND_BY_ID,
      [id]
    );
    return result.rows._array[0] || null;
  }

  async findAll(): Promise<Budget[]> {
    const result = await this.db.executeQuery<Budget>(BudgetQueries.FIND_ALL);
    return result.rows._array;
  }

  async findRevisions(budgetId: number): Promise<BudgetRevision[]> {
    const result = await this.db.executeQuery<BudgetRevision>(BudgetQueries.FIND_REVISIONS, [budgetId]);
    return result.rows._array;
  }

  async create(budget: Omit<Budget, 'id' | 'createdAt' | 'updatedAt'>): Promise<Budget> {
    try {
      const insertResult = await this.db.executeQuery<Budget>(
        BudgetQueries.INSERT,
        [
          budget.name,
          budget.description ?? null,
          budget.categoryId,
          budget.accountId ?? null,
          budget.amount,
          budget.period,
          budget.startDate,
          budget.endDate,
          budget.month,
          budget.isRegular ? 1 : 0,
          budget.isBudgetExceeded ? 1 : 0
        ]
      );

      // 获取最后插入的记录的ID
      const lastInsertId = insertResult.insertId;
      if (!lastInsertId) {
        throw new Error('创建预算失败：无法获取插入的ID');
      }

      // 查询并返回插入的记录
      const createdBudget = await this.findById(lastInsertId);
      if (!createdBudget) {
        throw new Error('创建预算失败：无法获取创建的记录');
      }

      return createdBudget;
    } catch (error) {
      console.error('创建预算失败:', error);
      throw error;
    }
  }

  async update(id: number, budget: Partial<Budget>): Promise<boolean> {
    const fields = BudgetFields.UPDATABLE.filter(field => budget[field] !== undefined);
    if (!fields.length) return false;
    const values = fields.map(field =>
      field === 'isRegular' || field === 'isBudgetExceeded' ? Number(budget[field]) : budget[field]
    );
    const result = await this.db.executeQuery(BudgetQueries.generateUpdateQuery(fields), [...values, id]);
    return (result.changes ?? 0) > 0;
  }

  async hasTransactions(id: number): Promise<boolean> {
    const linked = await this.db.executeQuery(BudgetQueries.HAS_TRANSACTIONS, [id]);
    return linked.rows._array.length > 0;
  }

  async delete(id: number): Promise<boolean> {
    if (await this.hasTransactions(id)) return false;
    const result = await this.db.executeQuery<Budget>(
      BudgetQueries.DELETE,
      [id]
    );
    return (result.changes ?? 0) > 0;
  }

  async count(): Promise<number> {
    const result = await this.db.executeQuery<{count: number}>(
      BudgetQueries.COUNT_ALL
    );
    return result.rows._array[0]?.count ?? 0;
  }

  async findByCategoryId(categoryId: number): Promise<Budget[]> {
    const result = await this.db.executeQuery<Budget>(
      BudgetQueries.FIND_BY_CATEGORY_ID,
      [categoryId]
    );
    return result.rows._array;
  }

  async findByCategoryAndMonth(categoryId: number, month: string): Promise<Budget[]> {
    const result = await this.db.executeQuery<Budget>(
      BudgetQueries.FIND_BY_CATEGORY_AND_MONTH,
      [categoryId, month]
    );
    return result.rows._array;
  }

  async findByDateRange(startDate: string, endDate: string): Promise<Budget[]> {
    const result = await this.db.executeQuery<Budget>(
      BudgetQueries.FIND_BY_DATE_RANGE,
      [endDate, startDate]
    );
    return result.rows._array;
  }

  async findByPeriod(period: Budget['period']): Promise<Budget[]> {
    const result = await this.db.executeQuery<Budget>(
      BudgetQueries.FIND_BY_PERIOD,
      [period]
    );
    return result.rows._array;
  }

  async findByMonth(month: string): Promise<Budget[]> {
    const result = await this.db.executeQuery<Budget>(
      BudgetQueries.FIND_BY_MONTH,
      [month]
    );
    return result.rows._array;
  }

  async findByMonthWithCategory(month: string): Promise<BudgetWithCategory[]> {
    const result = await this.db.executeQuery<BudgetWithCategory>(
      BudgetQueries.FIND_BY_MONTH_WITH_CATEGORY,
      [month]
    );
    return this.withActivity(result.rows._array);
  }

  async getActiveBudgets(date: string): Promise<Budget[]> {
    const result = await this.db.executeQuery<Budget>(
      BudgetQueries.FIND_ACTIVE,
      [date.slice(0, 7)]
    );
    return result.rows._array;
  }

  async findAllWithCategory(): Promise<BudgetWithCategory[]> {
    const result = await this.db.executeQuery<BudgetWithCategory>(
      BudgetQueries.FIND_ALL_WITH_CATEGORY
    );
    return this.withActivity(result.rows._array);
  }

  async findByIdWithCategory(id: number): Promise<BudgetWithCategory | null> {
    const result = await this.db.executeQuery<BudgetWithCategory>(
      BudgetQueries.FIND_BY_ID_WITH_CATEGORY,
      [id]
    );
    const budget = result.rows._array.find(row => row.id === id);
    if (!budget) return null;
    return (await this.withActivity([budget]))[0];
  }

  private async withActivity(rows: BudgetWithCategory[]): Promise<BudgetWithCategory[]> {
    if (!rows.length) return [];
    const budgets = rows.map(row => ({
      ...row,
      categoryName: row.categoryName || '未分类',
      categoryIcon: row.categoryIcon || '',
      categoryType: row.categoryType || 'expense',
      spent: 0,
    }));
    const byId = new Map(budgets.map(b => [b.id, { budget: b, ...budgetRange(b) }]));
    // Fetch a single bounded batch. Pad both ends for UTC timestamps stored
    // alongside local spreadsheet dates, then compare exact local days.
    let first = '9999-12-31';
    let last = '0000-01-01';
    for (const { startDate, endDate } of byId.values()) {
      if (startDate < first) first = startDate;
      if (endDate > last) last = endDate;
    }
    const from = parseTransactionDate(first);
    const until = parseTransactionDate(last);
    from.setDate(from.getDate() - 1);
    until.setDate(until.getDate() + 2);
    const activity = await this.db.executeQuery<Activity>(BudgetQueries.FIND_ACTIVITY, [budgetDate(from), budgetDate(until)]);
    for (const tx of activity.rows._array) {
      const target = tx.budgetId == null ? null : byId.get(tx.budgetId);
      if (!target || tx.type !== target.budget.categoryType) continue;
      const day = budgetDate(parseTransactionDate(tx.date));
      if (day >= target.startDate && day <= target.endDate) {
        target.budget.spent += Math.round(tx.amount * 100);
      }
    }
    for (const budget of budgets) {
      budget.spent /= 100;
      budget.isBudgetExceeded = budget.categoryType === 'expense' && budget.spent > budget.amount;
    }
    return budgets;
  }
}
