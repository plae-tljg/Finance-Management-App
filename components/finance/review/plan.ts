import type { useBudgetService } from '@/services/business/BudgetService';
import type { Period, suggestBudgets } from '@/services/business/insights';
import { budgetPeriod } from '@/utils/budgetDates';

type Suggestion = ReturnType<typeof suggestBudgets>[number];
export type PlanService = Pick<ReturnType<typeof useBudgetService>, 'getBudgetsByMonth' | 'createBudget'>;
type Line = Pick<Suggestion, 'categoryId' | 'name'> & { amount: number };

export function preparePlan(suggestions: Suggestion[], edits: Record<number, string>) {
  const lines: Line[] = [];
  for (const item of suggestions) {
    if (item.existing != null) continue;
    const text = (edits[item.categoryId] ?? item.suggested.toFixed(2)).trim();
    if (!text) continue;
    if (!/^\d{1,10}(\.\d{1,2})?$/.test(text) || Number(text) <= 0) {
      return { lines: [], error: `${item.name}：请输入大于 0 的金额（最多两位小数），或留空跳过。` };
    }
    lines.push({ name: item.name, categoryId: item.categoryId, amount: Number(text) });
  }
  return { lines, error: null };
}

// Recheck on confirmation, including after a partial write or edits in another screen.
export async function confirmPlan(service: PlanService, { year, month }: Period, lines: Line[]) {
  const existing = await service.getBudgetsByMonth(year, month);
  const known = new Set(existing.map(b => b.categoryId));
  const dates = budgetPeriod(new Date(year, month - 1, 1), 'monthly');
  let created = 0;
  for (const { categoryId, name, amount } of lines) {
    if (known.has(categoryId)) continue;
    await service.createBudget({
      ...dates, name: `预算-${name}`, description: '由月末复盘创建', categoryId,
      amount, accountId: null, period: 'monthly', isRegular: false, isBudgetExceeded: false,
    });
    known.add(categoryId);
    created++;
  }
  return created;
}
