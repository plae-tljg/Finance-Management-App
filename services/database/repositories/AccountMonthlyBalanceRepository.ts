import { AccountMonthlyBalance, AccountMonthlyBalanceQueries } from '../schemas/AccountMonthlyBalance';
import { BaseRepository } from './BaseRepository';
import { QueryExecutor } from '../types';

function fromRow(balance: AccountMonthlyBalance): AccountMonthlyBalance {
  return {
    ...balance,
    openingConfirmed: Boolean(balance.openingConfirmed ?? true),
    closingConfirmed: Boolean(balance.closingConfirmed ?? true),
  };
}

export class AccountMonthlyBalanceRepository implements BaseRepository<AccountMonthlyBalance> {
  constructor(private db: QueryExecutor) {}

  getDatabase(): QueryExecutor {
    return this.db;
  }

  async findById(id: number): Promise<AccountMonthlyBalance | null> {
    const result = await this.db.executeQuery<AccountMonthlyBalance>(
      AccountMonthlyBalanceQueries.FIND_BY_ID,
      [id]
    );
    const row = result.rows._array[0];
    return row ? fromRow(row) : null;
  }

  async findAll(): Promise<AccountMonthlyBalance[]> {
    const result = await this.db.executeQuery<AccountMonthlyBalance>(
      AccountMonthlyBalanceQueries.FIND_ALL
    );
    return result.rows._array.map(fromRow);
  }

  async create(balance: Omit<AccountMonthlyBalance, 'id' | 'createdAt' | 'updatedAt'>): Promise<AccountMonthlyBalance> {
    const { accountId, year, month, openingBalance, closingBalance, openingConfirmed, closingConfirmed } = balance;
    await this.upsert(
      accountId, year, month, openingBalance, closingBalance, openingConfirmed, closingConfirmed,
    );
    const saved = await this.findByAccountYearMonth(accountId, year, month);
    if (!saved) throw new Error('读取已保存的月度余额失败');
    return saved;
  }

  async update(id: number, balance: Partial<AccountMonthlyBalance>): Promise<boolean> {
    const result = await this.db.executeQuery<AccountMonthlyBalance>(
      AccountMonthlyBalanceQueries.UPDATE,
      [
        balance.openingBalance ?? null,
        balance.closingBalance ?? null,
        balance.openingConfirmed == null ? null : Number(balance.openingConfirmed),
        balance.closingConfirmed == null ? null : Number(balance.closingConfirmed),
        id,
      ]
    );
    return (result.changes ?? 0) > 0;
  }

  async delete(id: number): Promise<boolean> {
    const result = await this.db.executeQuery<AccountMonthlyBalance>(
      AccountMonthlyBalanceQueries.DELETE,
      [id]
    );
    return (result.changes ?? 0) > 0;
  }

  async count(): Promise<number> {
    const result = await this.db.executeQuery<{ count: number }>(
      AccountMonthlyBalanceQueries.COUNT_ALL
    );
    return result.rows._array[0]?.count ?? 0;
  }

  async findByAccountYearMonth(accountId: number, year: number, month: number): Promise<AccountMonthlyBalance | null> {
    const result = await this.db.executeQuery<AccountMonthlyBalance>(
      AccountMonthlyBalanceQueries.FIND_BY_ACCOUNT_YEAR_MONTH,
      [accountId, year, month]
    );
    const row = result.rows._array[0];
    return row ? fromRow(row) : null;
  }

  async findByAccount(accountId: number): Promise<AccountMonthlyBalance[]> {
    const result = await this.db.executeQuery<AccountMonthlyBalance>(
      AccountMonthlyBalanceQueries.FIND_BY_ACCOUNT,
      [accountId]
    );
    return result.rows._array.map(fromRow);
  }

  async findByYearMonth(year: number, month: number): Promise<AccountMonthlyBalance[]> {
    const result = await this.db.executeQuery<AccountMonthlyBalance>(
      AccountMonthlyBalanceQueries.FIND_BY_YEAR_MONTH,
      [year, month]
    );
    return result.rows._array.map(fromRow);
  }

  async findByYear(year: number): Promise<AccountMonthlyBalance[]> {
    const result = await this.db.executeQuery<AccountMonthlyBalance>(
      AccountMonthlyBalanceQueries.FIND_BY_YEAR,
      [year]
    );
    return result.rows._array.map(fromRow);
  }

  async upsert(
    accountId: number, year: number, month: number, opening: number, closing: number,
    openingConfirmed = true, closingConfirmed = true,
  ): Promise<void> {
    await this.db.executeQuery(
      AccountMonthlyBalanceQueries.INSERT,
      [accountId, year, month, opening, closing, Number(openingConfirmed), Number(closingConfirmed)]
    );
  }

  async insertIfMissing(
    accountId: number, year: number, month: number, opening: number, closing: number,
    openingConfirmed: boolean, closingConfirmed: boolean,
  ): Promise<boolean> {
    const result = await this.db.executeQuery(
      AccountMonthlyBalanceQueries.INSERT_IF_MISSING,
      [accountId, year, month, opening, closing, Number(openingConfirmed), Number(closingConfirmed)],
    );
    return (result.changes ?? 0) > 0;
  }
}
