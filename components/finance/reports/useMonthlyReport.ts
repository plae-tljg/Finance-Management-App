import { useCallback } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useDatabaseSetup } from '@/hooks/useDatabaseSetup';
import { useAccountService } from '@/services/business/AccountService';
import { useAccountMonthlyBalanceService } from '@/services/business/AccountMonthlyBalanceService';
import { useTransactionService } from '@/services/business/TransactionService';
import { useBudgetService } from '@/services/business/BudgetService';
import { useCategoryService } from '@/services/business/CategoryService';
import { calculateReconciliation } from '@/services/business/reconciliation';
import { reportPeriod, shiftMonth, spendingInsights, suggestBudgets } from '@/services/business/insights';
import { useReportData } from './useReportData';

export function useMonthlyReport(includePlan = false) {
  const { year, month } = reportPeriod(useLocalSearchParams());
  const setup = useDatabaseSetup();
  const { databaseService } = setup;
  const accounts = useAccountService(databaseService);
  const balances = useAccountMonthlyBalanceService(databaseService);
  const transactions = useTransactionService(databaseService);
  const budgets = useBudgetService(databaseService);
  const categories = useCategoryService(databaseService);
  const load = useCallback(async () => {
    const period = { year, month };
    const prev = shiftMonth(period, -1);
    const next = shiftMonth(period, 1);
    const [all, statements, rows, previous, plans, names, nextPlans] = await Promise.all([
      accounts.getAccounts(),
      balances.getAccountBalancesByMonth(year, month),
      transactions.getTransactionsByMonth(year, month),
      transactions.getTransactionsByMonth(prev.year, prev.month),
      budgets.getBudgetsByMonth(year, month),
      categories.getCategories(),
      includePlan ? budgets.getBudgetsByMonth(next.year, next.month) : [],
    ]);
    const report = spendingInsights(rows, previous, plans, names);
    const accountNames = new Map(all.map(account => [account.id, account.name]));
    return {
      period, next, report,
      reconciliations: calculateReconciliation(all, statements, rows).map(item => ({
        ...item, name: accountNames.get(item.accountId) ?? `账户 ${item.accountId}`,
      })),
      suggestions: includePlan ? suggestBudgets(report, names, nextPlans) : [],
    };
  }, [year, month, accounts, balances, transactions, budgets, categories, includePlan]);
  const result = useReportData(setup, load);
  return { year, month, budgets, ...result };
}

export type MonthlyData = NonNullable<ReturnType<typeof useMonthlyReport>['data']>;
