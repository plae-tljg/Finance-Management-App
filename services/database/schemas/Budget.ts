export interface Budget {
  id: number;
  name: string;
  description: string | null;
  categoryId: number;
  accountId: number | null;
  amount: number;
  readonly originalAmount?: number | null;
  period: 'daily' | 'weekly' | 'monthly' | 'yearly';
  startDate: string;
  endDate: string;
  month: string;
  createdAt: string;
  updatedAt: string;
  isRegular: boolean;
  isBudgetExceeded: boolean;
}

export interface BudgetRevision {
  id: number;
  budgetId: number;
  oldAmount: number | null;
  newAmount: number;
  changedAt: string;
}

export interface BudgetWithCategory extends Budget {
  categoryName: string;
  categoryIcon: string;
  categoryType: 'income' | 'expense';
  spent: number;
}

export const BudgetFields = {
  UPDATABLE: ['name', 'description', 'categoryId', 'accountId', 'amount', 'period', 'startDate', 'endDate', 'month', 'isRegular', 'isBudgetExceeded'] as const,
} as const;

export type UpdatableFields = typeof BudgetFields.UPDATABLE[number];

export const BudgetQueries = {
  CREATE_TABLE: `
    CREATE TABLE IF NOT EXISTS budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      categoryId INTEGER NOT NULL,
      accountId INTEGER DEFAULT NULL,
      amount DECIMAL(10,2) NOT NULL,
      originalAmount REAL,
      period TEXT NOT NULL CHECK(period IN ('daily', 'weekly', 'monthly', 'yearly')),
      startDate TEXT NOT NULL,
      endDate TEXT NOT NULL,
      month TEXT NOT NULL,
      isRegular INTEGER DEFAULT 0,
      isBudgetExceeded INTEGER DEFAULT 0,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (categoryId) REFERENCES categories(id),
      FOREIGN KEY (accountId) REFERENCES accounts(id)
    )
  `,

  CREATE_INDEXES: `
    CREATE INDEX IF NOT EXISTS idx_budgets_month ON budgets(month);
    CREATE INDEX IF NOT EXISTS idx_budgets_categoryId ON budgets(categoryId);
    CREATE INDEX IF NOT EXISTS idx_budgets_accountId ON budgets(accountId);
  `,

  INSERT: `
    INSERT INTO budgets (name, description, categoryId, accountId, amount, period, startDate, endDate, month, isRegular, isBudgetExceeded)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,

  ADD_COLUMNS_MIGRATION: `
    ALTER TABLE budgets ADD COLUMN isRegular INTEGER DEFAULT 0;
    ALTER TABLE budgets ADD COLUMN isBudgetExceeded INTEGER DEFAULT 0;
  `,

  HAS_TRANSACTIONS: 'SELECT id FROM transactions WHERE budgetId = ? LIMIT 1',

  // Web 模式按 FROM 子句分发请求；引用子查询表名，避免误发为删除交易。
  DELETE: `DELETE FROM budgets WHERE id = ?
    AND NOT EXISTS (SELECT 1 FROM "TRANSACTIONS" WHERE budgetId = budgets.id)`,

  FIND_REVISIONS: 'SELECT * FROM budget_revisions WHERE budgetId = ? ORDER BY id DESC',

  FIND_ACTIVITY: `SELECT budgetId, date, type, amount FROM transactions WHERE date >= ? AND date < ?
    AND budgetId IS NOT NULL AND type IN ('expense', 'income')`,

  FIND_BY_ID: 'SELECT * FROM budgets WHERE id = ?',

  FIND_ALL: 'SELECT * FROM budgets ORDER BY month DESC, categoryId ASC',

  FIND_BY_CATEGORY_ID: 'SELECT * FROM budgets WHERE categoryId = ? ORDER BY month DESC',

  FIND_BY_CATEGORY_AND_MONTH: 'SELECT * FROM budgets WHERE categoryId = ? AND month = ? ORDER BY id ASC',

  FIND_BY_DATE_RANGE: `
    SELECT * FROM budgets 
    WHERE startDate <= ? AND endDate >= ?
  `,

  FIND_BY_PERIOD: 'SELECT * FROM budgets WHERE period = ?',

  FIND_BY_MONTH: `
    SELECT * FROM budgets 
    WHERE month = ?
    ORDER BY categoryId ASC
  `,

  FIND_BY_MONTH_WITH_CATEGORY: `
    SELECT b.*, c.name as categoryName, c.icon as categoryIcon, c.type as categoryType
    FROM budgets b
    LEFT JOIN categories c ON b.categoryId = c.id
    WHERE b.month = ?
    ORDER BY b.categoryId ASC
  `,

  FIND_ACTIVE: `
    SELECT * FROM budgets 
    WHERE month >= ?
    ORDER BY month DESC, categoryId ASC
  `,

  FIND_ALL_WITH_CATEGORY: `
    SELECT b.*, c.name as categoryName, c.icon as categoryIcon, c.type as categoryType
    FROM budgets b
    LEFT JOIN categories c ON b.categoryId = c.id
    ORDER BY b.month DESC, b.categoryId ASC
  `,

  FIND_BY_ID_WITH_CATEGORY: `
    SELECT b.*, c.name as categoryName, c.icon as categoryIcon, c.type as categoryType
    FROM budgets b
    LEFT JOIN categories c ON b.categoryId = c.id
    WHERE b.id = ?
  `,

  COUNT_ALL: 'SELECT COUNT(*) as count FROM budgets',

  generateUpdateQuery: (fields: UpdatableFields[]): string => {
    const setClause = fields.map(field => `${field} = ?`).join(', ');
    return `UPDATE budgets SET ${setClause}, updatedAt = CURRENT_TIMESTAMP WHERE id = ?`;
  },
} as const;
