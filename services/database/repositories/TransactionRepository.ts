import { Transaction, TransactionFields, TransactionQueries } from '../schemas/Transaction';
import { BaseRepository } from './BaseRepository';
import { QueryExecutor } from '../types';

export interface TransactionWithCategory extends Transaction {
  categoryName: string;
  categoryIcon: string;
  budgetName?: string;
  accountName?: string;
  accountIcon?: string;
  accountColor?: string;
}

export interface CategorySummary {
  categoryId: number;
  categoryName: string;
  total: number;
  count: number;
}

export interface BudgetSummary {
  budgetId: number;
  budgetName: string;
  totalSpent: number;
  budgetAmount: number;
  isExceeded: number;
}

export interface AccountSummary {
  accountId: number;
  accountName: string;
  accountIcon: string;
  accountColor: string;
  totalIncome: number;
  totalExpense: number;
  transactionCount: number;
}

export class TransactionRepository implements BaseRepository<Transaction> {
  constructor(private db: QueryExecutor) {}

  async create(data: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>): Promise<Transaction> {
    const result = await this.db.executeQuery<Transaction>(
      TransactionQueries.INSERT,
      [
        data.name,
        data.description ?? null,
        data.amount,
        data.categoryId,
        data.budgetId,
        data.accountId,
        data.date,
        data.type,
        data.toAccountId ?? null,
        data.fee ?? 0,
        data.paymentMethod ?? null,
        data.source ?? 'manual',
        data.externalId ?? null,
        data.batchId ?? null
      ]
    );

    return {
      ...data,
      id: result.insertId!,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  async findAll(): Promise<Transaction[]> {
    const result = await this.db.executeQuery<Transaction>(
      TransactionQueries.FIND_ALL
    );
    return result.rows._array;
  }

  async findRecent(limit: number): Promise<TransactionWithCategory[]> {
    const result = await this.db.executeQuery<TransactionWithCategory>(
      `${TransactionQueries.FIND_ALL_WITH_CATEGORY.trim()}, t.id DESC LIMIT ?`, [limit]
    );
    return result.rows._array;
  }

  async findAllWithCategory(): Promise<TransactionWithCategory[]> {
    try {
      console.log('开始获取交易记录...');
      const result = await this.db.executeQuery<TransactionWithCategory>(
        TransactionQueries.FIND_ALL_WITH_CATEGORY
      );
      console.log('获取到的交易记录数量:', result.rows._array.length);
      return result.rows._array;
    } catch (error) {
      console.error('获取交易记录失败:', error);
      return [];
    }
  }

  async findById(id: number): Promise<Transaction | null> {
    const result = await this.db.executeQuery<Transaction>(
      TransactionQueries.FIND_BY_ID,
      [id]
    );
    return result.rows._array[0] || null;
  }

  async findByIdWithCategory(id: number): Promise<TransactionWithCategory | null> {
    const result = await this.db.executeQuery<TransactionWithCategory>(
      TransactionQueries.FIND_BY_ID_WITH_CATEGORY,
      [id]
    );
    return result.rows._array[0] || null;
  }

  async update(id: number, data: Partial<Transaction>): Promise<boolean> {
    // Omitted fields stay untouched. Explicit null clears the optional note.
    const fields = TransactionFields.UPDATABLE.filter(field => data[field] !== undefined);
    if (!fields.length) return false;
    const result = await this.db.executeQuery(
      TransactionQueries.generateUpdateQuery(fields),
      [...fields.map(field => data[field]), id]
    );
    return (result.changes ?? 0) > 0;
  }

  async delete(id: number): Promise<boolean> {
    const result = await this.db.executeQuery(
      TransactionQueries.DELETE,
      [id]
    );
    return (result.changes ?? 0) > 0;
  }

  async count(): Promise<number> {
    const result = await this.db.executeQuery<{count: number}>(
      TransactionQueries.COUNT_ALL
    );
    return result.rows._array[0]?.count ?? 0;
  }

  async findByCategoryId(categoryId: number): Promise<Transaction[]> {
    const result = await this.db.executeQuery<Transaction>(
      TransactionQueries.FIND_BY_CATEGORY_ID,
      [categoryId]
    );
    return result.rows._array;
  }

  async findByBudgetId(budgetId: number): Promise<Transaction[]> {
    const result = await this.db.executeQuery<Transaction>(
      TransactionQueries.FIND_BY_BUDGET_ID,
      [budgetId]
    );
    return result.rows._array;
  }

  async findByDateRange(startDate: string, endDate: string): Promise<Transaction[]> {
    const result = await this.db.executeQuery<Transaction>(
      TransactionQueries.FIND_BY_DATE_RANGE,
      [startDate, endDate]
    );
    return result.rows._array;
  }

  async findByDateRangeWithCategory(startDate: string, endDate: string): Promise<TransactionWithCategory[]> {
    const result = await this.db.executeQuery<TransactionWithCategory>(
      TransactionQueries.FIND_BY_DATE_RANGE_WITH_CATEGORY,
      [startDate, endDate]
    );
    return result.rows._array;
  }

  async getTotalIncome(): Promise<number> {
    const result = await this.db.executeQuery<{total: number}>(
      TransactionQueries.GET_TOTAL_BY_TYPE,
      ['income', 'income']
    );
    return result.rows._array[0]?.total ?? 0;
  }

  async getTotalExpense(): Promise<number> {
    const result = await this.db.executeQuery<{total: number}>(
      TransactionQueries.GET_TOTAL_BY_TYPE,
      ['expense', 'expense']
    );
    return result.rows._array[0]?.total ?? 0;
  }

  async getSummaryByCategory(startDate: string, endDate: string): Promise<CategorySummary[]> {
    const result = await this.db.executeQuery<CategorySummary>(
      TransactionQueries.GET_SUMMARY_BY_CATEGORY,
      [startDate, endDate]
    );
    return result.rows._array;
  }

  async getSummaryByBudget(startDate: string, endDate: string): Promise<BudgetSummary[]> {
    const result = await this.db.executeQuery<BudgetSummary>(
      TransactionQueries.GET_SUMMARY_BY_BUDGET,
      [startDate, endDate]
    );
    return result.rows._array;
  }

  async findByAccountId(accountId: number): Promise<Transaction[]> {
    const result = await this.db.executeQuery<Transaction>(
      TransactionQueries.FIND_BY_ACCOUNT_ID,
      [accountId, accountId]
    );
    return result.rows._array;
  }

  async getTotalByAccount(accountId: number, type: 'income' | 'expense'): Promise<number> {
    const result = await this.db.executeQuery<{total: number}>(
      TransactionQueries.GET_TOTAL_BY_ACCOUNT,
      [accountId, type, type]
    );
    return result.rows._array[0]?.total ?? 0;
  }

  async getSummaryByAccount(startDate: string, endDate: string): Promise<AccountSummary[]> {
    const result = await this.db.executeQuery<AccountSummary>(
      TransactionQueries.GET_SUMMARY_BY_ACCOUNT,
      [startDate, endDate]
    );
    return result.rows._array;
  }
}
