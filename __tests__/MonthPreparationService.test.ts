/**
 * The "准备本月" (prepare this month) flow is the feature that removes the
 * monthly manual ritual:
 *   - budgets are created from the saved per-category defaults, falling back
 *     to last month's amount when a category has no default;
 *   - tracked accounts may receive a suggestion based on a confirmed close.
 *
 * It has to be idempotent — running it twice must not duplicate anything.
 */
const mockBudgetRepo = {
  findByMonth: jest.fn(),
  create: jest.fn(),
};

const mockBudgetDefaultRepo = {
  findAll: jest.fn(),
};

const mockAccountRepo = {
  findActive: jest.fn(),
};

const mockBalanceRepo = {
  findByYearMonth: jest.fn(),
  insertIfMissing: jest.fn(),
};

jest.mock('@/services/database/repositories/BudgetRepository', () => ({
  BudgetRepository: jest.fn(() => mockBudgetRepo),
}));
jest.mock('@/services/database/repositories/BudgetDefaultRepository', () => ({
  BudgetDefaultRepository: jest.fn(() => mockBudgetDefaultRepo),
}));
jest.mock('@/services/database/repositories/AccountRepository', () => ({
  AccountRepository: jest.fn(() => mockAccountRepo),
}));
jest.mock(
  '@/services/database/repositories/AccountMonthlyBalanceRepository',
  () => ({
    AccountMonthlyBalanceRepository: jest.fn(() => mockBalanceRepo),
  }),
);

import { useMonthPreparationService as getMonthPreparationService } from '@/services/business/MonthPreparationService';

const fakeDb = { executeQuery: jest.fn() } as any;

function service() {
  return getMonthPreparationService(fakeDb);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockBudgetRepo.findByMonth.mockResolvedValue([]);
  mockBudgetDefaultRepo.findAll.mockResolvedValue([]);
  mockAccountRepo.findActive.mockResolvedValue([]);
  mockBalanceRepo.findByYearMonth.mockResolvedValue([]);
  mockBalanceRepo.insertIfMissing.mockResolvedValue(true);
  mockBudgetRepo.create.mockResolvedValue({});
});

describe('MonthPreparationService.carryOverBudgets', () => {
  it('creates budgets from the saved defaults', async () => {
    mockBudgetDefaultRepo.findAll.mockResolvedValue([
      { categoryId: 1, amount: 800, categoryName: '餐饮' },
      { categoryId: 2, amount: 300, categoryName: '交通' },
    ]);

    const created = await service().carryOverBudgets(2026, 12);

    expect(created).toBe(2);
    expect(mockBudgetRepo.create).toHaveBeenCalledTimes(2);
    expect(mockBudgetRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        categoryId: 1,
        amount: 800,
        month: '2026-12',
        period: 'monthly',
      }),
    );
  });

  it('falls back to last month amount for categories without a default', async () => {
    mockBudgetRepo.findByMonth.mockImplementation(async (month: string) =>
      month === '2026-11'
        ? [{ categoryId: 9, amount: 150, name: '预算-娱乐' }]
        : [],
    );

    const created = await service().carryOverBudgets(2026, 12);

    expect(created).toBe(1);
    expect(mockBudgetRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: 9, amount: 150 }),
    );
  });

  it('does not touch categories that already have a budget this month', async () => {
    mockBudgetDefaultRepo.findAll.mockResolvedValue([
      { categoryId: 1, amount: 800, categoryName: '餐饮' },
    ]);
    mockBudgetRepo.findByMonth.mockImplementation(async (month: string) =>
      month === '2026-12' ? [{ categoryId: 1, amount: 999 }] : [],
    );

    const created = await service().carryOverBudgets(2026, 12);

    expect(created).toBe(0);
    expect(mockBudgetRepo.create).not.toHaveBeenCalled();
  });
});

describe('MonthPreparationService.carryOverBalances', () => {
  it('suggests a legacy closing amount without confirming either balance', async () => {
    mockAccountRepo.findActive.mockResolvedValue([
      { id: 1, type: 'bank', balance: 500 },
    ]);
    mockBalanceRepo.findByYearMonth.mockImplementation(
      async (year: number, month: number) =>
        year === 2026 && month === 11
          ? [{ accountId: 1, year: 2026, month: 11, openingBalance: 100, closingBalance: 250 }]
          : [],
    );

    const created = await service().carryOverBalances(2026, 12);

    expect(created).toBe(1);
    expect(mockBalanceRepo.insertIfMissing).toHaveBeenCalledWith(1, 2026, 12, 250, 0, false, false);
  });

  it('uses a confirmed zero across New Year and skips untracked or unconfirmed rows', async () => {
    mockAccountRepo.findActive.mockResolvedValue([
      { id: 1, type: 'cash', trackingEnabled: true, balance: 500 },
      { id: 2, type: 'bank', trackingEnabled: false },
      { id: 3, type: 'bank' },
      { id: 4, type: 'cash' },
      { id: 5, type: 'bank', isActive: false },
    ]);
    mockBalanceRepo.findByYearMonth.mockImplementation(
      async (y: number, m: number) =>
        y === 2026 && m === 12
          ? [
              { accountId: 1, closingBalance: 0, closingConfirmed: true },
              { accountId: 2, closingBalance: 5 },
              { accountId: 3, closingBalance: 99, closingConfirmed: false },
              { accountId: 4, closingBalance: 7 },
              { accountId: 5, closingBalance: 8 },
            ]
          : [],
    );

    const result = await service().prepareMonth(2027, 1);

    expect(result).toMatchObject({ balancesCreated: 1, accountsSkipped: 1 });
    expect(mockBalanceRepo.insertIfMissing).toHaveBeenCalledTimes(1);
    expect(mockBalanceRepo.insertIfMissing).toHaveBeenCalledWith(1, 2027, 1, 0, 0, false, false);
  });

  it('never infers an opening from the old account balance', async () => {
    mockAccountRepo.findActive.mockResolvedValue([
      { id: 1, type: 'bank', balance: 500 },
    ]);

    const created = await service().carryOverBalances(2030, 1);

    expect(created).toBe(0);
    expect(mockBalanceRepo.insertIfMissing).not.toHaveBeenCalled();
  });

  it('skips accounts that already have a row for this month', async () => {
    mockAccountRepo.findActive.mockResolvedValue([
      { id: 1, type: 'bank', balance: 500 },
    ]);
    mockBalanceRepo.findByYearMonth.mockImplementation(
      async (year: number, month: number) =>
        year === 2026 && month === 12
          ? [{ accountId: 1, year: 2026, month: 12, openingBalance: 5, closingBalance: 5 }]
          : [{ accountId: 1, closingBalance: 90 }],
    );

    const created = await service().carryOverBalances(2026, 12);

    expect(created).toBe(0);
    expect(mockBalanceRepo.insertIfMissing).not.toHaveBeenCalled();
  });
});

describe('MonthPreparationService.getStatus', () => {
  it('reports a month with nothing set up as incomplete', async () => {
    mockBudgetDefaultRepo.findAll.mockResolvedValue([
      { categoryId: 1, amount: 800, categoryName: '餐饮' },
    ]);
    mockAccountRepo.findActive.mockResolvedValue([
      { id: 1, type: 'bank', balance: 0 },
    ]);

    const status = await service().getStatus(2026, 12);

    expect(status.budgetCount).toBe(0);
    expect(status.expectedBudgetCount).toBe(1);
    expect(status.missingBudgets).toBe(true);
    expect(status.missingBalances).toBe(true);
    expect(status.isComplete).toBe(false);
  });

  it('counts a confirmed zero opening even when the closing balance is unknown', async () => {
    mockBudgetDefaultRepo.findAll.mockResolvedValue([
      { categoryId: 1, amount: 800, categoryName: '餐饮' },
    ]);
    mockBudgetRepo.findByMonth.mockImplementation(async (month: string) =>
      month === '2026-12' ? [{ categoryId: 1, amount: 800 }] : [],
    );
    mockAccountRepo.findActive.mockResolvedValue([
      { id: 1, type: 'cash', trackingEnabled: true },
    ]);
    mockBalanceRepo.findByYearMonth.mockImplementation(
      async (year: number, month: number) =>
        year === 2026 && month === 12
          ? [{ accountId: 1, openingBalance: 0, openingConfirmed: true, closingConfirmed: false }]
          : [],
    );

    const status = await service().getStatus(2026, 12);

    expect(status.isComplete).toBe(true);
    expect(status.missingBudgets).toBe(false);
    expect(status.missingBalances).toBe(false);
  });

  it('only asks for confirmation on tracked accounts and ignores suggested amounts', async () => {
    mockAccountRepo.findActive.mockResolvedValue([
      { id: 1, type: 'cash', balance: 0 },
      { id: 2, type: 'bank', balance: 0 },
    ]);
    mockBalanceRepo.findByYearMonth.mockResolvedValue([
      { accountId: 1, openingBalance: 9 },
      { accountId: 2, openingBalance: 100, openingConfirmed: false },
    ]);

    const status = await service().getStatus(2026, 12);

    expect(status.totalAccounts).toBe(1);
    expect(status.accountsWithBalance).toBe(0);
    expect(status.missingBalances).toBe(true);
    expect(status.missingBudgets).toBe(false);
    expect(status.isComplete).toBe(false);
  });
});
