import { AccountMonthlyBalanceRepository } from '../database/repositories/AccountMonthlyBalanceRepository';
import { AccountRepository } from '../database/repositories/AccountRepository';
import { isTrackedAccount } from '../database/schemas/Account';
import { DatabaseServiceType } from '../database/DatabaseService';
import type { AccountMonthlyBalance } from '../database/schemas/AccountMonthlyBalance';
import { createServiceCache } from './serviceCache';
import { confirmedOpening, confirmedClosing } from './reconciliation';

import type { BalanceEdit } from '../database/types';
export type { BalanceEdit } from '../database/types';

function createAccountMonthlyBalanceService(databaseService: DatabaseServiceType) {
  const repository = new AccountMonthlyBalanceRepository(databaseService);
  const accountRepository = new AccountRepository(databaseService);

  const getAccountBalance = async (
    accountId: number,
    year: number,
    month: number
  ): Promise<AccountMonthlyBalance | null> => {
    return await repository.findByAccountYearMonth(accountId, year, month);
  };

  const getAccountBalancesByAccount = async (accountId: number): Promise<AccountMonthlyBalance[]> => {
    return await repository.findByAccount(accountId);
  };

  const getAllAccountBalances = async (): Promise<AccountMonthlyBalance[]> => {
    return await repository.findAll();
  };

  const getAccountBalancesByMonth = async (year: number, month: number): Promise<AccountMonthlyBalance[]> => {
    return await repository.findByYearMonth(year, month);
  };

  const getAccountBalancesByYear = async (year: number): Promise<AccountMonthlyBalance[]> => {
    return await repository.findByYear(year);
  };

  /**
   * Balances recorded for the month right before the given one. Used to seed
   * a new month: only confirmed closing amounts may be suggested.
   */
  const getPreviousMonthBalances = async (
    year: number,
    month: number,
  ): Promise<AccountMonthlyBalance[]> => {
    const previousMonth = month === 1 ? 12 : month - 1;
    const previousYear = month === 1 ? year - 1 : year;
    return await repository.findByYearMonth(previousYear, previousMonth);
  };

  const updateAccountBalance = async (
    id: number,
    balance: Partial<AccountMonthlyBalance>
  ): Promise<boolean> => {
    return await repository.update(id, balance);
  };

  const upsertAccountBalance = async (
    accountId: number,
    year: number,
    month: number,
    opening: number,
    closing: number,
    openingConfirmed = true,
    closingConfirmed = true,
  ): Promise<void> => {
    await repository.upsert(accountId, year, month, opening, closing, openingConfirmed, closingConfirmed);
  };

  const deleteAccountBalance = async (id: number): Promise<boolean> => {
    return await repository.delete(id);
  };

  const saveBalanceEdits = async (year: number, month: number, edits: BalanceEdit[]) => {
    for (const { opening, closing } of edits) {
      if ([opening, closing].some(value => value != null && !Number.isFinite(value))) {
        throw new Error('余额格式不正确');
      }
    }
    if (databaseService.saveBalanceEdits) return databaseService.saveBalanceEdits(year, month, edits);
    await databaseService.transaction(async db => {
      const balances = new AccountMonthlyBalanceRepository(db);
      const accounts = await new AccountRepository(db).findActive();
      const tracked = new Set(accounts.filter(isTrackedAccount).map(account => account.id));
      const current = await balances.findByYearMonth(year, month);
      const byAccount = new Map(current.map(row => [row.accountId, row]));
      for (const { accountId, opening, closing } of edits) {
        if (opening === undefined && closing === undefined) continue;
        if (!tracked.has(accountId)) throw new Error('账户已停止对账，请刷新后重试');
        const existing = byAccount.get(accountId);
        const saved = existing
          ? await balances.update(existing.id, {
              openingBalance: opening === undefined ? undefined : opening ?? 0,
              openingConfirmed: opening === undefined ? undefined : opening != null,
              closingBalance: closing === undefined ? undefined : closing ?? 0,
              closingConfirmed: closing === undefined ? undefined : closing != null,
            })
          : await balances.insertIfMissing(
              accountId, year, month, opening ?? 0, closing ?? 0, opening != null, closing != null,
            );
        if (!saved) throw new Error('余额记录已变更，请刷新后重试');
      }
    });
  };

  const getTotalBalanceByAccount = async (accountId: number): Promise<number> => {
    const balances = await repository.findByAccount(accountId);
    return balances.reduce((sum, b) => sum + (confirmedOpening(b) ?? 0), 0);
  };

  const totals = async (balances: AccountMonthlyBalance[]) => {
    const accounts = await accountRepository.findActive();
    const tracked = new Set(accounts.filter(isTrackedAccount).map(a => a.id));
    let opening = 0, closing = 0;
    for (const row of balances) {
      if (!tracked.has(row.accountId)) continue;
      opening += Math.round((confirmedOpening(row) ?? 0) * 100);
      closing += Math.round((confirmedClosing(row) ?? 0) * 100);
    }
    return { openingBalance: opening / 100, closingBalance: closing / 100 };
  };

  const getMonthlyTotalBalances = async (year: number, month: number) =>
    totals(await repository.findByYearMonth(year, month));

  const getYearlyTotalBalances = async (year: number) =>
    totals(await repository.findByYear(year));

  return {
    getAccountBalance,
    getAccountBalancesByAccount,
    getAllAccountBalances,
    getAccountBalancesByMonth,
    getAccountBalancesByYear,
    getPreviousMonthBalances,
    updateAccountBalance,
    upsertAccountBalance,
    saveBalanceEdits,
    deleteAccountBalance,
    getTotalBalanceByAccount,
    getMonthlyTotalBalances,
    getYearlyTotalBalances
  };
}

const accountMonthlyBalanceServiceCache = createServiceCache<
  ReturnType<typeof createAccountMonthlyBalanceService>
>();

export function useAccountMonthlyBalanceService(
  databaseService: DatabaseServiceType,
): ReturnType<typeof createAccountMonthlyBalanceService> {
  return accountMonthlyBalanceServiceCache(databaseService, () =>
    createAccountMonthlyBalanceService(databaseService),
  );
}
