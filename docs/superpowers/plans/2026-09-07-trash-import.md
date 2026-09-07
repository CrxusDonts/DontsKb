# 回收站与 Markdown 批量导入 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** 提供可恢复的页面删除及带预览的 Markdown/附件批量导入。
**Architecture:** Knowledge 负责原子生命周期与批次写入；Imports 模块负责文件解析和资源映射；Web 复用统一鉴权 API、保存保护及静默工作区样式。
**Tech Stack:** TypeScript、NestJS、Drizzle/PostgreSQL、React、Tiptap、fflate。
**Spec:** docs/superpowers/specs/2026-09-07-trash-import-design.md

## Global Constraints

- 不覆盖用户页面或清理历史/附件；新增增量迁移，不重写基线。
- 本地草稿先保存；鉴权复用现有 Bearer 客户端，不记录凭据。
- 输入 20 MiB、解压 64 MiB、100 页面，附件沿用现有上限。

## Task 1: 页面生命周期 API 和批量事务基础

Files: knowledge domain/application/infrastructure/interfaces、db schema+新增 migration、对应 API tests。
Interfaces: GET /documents/trash 返回树字段和 trashedAt；POST /documents/:id/trash、POST /documents/:id/restore，body {baseRevision}，返回 DocumentResponse。DocumentWrite.tags 可选字符串数组，在现有事务内持久化；KnowledgeModule 导出 DOCUMENT_WRITE_PORT。

- [x] 先写失败行为测试：子树批次删除恢复、并发修订、此前独立删除、父页面失效。
- [x] 领域实现状态与时间批次，迁移增加字段；读写过滤 trashed，现有 mutateTree 增加显式含回收站选项供恢复，默认行为不变。
- [x] 为 DocumentWrite.tags 增加原子标签写入；验证失败事务整体回滚。
- [x] 跑针对性单元/HTTP 与真实 PG 集成，并提供审查记录。

## Task 2: 导入 API

Files: 新 modules/imports、app module 接线、editor Markdown codec 的可选解析映射上下文、对应 tests。
Interfaces: 使用设计文档 multipart 路由/响应；消费 Task 1 的 DocumentWrite.tags 与导出的 DOCUMENT_WRITE_PORT，默认 mutateTree 使用 active 树。

- [x] 写失败测试：MD、导出 ZIP 和普通 ZIP 的预览/创建、重名新建、相对内链附件、异常归档。
- [x] 实现有界 ZIP 文件解析与 manifest 校验；解析保留包内链接信息并映射新 ID，预览无写入。
- [x] 校验并存储附件，通过已有 mutateTree 一次提交所有页面、历史与标签。
- [x] 跑解析器/服务/HTTP 测试和真实 PG/附件验证，并审查。

## Task 3: Web 操作与端到端验证

Files: features/workspace、features/documents、新增 features/imports/trash、对应 unit/e2e。
Interfaces: 消费上述已生成 OpenAPI；账号菜单导入/回收站，页面菜单删除。

- [x] 写失败组件测试：先保存再删除、取消、错误、恢复与预览后确认导入。
- [x] 实现可访问对话框，限制重复提交并保留错误状态；成功刷新树与相关查询。
- [x] 使用真实 Chromium/WebKit 验证父子删除恢复及 ZIP 导入、内链附件。

## Task 4: 集成交付

- [x] 生成 OpenAPI/client；更新 README、测试说明、功能说明及验收报告。
- [x] 独立整体代码审查，修复发现，执行无缓存 test/check/build 及 artifact/backup/tooling。
- [x] 检查 git diff --check，只提交本轮文件；合入 main 后推送。遵循既有推送部署流水线并核实结果。
