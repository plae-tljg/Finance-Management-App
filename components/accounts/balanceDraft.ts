import type { BalanceEdit } from '@/services/business/AccountMonthlyBalanceService';
import { reconcileAmounts, type Reconciliation } from '@/services/business/reconciliation';

export interface BalanceDraft {
  opening?: string;
  closing?: string;
}

function parseAmount(input: string): number | null {
  const value = input.trim();
  if (!value) return null;
  if (!/^-?(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return NaN;
  const amount = Number(value);
  return Number.isSafeInteger(Math.round(amount * 100)) ? amount : NaN;
}

export function previewBalance(saved: Reconciliation, draft: BalanceDraft = {}) {
  const openingText = draft.opening ?? String(saved.opening ?? '');
  const closingText = draft.closing ?? String(saved.closing ?? '');
  const opening = draft.opening === undefined ? saved.opening : parseAmount(openingText);
  const closing = draft.closing === undefined ? saved.closing : parseAmount(closingText);
  const invalid = Number.isNaN(opening) || Number.isNaN(closing);
  const edit: BalanceEdit = { accountId: saved.accountId };
  if (opening !== saved.opening) edit.opening = opening;
  if (closing !== saved.closing) edit.closing = closing;
  const dirty = edit.opening !== undefined || edit.closing !== undefined;
  return {
    openingText, closingText, invalid, dirty, edit,
    ...reconcileAmounts(invalid ? null : opening, closing, saved.change),
  };
}
