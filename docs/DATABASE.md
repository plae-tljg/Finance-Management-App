# 数据库设计

## 数据库概述

应用使用 SQLite 作为本地数据库，通过 `expo-sqlite` 实现。当前结构为 v6。下图仅列核心业务关系，完整字段见 `services/database/schemas`，触发器和历史表见 `services/database/ledgerMigration.ts`。

**数据库文件：**
- `FinanceManager.db` - 应用运行时数据库
- `finance_imported.db` - XLSX 导入生成的数据库

## ER 图

```
┌─────────────────┐       ┌─────────────────┐
│   categories    │       │    accounts     │
├─────────────────┤       ├─────────────────┤
│ id (PK)         │       │ id (PK)         │
│ name            │       │ name            │
│ icon            │       │ type            │
│ type            │       │ icon            │
│ sortOrder       │       │ color           │
│ isDefault       │       │ balance         │
│ isActive        │       │ isActive        │
│ createdAt       │       │ sortOrder       │
│ updatedAt       │       │ createdAt       │
└────────┬────────┘       │ updatedAt       │
         │                └─────────────────┘
         │
         ▼
┌─────────────────┐ ┌──────────────┴────────┐       ┌─────────────────────────────┐
│  transactions   │ │      budgets         │       │ account_monthly_balances │
├─────────────────┤ ├─────────────────────┤       ├─────────────────────────────┤
│ id (PK)         │ │ id (PK)              │       │ id (PK)                    │
│ name            ││ name                  │       │ accountId (FK)             │
│ description     ││ description           │◄──────│ year, month               │
│ amount          ││ categoryId (FK)        │       │ openingBalance              │
│ categoryId (FK) ││ accountId (FK, NULL)  │       │ closingBalance              │
│ budgetId (FK)   ││ amount               │       │ createdAt                   │
│ accountId (FK)  ││ period               │       │ updatedAt                   │
│ date            ││ startDate, endDate   │       └─────────────────────────────┘
│ type            ││ month (YYYY-MM)      │
│ createdAt       ││ isRegular            │
│ updatedAt       ││ isBudgetExceeded     │
└─────────────────┘│ createdAt, updatedAt │
                   └─────────────────────┘
```

## 表结构详解

### categories (分类表)

存储收入和支出分类。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER | 主键，自增 |
| name | TEXT | 分类名称 |
| icon | TEXT | 图标（emoji） |
| type | TEXT | 'income' 或 'expense' |
| sortOrder | INTEGER | 排序顺序 |
| isDefault | BOOLEAN | 是否默认分类 |
| isActive | BOOLEAN | 是否启用 |
| createdAt | DATETIME | 创建时间 |
| updatedAt | DATETIME | 更新时间 |

**默认分类：**
- 1: 餐饮 🍜 (expense)
- 2: 交通 🚌 (expense)
- 3: 购物 🛍️ (expense)
- 4: 工资 💰 (income)
- 5: 家用 🏠 (expense)
- 6: 账单 🧾 (expense)
- 7: 医疗 🏥 (expense)
- 8: 零星 ⭐ (expense)

### accounts (账户表)

存储账户信息。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER | 主键，自增 |
| name | TEXT | 账户名称 |
| type | TEXT | 'cash', 'bank', 'digital_wallet', 'savings', 'other' |
| icon | TEXT | 图标（emoji） |
| color | TEXT | 颜色代码 |
| balance | DECIMAL | 旧版兼容字段，交易不再修改 |
| trackingEnabled | INTEGER | 是否参与月度对账，银行账户默认开启 |
| isActive | BOOLEAN | 是否启用 |
| sortOrder | INTEGER | 排序顺序 |
| createdAt | DATETIME | 创建时间 |
| updatedAt | DATETIME | 更新时间 |

**默认账户：**
- 1: 现金 💵 (cash)
- 2: 银行账户 🏦 (bank)
- 3: 数字钱包 📱 (digital_wallet)

### transactions (交易表)

存储所有交易记录。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER | 主键，自增 |
| name | TEXT | 交易名称 |
| description | TEXT | 描述/备注 |
| amount | REAL | 金额（正数） |
| categoryId | INTEGER | 普通收支必填，转账为空 |
| budgetId | INTEGER | 可选，转账为空 |
| accountId | INTEGER | 资金账户，可未知；转账必填转出账户 |
| toAccountId | INTEGER | 转账必填，须与转出账户不同 |
| fee | REAL | 转账手续费，非负；其他交易为零 |
| paymentMethod | TEXT | 支付方式，未知为 NULL |
| source | TEXT | manual、legacy、assistant 或 image |
| externalId / batchId | TEXT | 重试去重标识（唯一）和截图导入批次 |
| date | DATETIME | 交易日期 |
| type | TEXT | income、expense 或 transfer |
| createdAt | DATETIME | 创建时间 |
| updatedAt | DATETIME | 更新时间 |

**索引：**
- `idx_transactions_date` - 按日期索引
- `idx_transactions_categoryId` - 按分类索引
- `idx_transactions_budgetId` - 按预算索引
- `idx_transactions_accountId` - 按账户索引
- `idx_transactions_type` - 按类型索引

### budgets (预算表)

`originalAmount` 记录初始预算，`amount` 记录当前金额。`budget_revisions` 记录新增及调额，新增时 `oldAmount` 为 NULL。升级时已有金额作为基线。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER | 主键，自增 |
| name | TEXT | 预算名称 |
| description | TEXT | 预算描述 |
| categoryId | INTEGER | 外键 -> categories.id |
| accountId | INTEGER | 外键 -> accounts.id (NULL表示全局预算) |
| amount | DECIMAL | 预算金额 |
| period | TEXT | 'daily', 'weekly', 'monthly', 'yearly' |
| startDate | TEXT | 开始日期 (YYYY-MM-DD) |
| endDate | TEXT | 结束日期 (YYYY-MM-DD) |
| month | TEXT | 所属月份 (YYYY-MM) |
| isRegular | BOOLEAN | 是否固定预算 |
| isBudgetExceeded | BOOLEAN | 是否超支 |
| createdAt | DATETIME | 创建时间 |
| updatedAt | DATETIME | 更新时间 |

**注意：** `accountId` 为 NULL 时表示全局预算，分配到所有账户。

### account_monthly_balances (账户月度余额表)

`openingConfirmed`、`closingConfirmed` 分别标记期初、期末是否经过确认。未确认的值可能是建议或占位值。`ledger_activity` 另行记录交易新增、更新和删除；修改流水不会覆盖月度余额。

| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER | 主键，自增 |
| accountId | INTEGER | 外键 -> accounts.id |
| year | INTEGER | 年份 |
| month | INTEGER | 月份 |
| openingBalance | DECIMAL | 月初余额 |
| closingBalance | DECIMAL | 月末余额 |
| createdAt | DATETIME | 创建时间 |
| updatedAt | DATETIME | 更新时间 |

**唯一约束：** `(accountId, year, month)` 唯一

## SQL 查询示例

### 统计某月支出

以下示例按存储日期筛选。应用报表使用 `getTransactionsByMonth`，按本地日历处理 UTC 和无时区的历史时间戳。

```sql
SELECT COALESCE(SUM(CASE WHEN type='expense' THEN amount ELSE fee END), 0) as total
FROM transactions
WHERE date >= '2026-01-01' AND date < '2026-02-01';
```

### 按分类统计支出

```sql
SELECT
  t.categoryId,
  CASE WHEN t.type='transfer' THEN '转账手续费' ELSE c.name END as categoryName,
  SUM(CASE WHEN t.type='expense' THEN t.amount ELSE t.fee END) as total,
  COUNT(*) as count
FROM transactions t
LEFT JOIN categories c ON t.categoryId = c.id
WHERE t.date >= '2026-01-01' AND t.date < '2026-02-01'
  AND (t.type='expense' OR t.fee > 0)
GROUP BY t.categoryId, c.name
ORDER BY total DESC;
```

### 预算执行情况

```sql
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
  AND t.date >= '2026-01-01' AND t.date < '2026-02-01'
WHERE b.month = '2026-01'
GROUP BY b.id, b.name, b.amount;
```

### 账户收支统计

```sql
SELECT
  t.accountId,
  a.name as accountName,
  COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) as totalIncome,
  COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE t.fee END), 0) as totalExpense,
  COUNT(*) as transactionCount
FROM transactions t
LEFT JOIN accounts a ON t.accountId = a.id
WHERE t.date >= '2026-01-01' AND t.date < '2026-02-01'
GROUP BY t.accountId, a.name, a.icon, a.color;
```

### 获取月度账户总余额

```sql
SELECT
  year,
  month,
  SUM(CASE WHEN openingConfirmed THEN openingBalance END) as totalOpeningBalance,
  SUM(CASE WHEN closingConfirmed THEN closingBalance END) as totalClosingBalance
FROM account_monthly_balances m JOIN accounts a ON m.accountId=a.id
WHERE a.trackingEnabled AND a.isActive
GROUP BY year, month
ORDER BY year DESC, month DESC;
```

## 数据库迁移

手机启动时先读取 `schema_version` 的最大版本号。空库直接初始化；无版本记录的旧账本按首版处理。版本过新时停止打开。升级前自动创建并验证 SQLite 本机副本，失败时暂停并提供重试。此副本独立于可选的每日备份。覆盖安装时无需手动导入或执行 SQL；建议另存外部备份，避免卸载或清除数据导致本机副本一并丢失。

v6 在一个事务内重建旧交易表、回填标记、建立触发器并写版本号，保留交易 ID、时间戳和已有账户关联。最早版本缺失的资金账户保持未知；`bank_balances` 月度记录归入银行账户，若有多个候选或已有同月记录则单建历史银行账户。旧月度余额含零均视为已确认。再次启动跳过已完成的升级。Android Web 模式仅打开已完成升级的文件。

### 版本号与实际结构不符时

启动和备份校验会检查交易字段、`budget_revisions` 和 `ledger_activity`。若版本表含 5 和 6、最高版本为 6，且核心表齐全、交易表恰好是旧版的 11 个字段、两张历史表均不存在，应用按 v5 结构处理。创建升级前副本后，程序在同一事务里复制交易，逐字段比对历史记录，检查新结构后再提交。无法识别的 v6 结构会停止升级，避免覆盖已有数据。

可在手机「选项 → 设置 → 高级工具 → SQL 终端」执行 `PRAGMA table_info(transactions);` 检查字段。标准 v6 交易表含 17 个字段，包括 `paymentMethod`、`toAccountId` 和 `fee`。请勿自行改写版本号。更多示例见[图文指南](USER_GUIDE.md)。

## XLSX 导入

详细导入说明请参考 [IMPORT_SCRIPT.md](./IMPORT_SCRIPT.md)

### 导入文件结构

**文件名格式：** `finance_record_YYMM.xlsx`
- `YY` = 年份后两位（25 = 2025）
- `MM` = 月份（01-12）
- 例如：`finance_record_2505.xlsx` = 2025年5月

**每个文件包含多个月份的数据**

### XLSX 导入简述

1. **transactions** - 从 `*_full` sheet 导入
   - name = C列 (general_name)
   - description = D列
   - categoryId = B列 (1-8)
   - accountId = 2 (银行账户)

2. **budgets** - 从 `*_rep` sheet 导入
   - name = D列 (budget_name)
   - description = E列
   - categoryId = B列 (1-8)
   - accountId = 2 (银行账户)
   - startDate = 月初
   - endDate = 月末

3. **account_monthly_balances** - 从 `*_rep` sheet 导入
   - accountId = 2 (银行账户)
   - openingBalance/closingBalance = C列/D列

详细映射见 [IMPORT_SCRIPT.md](./IMPORT_SCRIPT.md)
