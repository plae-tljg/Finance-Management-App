import { calculateReconciliation, unknownFunding } from '@/services/business/reconciliation';
import { previewBalance } from '@/components/accounts/balanceDraft';
import { useAccountMonthlyBalanceService } from '@/services/business/AccountMonthlyBalanceService';
import { AccountMonthlyBalanceRepository } from '@/services/database/repositories/AccountMonthlyBalanceRepository';
import { AccountRepository } from '@/services/database/repositories/AccountRepository';
import { DEFAULT_ACCOUNTS, type Account } from '@/services/database/schemas/Account';
import type { AccountMonthlyBalance } from '@/services/database/schemas/AccountMonthlyBalance';
import type { Transaction } from '@/services/database/schemas/Transaction';
import type { DatabaseServiceType } from '@/services/database/DatabaseService';
import { WebDatabase } from '@/services/database/web/WebDatabase';
import type { ApiClient } from '@/web/api/ApiClient';
import { AccountMonthlyBalancesApi } from '@/web/api/endpoints';

jest.mock('@/web/api/ApiClient', () => ({ getApiClient: () => ({}) }));

const bank: Account = { ...DEFAULT_ACCOUNTS[1], id: 1, createdAt: '', updatedAt: '', balance: 700 };
const wallet: Account = { ...bank, id: 2, type: 'digital_wallet', trackingEnabled: true };
const cash: Account = { ...bank, id: 3, type: 'cash', trackingEnabled: false };
const balance: AccountMonthlyBalance = {
  id: 51, accountId: 1, year: 2026, month: 10, openingBalance: 100, closingBalance: 120,
  createdAt: '', updatedAt: '',
};

function entry(type: Transaction['type'], amount: number, accountId: number | null, toAccountId?: number, fee?: number): Transaction {
  return {
    type, amount, accountId, toAccountId, fee, id: 1, date: '2026-10-01',
    name: '交易', categoryId: null, budgetId: null, description: null, createdAt: '', updatedAt: '',
  };
}

it('reconciles direct flows, both sides of transfers and source fees to the cent', () => {
  const entries = [
    entry('income', 60.1, 1), entry('expense', 15.2, 1),
    entry('transfer', 25, 1, 2, 0.3), entry('transfer', 5, 3, 2),
    entry('expense', 10, 3), entry('income', 1, null),
  ];
  const result = calculateReconciliation([bank, wallet, cash], [
    balance,
    { ...balance, accountId: 2, openingBalance: 0, closingBalance: 26 },
    { ...balance, accountId: 3 },
  ], entries);
  expect(result).toEqual([
    { accountId: 1, opening: 100, closing: 120, change: 19.6, expected: 119.6, difference: 0.4 },
    { accountId: 2, opening: 0, closing: 26, change: 30, expected: 30, difference: -4 },
  ]);
  expect(unknownFunding([bank, wallet, cash], entries)).toEqual([entries[5]]);
});

it('keeps unknown amounts separate from confirmed zero and excludes inactive accounts', () => {
  const accounts = [
    { ...bank, trackingEnabled: undefined }, wallet, cash,
    { ...bank, id: 4, isActive: false }, { ...bank, id: 5, trackingEnabled: false },
  ];
  const rows = [
    { ...balance, openingConfirmed: false, closingConfirmed: true, closingBalance: 0 },
    { ...balance, accountId: 2, closingConfirmed: false },
  ];
  expect(calculateReconciliation(accounts, rows, [entry('expense', 3, 1)])).toEqual([
    { accountId: 1, opening: null, closing: 0, change: -3, expected: null, difference: null },
    { accountId: 2, opening: 100, closing: null, change: 0, expected: 100, difference: null },
  ]);
  expect(calculateReconciliation([bank], [], [])[0]).toMatchObject({
    opening: null, closing: null, expected: null, difference: null,
  });
});

it('flags missing or deleted accounts separately and retains known transfer legs', () => {
  const entries = [entry('expense', 20, 99), entry('transfer', 3, 1, 99), entry('transfer', 6, null, 1)];
  expect(unknownFunding([bank], entries)).toEqual(entries);
  expect(calculateReconciliation([bank], [], entries)[0].change).toBe(3);
});

it('previews changes immediately, distinguishes clearing from zero and blocks invalid amounts', () => {
  const [saved] = calculateReconciliation([bank], [balance], []);
  expect(previewBalance(saved, { opening: '' })).toMatchObject({
    dirty: true, edit: { opening: null }, expected: null, difference: null,
  });
  expect(previewBalance(saved, { opening: '0', closing: '0.00' })).toMatchObject({
    dirty: true, edit: { opening: 0, closing: 0 }, expected: 0, difference: 0,
  });
  expect(previewBalance(saved, { closing: '-.50' }).edit).toEqual({ accountId: 1, closing: -0.5 });
  for (const input of ['-', '1.5.2', '2.345', '21元', '1e5']) {
    expect(previewBalance(saved, { opening: input }).invalid).toBe(true);
  }
  const [unconfirmed] = calculateReconciliation([bank], [{ ...balance, openingConfirmed: false }], []);
  expect(previewBalance(unconfirmed)).toMatchObject({ openingText: '', closingText: '120', dirty: false });
});

function database() {
  const executeQuery = jest.fn();
  const db = { executeQuery, transaction: (callback: (db: unknown) => unknown) => callback(db) };
  return { db: db as unknown as DatabaseServiceType, executeQuery };
}

it('converts SQLite integer flags and applies account type defaults only when no choice was made', async () => {
  const { db, executeQuery } = database();
  const accounts = new AccountRepository(db);
  executeQuery.mockResolvedValue({ changes: 1, insertId: 3 });
  await accounts.create({ ...DEFAULT_ACCOUNTS[1], trackingEnabled: undefined });
  await accounts.create({ ...DEFAULT_ACCOUNTS[0], trackingEnabled: undefined });
  await accounts.create({ ...DEFAULT_ACCOUNTS[1], trackingEnabled: false });
  expect(executeQuery.mock.calls.map(call => call[1][7])).toEqual([1, 0, 0]);
  await accounts.update(3, { trackingEnabled: false });
  expect(executeQuery).toHaveBeenLastCalledWith(expect.stringContaining('trackingEnabled = ?'), [0, 3]);
  executeQuery.mockResolvedValueOnce({ rows: { _array: [{ ...bank, isActive: 1, trackingEnabled: 0 }] } });
  expect((await accounts.findAll())[0]).toMatchObject({ isActive: true, trackingEnabled: false });
});

it('writes explicit confirmation flags, and updates only the side that changed', async () => {
  const { db, executeQuery } = database();
  const service = useAccountMonthlyBalanceService(db);
  executeQuery.mockResolvedValueOnce({ rows: { _array: [bank, wallet] } })
    .mockResolvedValueOnce({ rows: { _array: [balance] } })
    .mockResolvedValue({ changes: 1 });
  await service.saveBalanceEdits(2026, 10, [
    { accountId: 1, closing: null },
    { accountId: 2, opening: 0 },
  ]);
  expect(executeQuery.mock.calls[2][1]).toEqual([null, 0, null, 0, 51]);
  expect(executeQuery.mock.calls[3][1]).toEqual([2, 2026, 10, 0, 0, 1, 0]);
  await service.upsertAccountBalance(1, 2026, 10, 100, 0, false, false);
  expect(executeQuery).toHaveBeenLastCalledWith(expect.stringContaining('openingConfirmed'), [1, 2026, 10, 100, 0, 0, 0]);
  executeQuery.mockResolvedValueOnce({ rows: { _array: [{ ...balance, openingConfirmed: 0, closingConfirmed: 1 }] } });
  expect(await new AccountMonthlyBalanceRepository(db).findById(51)).toMatchObject({
    openingConfirmed: false, closingConfirmed: true,
  });
});

it('protects history after tracking is disabled and excludes suggestions from totals', async () => {
  const { db, executeQuery } = database();
  const service = useAccountMonthlyBalanceService(db);
  executeQuery.mockImplementation(async (sql: string) => ({
    rows: { _array: sql.includes('FROM accounts') ? [bank, cash] : [
      { ...balance, openingConfirmed: 0 }, { ...balance, accountId: cash.id },
    ] },
  }));
  expect(await service.getMonthlyTotalBalances(2026, 10)).toEqual({ openingBalance: 0, closingBalance: 120 });
  await expect(service.saveBalanceEdits(2026, 10, [{ accountId: cash.id, opening: 50 }])).rejects.toThrow('停止对账');
  expect(executeQuery.mock.calls.every(([sql]) => sql.trim().startsWith('SELECT'))).toBe(true);
});

it('preserves zero flags and insert-only semantics through the Web Mode SQL adapter', async () => {
  const client = {
    post: jest.fn().mockResolvedValue({ ignored: true }),
    put: jest.fn().mockResolvedValue({ id: 51 }),
  };
  const repo = new AccountMonthlyBalanceRepository(new WebDatabase(client as unknown as ApiClient));
  expect(await repo.insertIfMissing(1, 2026, 10, 95, 0, false, false)).toBe(false);
  expect(client.post).toHaveBeenCalledWith('/api/account-monthly-balances', {
    accountId: 1, year: 2026, month: 10, openingBalance: 95, closingBalance: 0,
    openingConfirmed: 0, closingConfirmed: 0, onlyIfMissing: true,
  });
  await repo.update(51, { closingBalance: 0, closingConfirmed: true });
  expect(client.put).toHaveBeenCalledWith('/api/account-monthly-balances/51', {
    closingBalance: 0, closingConfirmed: 1,
  });
  const upsert = jest.spyOn(AccountMonthlyBalancesApi, 'upsert').mockResolvedValue(balance);
  try {
    await repo.upsert(1, 2026, 10, 0, 0, true, false);
    expect(upsert).toHaveBeenCalledWith({
      accountId: 1, year: 2026, month: 10, openingBalance: 0, closingBalance: 0,
      openingConfirmed: 1, closingConfirmed: 0,
    });
  } finally {
    upsert.mockRestore();
  }
});
