# API 参考：v6 账本

## 入口与数据范围

`useDatabaseSetup()` 提供 `databaseService`、`isReady`、`error` 和 `retry`。业务服务按数据库实例复用。等 `isReady` 后再查询。`useFinance()` 提供首页最近 3 笔 `transactions`、`budgets`、`categories`、`accounts`、`goals`、`accountMonthlyBalances`、`chartData` 和 `refreshAllData()`。整月报表直接调用服务。

```ts
import { databaseService } from '@/services/database';
import { useTransactionService } from '@/services/business/TransactionService';

const service = useTransactionService(databaseService);
const rows = await service.getTransactionsByMonth(2026, 1); // 1–12，本地月份
```

### TransactionService

| 方法 | 语义 |
|---|---|
| `getTransactions()` / `getRecentTransactions(limit)` | 全部流水 / 有上限的最近记录 |
| `getTransactionById(id)` | 读取单笔 |
| `getTransactionsByMonth(year, month)` | 在相邻日期范围内按本地日历精确筛选 |
| `getTransactionsByDateRange(start, end)` | 存储时间字符串，左闭右开 |
| `getTransactionsByAccountId(id)` / `getTransactionsByMonthAndAccount(year, month, id)` | 同时匹配转出和转入 |
| `getTransactionsByCategoryId(id)` / `getTransactionsByBudgetId(id)` | 按关联查询 |
| `createTransaction(entry)` | 校验并保存，返回带 ID 的记录 |
| `updateTransaction(id, changes)` / `deleteTransaction(id)` | 返回是否成功；清空备注传 `description: null` |
| `getTotalIncome()` / `getTotalExpense()` | 全账本收入、支出；支出含转账手续费 |

`Entry` 为 `Transaction` 去掉 `id`、`createdAt`、`updatedAt`。字段见 [Transaction.ts](../services/database/schemas/Transaction.ts)。金额为正数，类型为 `income`、`expense` 或 `transfer`。`paymentMethod` 可选，独立于资金账户。普通收支必须指定同类型分类，账户和预算可为空。转账要求不同的两个账户，分类和预算均为空，手续费非负。编辑时仅传修改字段，保留原时间戳。`source`、`externalId` 和 `batchId` 创建后不可通过普通编辑修改。

```ts
const withdrawal = await service.createTransaction({
  type: 'transfer', name: '取现', description: null,
  amount: 500, fee: 2, accountId: bank.id, toAccountId: cash.id,
  categoryId: null, budgetId: null, paymentMethod: '银行卡',
  date: new Date().toISOString(),
});
await service.updateTransaction(withdrawal.id, { fee: 1 });
```

### 相关业务服务

服务位于 [services/business](../services/business)。各 `use…Service` 接收 `databaseService`。

| 服务 | 常用方法 |
|---|---|
| `AccountService` | `getAccounts()`、`getActiveAccounts()`、`createAccount(data)`、`updateAccount(id, changes)` |
| `AccountMonthlyBalanceService` | `getAccountBalancesByMonth(year, month)`、`getPreviousMonthBalances(year, month)`、`saveBalanceEdits(year, month, edits)` |
| `BudgetService` | `getBudgetsByMonth(year, month)`、`getBudgetById(id)`、`getBudgetRevisions(id)`、`createBudget(data)`、`updateBudget(id, changes)`、`deleteBudget(id)` |
| `BudgetDefaultService` | `saveMonthlyDefaults(changes)`；金额 0 移除已有默认值，编辑和删除使用默认值记录的 ID |
| `MonthPreparationService` | `getStatus(year, month)`、`prepareMonth(year, month)`；仅补缺失预算和期初建议 |
| `CategoryService` | `getCategories()`、`getActiveCategories()`、`getCategoriesByType(type)`、`createCategory(data)`、`updateCategory(id, changes)` |
| `GoalService` | `getGoals()`、`getGoalsInProgress()`、`getCompletedGoals()`、`createGoal(data)`、`updateGoalProgress(id, currentAmount)` |

`calculateReconciliation(accounts, balances, transactions)` 接收同月数据。期末预计值为已确认期初加净变动；差额为已确认期末减预计值。每个 `BalanceEdit` 是 `{ accountId, opening?, closing? }`：省略表示保留，`null` 表示撤销确认，`0` 表示确认零余额。

### 财务秘书与截图

- `services/assistant/assistant.ts` 的 `respond(turn)` 默认本地执行。带有本轮用户授权的 `consent` 才能请求模型。支持 `AbortSignal` 和活动回调。
- `tools.ts` 限定 `search`、`summary`、`review`、`budgets`、`reconcile`、`draft`。每轮最多 4 个请求、5 次工具调用。`draft` 每次最多起草 8 笔；`confirmDraft` 复查状态和引用后复用 `createTransaction`。
- `AIService.ts` 识别已确认发送的截图。`importDrafts.ts` 逐笔保存选中的草稿，失败时保留剩余项目。`externalId` 支持重试去重。`readActivity(db)` 读取最近 200 次交易变化，`undoImport(db, batch, count)` 仅撤销完整、未修改的截图批次。

## Android Web 模式

基址 `http://<phone-ip>:8080`。完整链接中的 `#token=` 只用于浏览器初始化。所有 `/api/*` 请求都必须带 `Authorization: Bearer <token>`。令牌随服务重启更换。仅在可信网络使用；HTTP 无传输加密。

| 方法 | 路径 | 返回 / 请求 |
|---|---|---|
| GET | `/api/health` | `{ "ok": true, "schemaVersion": 6 }` |
| GET | `/api/schema/status` | `{ schemaVersion, tables }`，表名映射至列名数组 |
| GET | `/api/transactions?withCategory=1&limit=3` | 带分类和资金账户名称的最近交易 |
| GET | `/api/transactions/summary/by-category`、`by-budget`、`by-account` | 分组汇总，接受 `startDate`、`endDate` |
| GET | `/api/ledger-activity` | 最近 200 条操作 |
| GET | `/api/budget-revisions?budgetId=9` | 按 ID 倒序返回修订 |
| POST | `/api/undo-import` | `{ batch, count }` → `{ changes }`，数量不符时不执行删除 |
| POST | `/api/monthly-edits` | `{ year, month, balances: BalanceEdit[] }` 或 `{ defaults: [{ id?, categoryId, amount }] }`，整次保存用同一事务 |

集合 `/api/{transactions,budgets,budget-defaults,categories,accounts,goals,account-monthly-balances}` 支持 `GET` 列表、`POST` 创建。条目 `/{id}` 支持 `GET`、`PUT` / `PATCH` 部分更新、`DELETE`。创建返回 `201` 和保存后的行。月度余额以账户、年份、月份定位，`onlyIfMissing: true` 可避免覆盖已有记录。

请求体为 UTF-8 JSON，最大 1 MiB。常见状态码：`400` 请求无效、`401` 验证失败、`404` 条目不存在、`409` 数据约束冲突。浏览器使用 `web/api/ApiClient.ts` 及 `services/database/web/WebDatabase.ts`，不向手机发送 SQL。初始化、恢复、重置都不通过 HTTP 提供。

## SQLite 与启动

`hooks/useDatabaseSetup.native.ts` 打开 `FinanceManager.db`，调用 `startLocalLedger`。`initializeDatabase` 检查版本；旧账本在任何 DDL 前进行一次本机备份，`migrateLedger` 在事务内创建缺失的表、升级历史字段、添加触发器并写版本。原生写入事务使用 `databaseService.transaction(async tx => …)`，回调中应只用 `tx` 调用仓库。后台浏览器对同一文件的写入由 Android 的 SQLite 连接负责。
