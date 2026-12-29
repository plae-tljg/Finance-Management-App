/** Preserve omitted fields, clear on null and confirm a numeric zero. */
export interface BalanceEdit {
  accountId: number;
  opening?: number | null;
  closing?: number | null;
}

export type DefaultEdit = { categoryId: number; id?: number; amount: number };

export interface DatabaseQueryResult<T> {
  rows: {
    _array: T[];
    length: number;
  };
  insertId?: number;
  changes?: number;
}

export interface QueryExecutor {
  executeQuery<T>(query: string, params?: any[]): Promise<DatabaseQueryResult<T>>;
  transaction<T>(callback: (tx: QueryExecutor) => Promise<T>): Promise<T>;
}
