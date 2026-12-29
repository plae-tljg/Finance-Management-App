# 财务管理应用 - 项目文档

**[1.5.0 图文指南](./USER_GUIDE.md)** · 手动记账、支付习惯、三步复盘、截图草稿、小鲸舞团和本机 SQL 终端。

<img src="screens/home.png" width="205" alt="首页示例账本"> <img src="screens/entry.png" width="205" alt="Android 交易表单"> <img src="screens/review.png" width="205" alt="月末复盘">

## 目录

1. [项目概述](./PROJECT_OVERVIEW.md) - 项目简介、功能特性、目录结构
2. [技术架构](./ARCHITECTURE.md) - 三层架构设计、数据流程、关键模式
3. [数据库设计](./DATABASE.md) - 表结构、ER图、SQL查询示例、XLSX映射
4. [XLSX 数据导入工具](./XLSX_IMPORT.md) - 使用方法、处理逻辑、故障排除
5. [开发指南](./DEVELOPMENT.md) - 环境搭建、代码组织、常用命令
6. [调试与故障排查](./DEBUG.md) - 日常开发、logcat 过滤器、常见问题修复
7. [API 参考](./API_REFERENCE.md) - 所有服务、Context、Repository 接口
8. [实施与验证记录](./PROJECT_REVIEW.md) - v6 账本约定与发布前检查

## 快速开始

### 1. 启动开发服务器

```bash
npm install
npx expo start
```

### 2. 运行 Android

```bash
npm run android
```

### 3. 导入历史数据

```bash
python3 scripts/import_finance_xlsx.py
# 输出: finance_imported.db
```

### 4. 使用导入的数据

先导出并妥善保管当前账本。关闭 Web 模式，通过「选项 → 设置 → 从文件恢复」选择可信的导入文件，在确认页核对版本和笔数。恢复会替换现有账本。

## 快速链接

- [README](../README.md) - 项目简介
- [DEBUG](./DEBUG.md) - 调试与故障排查（必读，含 env vars 与 Web 模式测试步骤）
- [DEVELOPMENT](./DEVELOPMENT.md) - 原始开发指南
