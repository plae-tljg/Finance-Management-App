// Type-only import — erased at compile time so Metro does not pull
// `expo-sqlite` into the web bundle (which has no native module bridge).
import type { SQLiteDatabase } from 'expo-sqlite';
import { QueryExecutor, DatabaseQueryResult, BalanceEdit, DefaultEdit } from './types';

export type DatabaseEvent = 'transaction_updated' | 'budget_updated' | 'category_updated';

// Public surface that both the native DatabaseService and the web WebDatabase
// implement. Business code uses this type so the same code runs on both.
export interface DatabaseServiceType extends QueryExecutor {
  // A REST client must submit the entire operation to the SQLite owner.
  saveBalanceEdits?(year: number, month: number, edits: BalanceEdit[]): Promise<void>;
  saveMonthlyDefaults?(changes: DefaultEdit[]): Promise<void>;
  initialize(db?: any): void;
  on(event: DatabaseEvent, callback: () => void): () => void;
  tableExists(tableName: string): Promise<boolean>;
  columnExists(tableName: string, columnName: string): Promise<boolean>;
  getTableSchema(tableName: string): Promise<string>;
  reset(): Promise<void>;
  close(): Promise<void>;
  executeTransaction<T>(
    queries: Array<{ query: string; params?: any[] }>,
  ): Promise<T[]>;
  executeBatch<T>(
    query: string,
    paramsList: any[][],
  ): Promise<DatabaseQueryResult<T>[]>;
}

class DatabaseService implements QueryExecutor {
  private static instance: DatabaseService | null = null;
  private database: SQLiteDatabase | null = null;
  private eventListeners: Map<DatabaseEvent, Set<() => void>> = new Map();
  private isResetting = false;
  // The native handle is shared. Keep unrelated writes out of a form's
  // transaction, including while its callback awaits a read.
  private pending = Promise.resolve();

  private enqueue<T>(work: () => Promise<T>) {
    const result = this.pending.then(work);
    this.pending = result.then(() => undefined, () => undefined);
    return result;
  }

  private constructor() {}

  public static getInstance(): DatabaseService {
    if (!DatabaseService.instance) {
      DatabaseService.instance = new DatabaseService();
    }
    return DatabaseService.instance;
  }

  public initialize(db: SQLiteDatabase): void {
    this.database = db;
  }

  public getConnection(): SQLiteDatabase {
    if (!this.database) throw new Error('数据库未初始化');
    return this.database;
  }

  executeQuery<T>(query: string, params: any[] = []) {
    return this.enqueue(() => this.run<T>(query, params, event => this.emit(event)));
  }

  private async run<T>(
    query: string,
    params: any[],
    notify: (event: DatabaseEvent) => void,
  ): Promise<DatabaseQueryResult<T>> {
    if (!this.database) {
      throw new Error('数据库未初始化');
    }

    try {
      if (!query.trim().toUpperCase().startsWith('SELECT')) {
        const result = await this.database.runAsync(query, params);
        
        if (/^\s*(INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE|DELETE\s+FROM)\s+transactions\b/i.test(query)) {
          notify('transaction_updated');
        } else if (query.includes('budgets')) {
          notify('budget_updated');
        } else if (query.includes('categories')) {
          notify('category_updated');
        }
        
        return {
          rows: {
            _array: [],
            length: 0
          },
          changes: result.changes,
          insertId: result.lastInsertRowId
        };
      } else {
        const result = await this.database.getAllAsync(query, params);
        return {
          rows: {
            _array: result as T[],
            length: result.length
          }
        };
      }
    } catch (error) {
      console.error('执行查询失败:', error);
      throw error;
    }
  }

  public on(event: DatabaseEvent, callback: () => void): () => void {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, new Set());
    }
    this.eventListeners.get(event)!.add(callback);
    
    return () => {
      this.eventListeners.get(event)?.delete(callback);
    };
  }

  private emit(event: DatabaseEvent): void {
    this.eventListeners.get(event)?.forEach(callback => {
      try { callback(); } catch { console.warn('账本已保存，刷新界面失败'); }
    });
  }

  async executeTransaction<T>(
    queries: Array<{ query: string; params?: any[] }>
  ): Promise<T[]> {
    if (!this.database) {
      throw new Error('数据库未初始化');
    }

    return this.transaction(async tx => {
      const results: T[] = [];
      
      for (const { query, params = [] } of queries) {
        const result = await tx.executeQuery<T>(query, params);
        results.push(result as T);
      }
      
      return results;
    });
  }

  async executeBatch<T>(
    query: string, 
    paramsList: any[][]
  ): Promise<DatabaseQueryResult<T>[]> {
    if (!this.database) {
      throw new Error('数据库未初始化');
    }

    try {
      const results: DatabaseQueryResult<T>[] = [];
      
      for (const params of paramsList) {
        const result = await this.executeQuery<T>(query, params);
        results.push(result);
      }
      
      return results;
    } catch (error) {
      console.error('批量执行失败:', error);
      throw error;
    }
  }

  async tableExists(tableName: string): Promise<boolean> {
    const result = await this.executeQuery<{ count: number }>(
      `SELECT COUNT(*) as count
       FROM sqlite_master
       WHERE type='table' AND name=?`,
      [tableName]
    );
    return result.rows._array[0]?.count > 0;
  }

  async columnExists(tableName: string, columnName: string): Promise<boolean> {
    const result = await this.executeQuery<{ count: number }>(
      `SELECT COUNT(*) as count
       FROM pragma_table_info(?)
       WHERE name=?`,
      [tableName, columnName]
    );
    return result.rows._array[0]?.count > 0;
  }

  async getTableSchema(tableName: string): Promise<string> {
    const result = await this.executeQuery<{ sql: string }>(
      `SELECT sql FROM sqlite_master WHERE type='table' AND name=?`,
      [tableName]
    );
    return result.rows._array[0]?.sql ?? '';
  }

  async reset(): Promise<void> {
    if (!this.database) {
      throw new Error('数据库未初始化');
    }

    if (this.isResetting) {
      throw new Error('数据库正在重置中，请稍后再试');
    }

    this.isResetting = true;

    try {
      // 执行重置操作
      const { resetDatabase } = require('./initialize');
      await resetDatabase(this.database);
      
      this.emit('transaction_updated');
      this.emit('budget_updated');
      this.emit('category_updated');
    } catch (error) {
      console.error('重置数据库失败:', error);
      throw error;
    } finally {
      this.isResetting = false;
    }
  }

  async close(): Promise<void> {
    if (!this.database) {
      throw new Error('数据库未初始化');
    }

    try {
      await this.database.closeAsync();
      this.eventListeners.clear();
      this.database = null;
    } catch (error) {
      console.error('关闭数据库失败:', error);
      throw error;
    }
  }

  async transaction<T>(callback: (tx: QueryExecutor) => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      const db = this.getConnection();
      const events = new Set<DatabaseEvent>();
      const tx: QueryExecutor = {
        executeQuery: <R>(sql: string, params: any[] = []) => this.run<R>(sql, params, event => events.add(event)),
        transaction: async () => { throw new Error('不支持嵌套事务'); },
      };
      await db.execAsync('BEGIN IMMEDIATE');
      let result: T;
      try {
        result = await callback(tx);
        await db.execAsync('COMMIT');
      } catch (error) {
        await db.execAsync('ROLLBACK');
        throw error;
      }
      events.forEach(event => this.emit(event));
      return result;
    });
  }
}

// 导出单例实例
export const databaseService: DatabaseServiceType & { getConnection(): SQLiteDatabase } = DatabaseService.getInstance();

// 添加初始化方法
export async function initializeDatabase(db: SQLiteDatabase) {
  if (!databaseService) {
    throw new Error('DatabaseService 未初始化');
  }
  databaseService.initialize(db);
}

// // 测试代码
// if (require.main === module) {
//   async function test() {
//     console.log('开始测试 DatabaseService...');

//     // 创建一个模拟的 SQLiteDatabase
//     const mockDb = {
//       getAllAsync: async () => [],
//       runAsync: async () => ({ changes: 0, lastInsertRowId: 0 }),
//       execAsync: async () => {},
//       closeAsync: async () => {}
//     } as unknown as SQLiteDatabase;

//     try {
//       // 初始化数据库服务
//       const db = new DatabaseService();
//       console.log('数据库服务初始化成功');

//       // 测试事件监听
//       let eventFired = false;
//       db.on('transaction_updated', () => {
//         eventFired = true;
//         console.log('事件监听器工作正常');
//       });

//       // 测试查询执行
//       await db.executeQuery('INSERT INTO transactions (amount) VALUES (?)', [100]);
//       console.log('查询执行成功');
//       console.log('事件触发状态:', eventFired);

//       // 测试数据库关闭
//       await db.close();
//       console.log('数据库关闭成功');

//       console.log('所有测试通过!');
//     } catch (error) {
//       console.error('测试失败:', error);
//     }
//   }

//   test();
// }
