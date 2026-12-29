export interface Transaction {
  id: number;
  name: string;
  description: string | null;
  amount: number;
  categoryId: number | null;
  budgetId: number | null;
  accountId: number | null;
  toAccountId?: number | null;
  paymentMethod?: string | null;
  fee?: number;
  source?: string;
  externalId?: string | null;
  batchId?: string | null;
  date: string;
  type: 'income' | 'expense' | 'transfer';
  createdAt: string;
  updatedAt: string;
}

export const PAYMENT_METHODS = ['微信支付', '支付宝', '现金', '银行卡', '其他'] as const;

// A transfer is one indivisible event. The principal changes account ownership
// within the ledger; only its fee counts toward consumption.
export function expenseAmount(t: Transaction): number {
  return t.type === 'expense' ? t.amount : t.type === 'transfer' ? t.fee ?? 0 : 0;
}

// 可选：添加一些示例交易数据用于测试
export const SAMPLE_TRANSACTIONS: Omit<Transaction, 'id'>[] = [
  {
    name: '午餐',
    amount: 30,
    categoryId: 1,
    budgetId: 1,
    accountId: 1,
    description: '午餐',
    date: new Date().toISOString(),
    type: 'expense',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }
];

export const TransactionFields = {
  UPDATABLE: ['name', 'description', 'amount', 'categoryId', 'budgetId', 'accountId', 'date', 'type', 'toAccountId', 'fee', 'paymentMethod'] as const,
  REQUIRED: ['name', 'amount', 'date', 'type'] as const,
  OPTIONAL: ['description', 'categoryId', 'budgetId', 'accountId', 'toAccountId', 'fee', 'paymentMethod'] as const
} as const;

export type UpdatableFields = typeof TransactionFields.UPDATABLE[number];
export type RequiredFields = typeof TransactionFields.REQUIRED[number];

export const TransactionQueries = {
  CREATE_TABLE: `
    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      amount REAL NOT NULL,
      categoryId INTEGER,
      budgetId INTEGER,
      accountId INTEGER,
      toAccountId INTEGER,
      fee REAL NOT NULL DEFAULT 0 CHECK(fee >= 0),
      paymentMethod TEXT,
      source TEXT NOT NULL DEFAULT 'manual',
      externalId TEXT UNIQUE,
      batchId TEXT,
      date DATETIME NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('income', 'expense', 'transfer')),
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      CHECK ((type = 'transfer' AND accountId IS NOT NULL AND toAccountId IS NOT NULL
              AND accountId <> toAccountId AND categoryId IS NULL AND budgetId IS NULL)
          OR (type <> 'transfer' AND toAccountId IS NULL AND fee = 0 AND categoryId IS NOT NULL)),
      FOREIGN KEY (toAccountId) REFERENCES accounts(id),
      FOREIGN KEY (categoryId) REFERENCES categories(id),
      FOREIGN KEY (budgetId) REFERENCES budgets(id),
      FOREIGN KEY (accountId) REFERENCES accounts(id)
    )
  `,

  CREATE_INDEXES: `
    CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);
    CREATE INDEX IF NOT EXISTS idx_transactions_categoryId ON transactions(categoryId);
    CREATE INDEX IF NOT EXISTS idx_transactions_budgetId ON transactions(budgetId);
    CREATE INDEX IF NOT EXISTS idx_transactions_accountId ON transactions(accountId);
    CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type);
  `,
  
  INSERT: `
    INSERT INTO transactions (
      name,
      description,
      amount,
      categoryId,
      budgetId,
      accountId,
      date,
      type, toAccountId, fee, paymentMethod, source, externalId, batchId
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
  
  DELETE: 'DELETE FROM transactions WHERE id = ?',
  
  FIND_BY_ID: 'SELECT * FROM transactions WHERE id = ?',
  
  FIND_ALL: 'SELECT * FROM transactions ORDER BY date DESC, id DESC',
  
  FIND_BY_CATEGORY_ID: 'SELECT * FROM transactions WHERE categoryId = ? ORDER BY date DESC',
  
  FIND_BY_BUDGET_ID: 'SELECT * FROM transactions WHERE budgetId = ? ORDER BY date DESC',
  
  FIND_BY_DATE_RANGE: 'SELECT * FROM transactions WHERE date >= ? AND date < ? ORDER BY date DESC',
  
  COUNT_ALL: 'SELECT COUNT(*) as count FROM transactions',

  FIND_ALL_WITH_CATEGORY: `
    SELECT t.*, c.name as categoryName, c.icon as categoryIcon, a.name as accountName, a.icon as accountIcon, a.color as accountColor
    FROM transactions t
    LEFT JOIN categories c ON t.categoryId = c.id
    LEFT JOIN accounts a ON t.accountId = a.id
    ORDER BY t.date DESC
  `,

  FIND_BY_ID_WITH_CATEGORY: `
    SELECT t.*, c.name as categoryName, c.icon as categoryIcon, a.name as accountName, a.icon as accountIcon, a.color as accountColor
    FROM transactions t
    LEFT JOIN categories c ON t.categoryId = c.id
    LEFT JOIN accounts a ON t.accountId = a.id
    WHERE t.id = ?
  `,

  FIND_BY_DATE_RANGE_WITH_CATEGORY: `
    SELECT t.*, c.name as categoryName, c.icon as categoryIcon, a.name as accountName, a.icon as accountIcon, a.color as accountColor
    FROM transactions t
    LEFT JOIN categories c ON t.categoryId = c.id
    LEFT JOIN accounts a ON t.accountId = a.id
    WHERE t.date BETWEEN ? AND ?
    ORDER BY t.date DESC
  `,

  GET_TOTAL_BY_TYPE: `
    SELECT COALESCE(SUM(CASE WHEN type = 'transfer' THEN fee ELSE amount END), 0) as total
    FROM transactions
    WHERE type = ? OR (type = 'transfer' AND ? = 'expense')
  `,

  GET_SUMMARY_BY_CATEGORY: `
    SELECT 
      t.categoryId,
      c.name as categoryName,
      COALESCE(SUM(CASE WHEN t.type = 'transfer' THEN t.fee ELSE t.amount END), 0) as total,
      COUNT(*) as count
    FROM transactions t
    LEFT JOIN categories c ON t.categoryId = c.id
    WHERE t.date BETWEEN ? AND ? AND (t.type <> 'transfer' OR t.fee > 0)
    GROUP BY t.categoryId, c.name
    ORDER BY total DESC
  `,

  GET_SUMMARY_BY_BUDGET: `
    SELECT
      b.id as budgetId,
      b.name as budgetName,
      COALESCE(SUM(t.amount), 0) as totalSpent,
      b.amount as budgetAmount,
      CASE
        WHEN COALESCE(SUM(t.amount), 0) > b.amount THEN 1
        ELSE 0
      END as isExceeded
    FROM budgets b
    LEFT JOIN transactions t ON b.id = t.budgetId
    WHERE t.date BETWEEN ? AND ?
    GROUP BY b.id, b.name, b.amount
  `,

  GET_TOTAL_BY_ACCOUNT: `
    SELECT COALESCE(SUM(CASE WHEN type = 'transfer' THEN fee ELSE amount END), 0) as total
    FROM transactions
    WHERE accountId = ? AND (type = ? OR (type = 'transfer' AND ? = 'expense'))
  `,

  GET_SUMMARY_BY_ACCOUNT: `
    SELECT
      t.accountId,
      a.name as accountName,
      a.icon as accountIcon,
      a.color as accountColor,
      COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) as totalIncome,
      COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE t.fee END), 0) as totalExpense,
      COUNT(*) as transactionCount
    FROM transactions t
    LEFT JOIN accounts a ON t.accountId = a.id
    WHERE t.date BETWEEN ? AND ?
    GROUP BY t.accountId, a.name, a.icon, a.color
  `,

  FIND_BY_ACCOUNT_ID: 'SELECT * FROM transactions WHERE accountId = ? OR toAccountId = ? ORDER BY date DESC',

  generateUpdateQuery: (fields: UpdatableFields[]): string => {
    const setClause = fields.map(field => `${field} = ?`).join(', ');
    
    return `UPDATE transactions SET ${setClause}, updatedAt = CURRENT_TIMESTAMP WHERE id = ?`;
  }
} as const;
