# CloudBase Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让篮球网站可以在电脑关机后继续使用数据库与上传。
**Architecture:** 独立 Express HTTP 云函数，经授权的 PostgreSQL REST 和私有存储服务读写。旧站仅在链路可用后切换。
**Tech Stack:** Node.js 24、PostgreSQL、CloudBase V2、GitHub Pages。

## Global Constraints
仅 basketball 上海体验环境，不启用付费。保留用户已有编辑与本地数据，禁止在前端保存服务端密钥。

### 1. 迁移和账号
- [x] 用 cloud/test.mjs 验证迁移前后 `select count(*) from ball_users` 和非管理员访问 403；在未建表时应失败。
- [x] cloud/schema.sql 定义 RLS、原子审核与分析写入，cloud/migrate.mjs 只读旧库并向空表导入，核对 2 个账号和 19 条记录。
- [x] cloud/api/index.js 处理登录和鉴权。运行 node --test cloud/test.mjs，检查注册登录、越权和过期会话。

### 2. 投稿、图库、分析和部署
- [x] 同一测试先验证未登录投稿为 401，已审核图片进入 /api/players，分析进入 /api/rankings。用临时数据验证删除权限。
- [x] cloud/api 文件分离存储、路由和评分；部署 basketball-api 到端口 9000，验证 GET /api/health 和 GET /api/players。
- [x] js/main.js 处理签名链接，静态打包仅包含页面、脚本、样式及公开素材。运行原测试和云端测试后再切换前端。

验证记录：CloudBase 权限、过期登录、管理员删除和投稿同步用真实网关及独立临时账号验证，完成后已清理。域名 HTTPS 强制跳转已验证。学校 AI 的 HTTPS 探测两次超时，未上传其密钥，线上使用规则评分。维护说明见 cloud/README.md。
