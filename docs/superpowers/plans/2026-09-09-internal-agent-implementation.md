# 内置 Agent 实施计划

> **For agentic workers:** 使用 superpowers:subagent-driven-development 按任务推进，关键边界验证优先，不追求穷尽覆盖。

**Goal:** 交付内置 Pi 助手、设置、持久历史、审批写入和 Langfuse Cloud 追踪。

**Architecture:** NestJS 模块化单体承载运行，PostgreSQL 为业务事实来源。Pi 事件通过薄适配层导出 Langfuse，React/assistant-ui 使用统一鉴权与公开契约。

**Tech Stack:** Node 22、Pi Agent Core/AI、React、assistant-ui、Drizzle、Langfuse Cloud、Tavily。

**Spec:** ../specs/2026-09-09-internal-agent-design.md 与配套 UI/UX 设计。

## 全局约束

- 保留工作区、编辑会话和本地草稿；未确认不得正式写入。
- 密钥仅后端使用，私有环境文件不提交，不打印云端原始错误或授权信息。
- 云端追踪故障不影响业务；Tavily 未配置时明确禁用。
- 数据库增量迁移，HTTP 更改生成 OpenAPI；不改已有迁移。

## 任务

- [x] 设置模块：modules/settings 提供经过验证的配置、加密凭据、安全 DTO 与端点策略；测试密钥不回显与配置校验。
- [x] 追踪适配：modules/agent/application/agent-observer.ts 与 infrastructure/langfuse-agent-observer.ts 提供最小运行/模型/工具/应用步骤观测，测试映射和故障隔离。
- [x] Agent 持久化和运行：modules/agent、db/schema.ts 与增量迁移，保存会话/消息/事件/提案；Pi 工具复用知识应用服务；确认复用修订和幂等提交；取消/重启保留真实状态。
- [x] 公开 HTTP 契约：Agent 历史、消息、事件、确认和恢复接口，统一鉴权；生成 api-client 契约。
- [x] Web 设置与助手：features/settings、features/agent，复用工作区控件和 assistant-ui；历史、上下文、状态、预览审批、响应式与草稿协调。
- [x] 集成验收：必要类型和构建检查、关键行为测试；隔离数据库和浏览器关键路径；无业务数据的 DeepSeek / Langfuse 联通验证；更新说明与实际限制。

## 决策记录

- 用户允许实际模型与 Langfuse 接入并提供凭据；仅作本地配置和少量无业务数据的验证。
- 采用隔离工作树 codex/internal-agent，保留 main 上设计修改，不自动推送或部署。
- 用户随后提供 Tavily 密钥；已写入忽略提交的私有环境文件，并完成少量公共网页检索验证。

## 实施结果与边界

- 工作区设置以单行加密配置保存。原会话聚合方案已被后续[关系存储拆分计划](2026-09-09-agent-relational-storage.md)替代：消息、上下文、运行、步骤、提案与检查点分别持久化。
- 已完成 Responses 文本/图片、知识库工具、Tavily 检索、持久历史、预览确认、页面生命周期、重启队列和未知回执恢复。实际确认后，后续模型可通过 `read_change_receipts` 核实应用回执。
- 单会话消息暂整体读取（约 1,000 条上限）；历史搜索定位会话，尚无命中消息定位。细粒度事件七天保留为会话读取时清理。正文追踪仍禁用；不提供任意代码执行。
- 实际验证和未覆盖边界见 [验收记录](../../internal-agent-acceptance.md)，配置与使用见 [内置助手](../../internal-agent.md)。本次未合并、推送或部署。
