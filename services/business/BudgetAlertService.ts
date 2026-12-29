import { BudgetRepository } from '../database/repositories/BudgetRepository';
import type { BudgetWithCategory } from '../database/schemas/Budget';
import { DatabaseServiceType } from '../database/DatabaseService';

export type AlertThreshold = 50 | 80 | 100;

export interface BudgetAlert {
  budgetId: number;
  budgetName: string;
  categoryName: string;
  threshold: AlertThreshold;
  currentSpending: number;
  budgetAmount: number;
  percentage: number;
  isExceeded: boolean;
}

export interface AlertSettings {
  enabled: boolean;
  thresholds: AlertThreshold[];
  notifyOnExceeded: boolean;
}

const DEFAULT_SETTINGS: AlertSettings = {
  enabled: true,
  thresholds: [50, 80, 100],
  notifyOnExceeded: true,
};

export function createBudgetAlertService(databaseService: DatabaseServiceType) {
  const budgetRepo = new BudgetRepository(databaseService);

  let settings: AlertSettings = { ...DEFAULT_SETTINGS };

  const setSettings = (newSettings: Partial<AlertSettings>) => {
    settings = { ...settings, ...newSettings };
  };

  const getSettings = (): AlertSettings => {
    return { ...settings };
  };

  const spendingAlert = (budget: BudgetWithCategory): BudgetAlert | null => {
    if (budget.categoryType === 'income') return null;
    const currentSpending = budget.spent;
    const percentage = budget.amount > 0 ? (currentSpending / budget.amount) * 100 : 0;

    const exceededThreshold = settings.thresholds
      .filter(t => percentage >= t)
      .sort((a, b) => b - a)[0];

    if (!exceededThreshold) return null;

    return {
      budgetId: budget.id,
      budgetName: budget.name,
      categoryName: budget.categoryName,
      threshold: exceededThreshold,
      currentSpending,
      budgetAmount: budget.amount,
      percentage,
      isExceeded: percentage >= 100,
    };
  };

  const checkBudgetSpending = async (budgetId: number): Promise<BudgetAlert | null> => {
    const budget = await budgetRepo.findByIdWithCategory(budgetId);
    return budget ? spendingAlert(budget) : null;
  };

  const getAllBudgetAlerts = async (): Promise<BudgetAlert[]> => {
    if (!settings.enabled) return [];

    const budgets = await budgetRepo.findAllWithCategory();
    const alerts: BudgetAlert[] = [];

    for (const budget of budgets) {
      const alert = spendingAlert(budget);
      if (alert) {
        if (alert.isExceeded && settings.notifyOnExceeded) {
          alerts.push(alert);
        } else if (!alert.isExceeded) {
          alerts.push(alert);
        }
      }
    }

    return alerts.sort((a, b) => b.percentage - a.percentage);
  };

  const getExceededBudgets = async (): Promise<BudgetAlert[]> => {
    const alerts = await getAllBudgetAlerts();
    return alerts.filter(a => a.isExceeded);
  };

  const getUpcomingBudgetAlerts = async (): Promise<BudgetAlert[]> => {
    const alerts = await getAllBudgetAlerts();
    return alerts.filter(a => !a.isExceeded);
  };

  const calculateBudgetHealth = async (month?: string): Promise<{
    healthy: number;
    warning: number;
    exceeded: number;
    total: number;
  }> => {
    const rows = month
      ? await budgetRepo.findByMonthWithCategory(month)
      : await budgetRepo.findAllWithCategory();
    const budgets = rows.filter(b => b.categoryType !== 'income');

    let healthy = 0;
    let warning = 0;
    let exceeded = 0;

    for (const budget of budgets) {
      const spending = budget.spent ?? 0;
      const percentage = budget.amount > 0 ? (spending / budget.amount) * 100 : 0;

      if (percentage >= 100) {
        exceeded++;
      } else if (percentage >= 80) {
        warning++;
      } else {
        healthy++;
      }
    }

    return {
      healthy,
      warning,
      exceeded,
      total: budgets.length,
    };
  };

  return {
    setSettings,
    getSettings,
    checkBudgetSpending,
    getAllBudgetAlerts,
    getExceededBudgets,
    getUpcomingBudgetAlerts,
    calculateBudgetHealth,
  };
}

export type BudgetAlertService = ReturnType<typeof createBudgetAlertService>;
