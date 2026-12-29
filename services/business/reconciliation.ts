import { isTrackedAccount, type Account } from '../database/schemas/Account';
import type { AccountMonthlyBalance } from '../database/schemas/AccountMonthlyBalance';
import type { Transaction } from '../database/schemas/Transaction';

export interface Reconciliation {
  accountId: number;
  opening: number | null;
  closing: number | null;
  change: number;
  expected: number | null;
  difference: number | null;
}

export function confirmedOpening(row?: AccountMonthlyBalance): number | null {
  return row && (row.openingConfirmed ?? true) ? row.openingBalance : null;
}

export function confirmedClosing(row?: AccountMonthlyBalance): number | null {
  return row && (row.closingConfirmed ?? true) ? row.closingBalance : null;
}

const cents = (value: number) => Math.round(value * 100);

export function reconcileAmounts(
  opening: number | null, closing: number | null, change: number,
) {
  const expected = opening == null ? null : cents(opening) + cents(change);
  return {
    expected: expected == null ? null : expected / 100,
    difference: closing == null || expected == null ? null : (cents(closing) - expected) / 100,
  };
}

/** Supply balances and transactions for the same calendar month. */
export function calculateReconciliation(
  accounts: Account[],
  balances: AccountMonthlyBalance[],
  transactions: Transaction[],
): Reconciliation[] {
  const byAccount = new Map(balances.map(row => [row.accountId, row]));
  const changes = new Map<number, number>();
  const add = (id: number | null | undefined, amount: number) => {
    if (id != null) changes.set(id, (changes.get(id) ?? 0) + amount);
  };

  for (const transaction of transactions) {
    const amount = cents(transaction.amount);
    if (transaction.type === 'transfer') {
      add(transaction.accountId, -amount - cents(transaction.fee ?? 0));
      add(transaction.toAccountId, amount);
    } else {
      add(transaction.accountId, transaction.type === 'income' ? amount : -amount);
    }
  }

  return accounts.filter(isTrackedAccount).map(({ id: accountId }) => {
    const balance = byAccount.get(accountId);
    const opening = confirmedOpening(balance);
    const closing = confirmedClosing(balance);
    const change = (changes.get(accountId) ?? 0) / 100;
    return { accountId, opening, closing, change, ...reconcileAmounts(opening, closing, change) };
  });
}

/** A known account outside tracking is still a valid source or destination. */
export function unknownFunding(accounts: Account[], transactions: Transaction[]): Transaction[] {
  const known = new Set(accounts.map(account => account.id));
  return transactions.filter(t =>
    t.accountId == null || !known.has(t.accountId) ||
    (t.type === 'transfer' && (t.toAccountId == null || !known.has(t.toAccountId))),
  );
}
