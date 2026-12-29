export interface Account {
  id: number;
  name: string;
  type: 'cash' | 'bank' | 'digital_wallet' | 'savings' | 'other';
  icon: string;
  color: string;
  /** Legacy reference only. Transactions and monthly reconciliation never maintain this value. */
  balance: number;
  isActive: boolean;
  trackingEnabled?: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export function isTrackingEnabled(account: Pick<Account, 'type' | 'trackingEnabled'>): boolean {
  return Boolean(account.trackingEnabled ?? (account.type === 'bank'));
}

export function isTrackedAccount(account: Account): boolean {
  return Boolean(account.isActive ?? true) && isTrackingEnabled(account);
}

// A missing preference uses the primary bank. Explicit unknown and retired
// choices stay unknown; never silently move a user's entries between banks.
export function defaultFundingAccount<T extends Pick<Account, 'id' | 'name' | 'type'> & Partial<Pick<Account, 'isActive'>>>(
  accounts: T[], choice: number | null | undefined,
): T | undefined {
  const active = accounts.filter(a => a.isActive ?? true);
  if (choice !== undefined) return active.find(a => a.id === choice);
  const banks = active.filter(a => a.type === 'bank');
  if (banks.length === 1) return banks[0];
  const primary = banks.filter(a => a.name === '银行账户');
  return primary.length === 1 ? primary[0] : undefined;
}

export const DEFAULT_ACCOUNTS: Omit<Account, 'id' | 'createdAt' | 'updatedAt'>[] = [
  {
    name: '现金',
    type: 'cash',
    icon: '💵',
    color: '#34C759',
    balance: 0,
    trackingEnabled: false,
    isActive: true,
    sortOrder: 1,
  },
  {
    name: '银行账户',
    type: 'bank',
    icon: '🏦',
    color: '#007AFF',
    balance: 0,
    trackingEnabled: true,
    isActive: true,
    sortOrder: 2,
  },
  {
    name: '数字钱包',
    type: 'digital_wallet',
    icon: '📱',
    color: '#5856D6',
    balance: 0,
    trackingEnabled: false,
    isActive: true,
    sortOrder: 3,
  },
];

export const AccountFields = {
  UPDATABLE: ['name', 'type', 'icon', 'color', 'isActive', 'sortOrder', 'trackingEnabled'] as const,
  REQUIRED: ['name', 'type', 'icon', 'color'] as const,
  OPTIONAL: ['balance', 'isActive', 'sortOrder', 'trackingEnabled'] as const,
};

export type UpdatableFields = typeof AccountFields.UPDATABLE[number];
export type RequiredFields = typeof AccountFields.REQUIRED[number];

export const AccountQueries = {
  CREATE_TABLE: `
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('cash', 'bank', 'digital_wallet', 'savings', 'other')),
      icon TEXT NOT NULL,
      color TEXT NOT NULL,
      balance DECIMAL(10,2) DEFAULT 0,
      isActive INTEGER DEFAULT 1,
      sortOrder INTEGER DEFAULT 0,
      trackingEnabled INTEGER NOT NULL DEFAULT 0,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `,

  CREATE_INDEXES: `
    CREATE INDEX IF NOT EXISTS idx_accounts_type ON accounts(type);
    CREATE INDEX IF NOT EXISTS idx_accounts_isActive ON accounts(isActive);
  `,

  INSERT: `
    INSERT INTO accounts (name, type, icon, color, balance, isActive, sortOrder, trackingEnabled)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `,

  UPDATE: `
    UPDATE accounts
    SET name = COALESCE(?, name),
        type = COALESCE(?, type),
        icon = COALESCE(?, icon),
        color = COALESCE(?, color),
        isActive = COALESCE(?, isActive),
        sortOrder = COALESCE(?, sortOrder),
        trackingEnabled = COALESCE(?, trackingEnabled),
        updatedAt = CURRENT_TIMESTAMP
    WHERE id = ?
  `,

  DELETE: 'DELETE FROM accounts WHERE id = ?',

  FIND_BY_ID: 'SELECT * FROM accounts WHERE id = ?',

  FIND_ALL: 'SELECT * FROM accounts ORDER BY sortOrder ASC',

  FIND_ACTIVE: 'SELECT * FROM accounts WHERE isActive = 1 ORDER BY sortOrder ASC',

  FIND_BY_TYPE: 'SELECT * FROM accounts WHERE type = ? AND isActive = 1 ORDER BY sortOrder ASC',

  COUNT_ALL: 'SELECT COUNT(*) as count FROM accounts',

  generateUpdateQuery: (fields: string[]): string => {
    const setClause = fields.map(field => `${field} = ?`).join(', ');
    return `UPDATE accounts SET ${setClause}, updatedAt = CURRENT_TIMESTAMP WHERE id = ?`;
  },
};
