# Architecture Review Implementation Plan

> 使用 subagent-driven-development 分派有明确文件边界的任务；主代理处理依赖任务并复核每份差异。

**Goal:** 修复已确认的六个架构风险及模块公开边界。
**Architecture:** 保留单体与原子写入，收窄身份、读取、事务和生命周期边界。
**Tech Stack:** TypeScript / React / NestJS / Drizzle / PostgreSQL / Dexie。
**Spec:** ../specs/2026-09-18-architecture-review-design.md

## Global Constraints

- 当前仓库内实现，保留其他修改；不提交、推送或部署。
- Node >=22.22；corepack pnpm 11.25.0。
- 数据库只用新增迁移和专用 TEST_DATABASE_URL；保留用户内容和不可变回执。
- 保留既有 HTTP 字段；历史分页补充所需元数据，生成 OpenAPI 同步客户端。

## Tasks

- [x] Web 账号切换和收集草稿归属：auth-session、capture-store/composer；回归跨账号读取、轮换、切换期间发送/异步回调；Web 单元及隔离浏览器证据。
- [x] 页面树元数据端口和轻量事务：document-repository/write-port/service/adapter、imports、captures/agent 调用；回归无关正文无效时列表/移动仍可用、排序 CAS、投影不改动；知识模块单元/集成。
- [x] Agent 控制数据定向读取和停机：agent-store/relational-state/service；回归历史规模不影响当前控制、旧提案重放、停机无出队及等待；Agent 单元/集成。
- [x] 历史及回执附件引用索引：schema/新增迁移、统一正文写入、资产清理；回归历史/回执保留、租约与清理竞争、候选批量限制；专用 DB 验证迁移和清理。
- [x] 公共事务与追踪适配边界：knowledge 公开入口、公共 tracing、引用消费者、架构约束；运行 API 类型/边界测试。
- [x] 文档与总体验收：更新架构和测试文档；审阅全部差异，运行受影响包检查、构建、产物与集成验证。

## Progress

基线：HEAD 6dbe6bd7，工作区干净；99 个相关单元测试、2 个边界测试已通过。任务 2/4 共享正文写入器，由主代理顺序实现；任务 1 与后端互不写相同文件。任务 3 不修改知识正文写入器。

## 验收结果

- 根 `corepack pnpm verify` 通过：2052 项包级测试、类型、lint/格式/弃用检查、构建、7 项产物测试、23 项备份与 65 项工具测试。
- 独立复审追加材料版本合并、legacy refresh 迁移及审批排空修复；分别先复现再通过回归。修复后的 Web 相关 161 项、Agent 生命周期/审批 52 项再次通过；最终全包 check、build、artifact、lint、format 和 diff-check 通过。
- 全套 PostgreSQL 16 integration：26 文件/132 项通过；9 项 S3 生命周期用例因未配置隔离 S3 跳过。新迁移包含空库初始化和旧快照回填验证。数据库仅使用本次创建的专用测试实例。
- Chromium：账号/草稿隔离及附件恢复 5 项通过；legacy 兼容补修后账号隔离与新增两标签迁移 2 项通过（共 6 个不同用例）。HTTP 使用隔离夹具，不宣称生产联调或物理中文输入法验收。
- 复审发现的三项问题均已复核修复。文档与生成 OpenAPI 已同步；没有提交、推送、生产变更或日常数据库迁移。
