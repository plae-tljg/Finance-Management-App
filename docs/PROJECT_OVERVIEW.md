# 项目概述

## 项目简介

这是一个基于 React Native (Expo) 构建的本地优先记账应用，帮助用户核对月度余额、了解支付习惯，并规划下月支出。查看 [1.5.0 图文指南](USER_GUIDE.md) 了解四个导航入口、财务秘书、舞团彩蛋和 SQL 终端。

**技术栈：**
- **前端框架：** React Native + Expo
- **状态管理：** React Context
- **数据库：** SQLite (expo-sqlite) + 原生 Kotlin HTTP server (Web 模式)
- **架构模式：** 领域驱动设计 (DDD) + 平台分叉 (native / web)

## 核心功能

### 1. 交易管理
- 记录收入、支出和转账，独立选择资金账户、支付方式和类别。可手动补记、复用历史交易或审核截图草稿
- 按月份、分类、账户、支付方式筛选，按名称或备注搜索
- 交易列表按当前筛选条件统计和导出 CSV，待处理事项集中展示提醒、疑似重复与操作记录

### 2. 预算管理
- 设置月度预算
- 按分类设置预算限额
- 实时监控预算使用情况
- 预算超支提醒

### 3. 账户管理
- 支持多账户（现金、银行账户、数字钱包等）
- 账户余额跟踪
- 账户间转账

### 4. 分类管理
- 自定义收入和支出分类
- 分类图标和颜色设置

### 5. 数据可视化
- 周度支出趋势图表
- 分类支出占比分析
- 预算执行情况图表

### 6. 银行余额跟踪
- 手填追踪账户的月初、月末余额，核对实际期末与预计期末差额
- 内部转账只将手续费计入支出。可在月度回顾中分析消费习惯、记录感受和制定下月计划

### 7. Web 模式（局域网访问）
Android 原生应用通过 Kotlin 和 NanoHTTPD 托管 Web 界面。浏览器需要使用当前会话链接。备份恢复和手写 SQL 仅限本机。

- 选项 → 设置 → **Web 模式** → 打开开关
- 手机会显示带 `#token=` 的会话网址和二维码。HTTP 未加密，仅限可信网络
- 浏览器通过 REST API 写入手机 SQLite；切换设备编辑后重新打开相应页面
- 关闭开关后链接失效。进入后台约五分钟后应用会尝试停止共享，需手动重启

**架构：**
- 原生侧：Kotlin 的 `FinanceHttpServer`（`android/.../webserver/`）从 APK 内嵌的 `assets/web/` 提供 Expo Web 打包产物，并暴露 `/api/*` REST 端点代理到同一个 SQLite 文件
- Web 侧：`WebDatabase`（`services/database/web/WebDatabase.ts`）拦截 SQL 调用，转成对原生 HTTP 服务的 REST 请求
- 两者共享同一份 `FinanceManager.db`

## 离线优先设计

记账、报表、小鲸气泡和本地财务秘书无需联网。账本存储在 SQLite。偏好、复盘笔记、草稿和聊天记录保存在当前设备或浏览器。联网模型和截图识别均为可选功能，发送前需确认服务商和数据范围。

## 目录结构

```
Finance-Management-App/
├── app/                    # 页面组件
│   ├── (tabs)/            # 底部导航页面
│   │   ├── index.tsx      # 主页
│   │   ├── add.tsx        # 添加交易
│   │   ├── details.tsx    # 月份与账本详情
│   │   └── options.tsx    # 记账工具、账本管理和设置入口
│   ├── settings/          # 记账偏好、伙伴、AI 服务、Web 模式和备份
│   ├── assistant.tsx      # 财务秘书
│   ├── inbox.tsx          # 待处理事项
│   ├── activity.tsx       # 操作记录
│   ├── accounts/          # 账户与月度对账
│   ├── goals/             # 目标管理
│   ├── transaction/        # 交易页面
│   ├── budget/            # 预算页面
│   ├── reports/           # 报表页面
│   └── debug/             # 本机 SQL 终端和调试日志
├── components/            # 可复用组件
├── services/              # 服务层
│   ├── assistant/         # 秘书工具与草稿
│   ├── business/          # 业务逻辑
│   └── database/          # 数据库服务
│       ├── schemas/       # 表结构定义
│       ├── repositories/ # 数据访问层
│       └── DatabaseService.ts
├── contexts/             # React Context
├── hooks/                # 自定义 Hooks
├── assets/               # 静态资源
│   └── fonts/            # 字体
├── scripts/              # 工具脚本
│   └── import_finance_xlsx.py  # XLSX导入工具
└── theme/                 # 主题配置
```

## 数据文件

### XLSX 文件命名规则

`finance_record_YY_S.xlsx`
- `YY` = 年份后两位（25 = 2025, 26 = 2026）
- `S` = 季度（1 = Q1 Jan-Mar, 2 = Q2 Apr-Jun, 3 = Q3 Jul-Sep, 4 = Q4 Oct-Dec）

示例：
- `finance_record_25_1.xlsx` - 2025年Q1 (1月-3月)
- `finance_record_25_2.xlsx` - 2025年Q2 (4月-6月)

### XLSX 内部结构

每个文件包含：
- `param` - 分类表
- `YYMM_full` - 该月完整交易记录
- `YYMM_rep` - 该月报表（含预算和银行余额）

### 导入数据库

运行导入脚本后生成：
- `finance_imported.db` - 导入后的 SQLite 数据库

### 现有数据库

- `FinanceManager.db` - 应用运行时数据库
