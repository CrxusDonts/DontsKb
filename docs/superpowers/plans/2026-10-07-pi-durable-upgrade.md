# Pi Durable 1.0.4 升级实施计划

**Goal:** 升级实际 Pi 运行代码及在线 PiAgent 文章，同时保持任务、审批、恢复和保存事实。

**Architecture:** 官方 Durable Harness/Conversation/Submission/Task 承担执行，新增 PostgreSQL 原子日志 Storage 适配；应用边界保持 AgentEngine。旧 Pi 执行表按用户明确授权删除；不做历史转换和旧接口兼容。业务数据保留。

**Tech Stack:** TypeScript、NestJS、Drizzle/PostgreSQL、Pi Durable/pi-ai/Chord 1.0.4、Vitest。

**Spec:** [设计](../specs/2026-10-07-pi-durable-upgrade-design.md)。用户已授权运行代码及文章升级；按仓库要求，本轮不自动提交、推送或部署。

**约束:** 不覆盖无关工作；不读写日常/生产测试数据库；不打印凭据；新增增量迁移；原子持久提交先于可见状态；保留单 Run 所有权和预算。

**Review focus:** 重复输入幂等、工具恢复身份、完成检查重入、过期写入者拒绝、业务数据保留。

## 1. 固定依赖与工具契约

- 固定 pi-ai、pi-durable、Chord 1.0.4；只在确有消费者时保留 agent-core。
- 工作方法工具迁移至 defineTool；工作方法资源沿用原文件。
- 用最小相关用例验证 schema 校验与资源打包，不引入第二套模型循环。

## 2. PostgreSQL Storage 与升级

- 先编写新版提交原子性、恢复与 fencing 的失败用例。
- 新增日志存储 schema、迁移和 Storage 实现。
- 新版 PiStorageProvider 返回 Storage，保证 minted ID 和 commitSeq 跨 reopen 唯一。
- 新增迁移清除旧执行存储、终止旧 active Run，并验证业务材料和待确认建议稿保留。
- 在本轮独占测试数据库运行 Storage 契约与迁移检查。

## 3. Durable 运行适配

- 先迁移接入测试，验证重复 Run、恢复与结束反馈缺项。
- 接入 Harness.open/root、当前模型与工具配置、submit/wait。
- 接入可信请求状态、结束检查、顺序工具与稳定 task ID。
- 连接事件、watch、取消、预算及安全传输；final answer 只在权威提交后发布。
- 单元与真实 PostgreSQL 引擎测试覆盖成功、失败和恢复路径。

## 4. 综合验证和文档

- API 类型检查、Agent 单元/HTTP/集成回归、API 生产产物与边界检查。
- 更新运行与测试说明，记录实际执行结果和限制。
- 检查相关差异及 git diff --check；修复本次引起的失败。

## 5. 在线文章

- 更新大纲、正文和图，使其统一介绍最新 Pi。
- 读取最新正文与修订、保存结构化备份；局部修改，保留无关块身份。
- prepare → preview；检查结构、来源与 Mermaid 渲染后 commit。
- 读回正文与修订，核对预览和最终内容一致。

## 当前完成与验证（2026-10-07）

已直接接入官方 Pi Durable 1.0.4，并固定 pi-ai/Chord 1.0.4；无消费者的 pi-agent-core 依赖和旧自定义上下文裁剪已移除。PostgreSQL 日志采用 JSON 文本，保留官方契约要求的孤立 UTF-16 surrogate。旧 Session provider 已删除。业务 Task、材料、建议稿和审批仍由现有应用负责。

运行故障回归修复了关键钩子抛错后官方运行仍可能保存 done 的情况：验收失败保持待恢复边界；恢复中的答案变化必须重新验证；已保存反馈通过固定 generation memo 重用。独立审核重跑了同 Run 故障恢复，未发现剩余 P1/P2。

- API 单元和 HTTP 全套：95 个文件、875 个用例通过。
- 引擎/存储最终专项：23 个单元用例通过。
- 全新独占 PostgreSQL 的 Agent 与升级集成：5 个文件、45 个用例通过，其中包含官方 Storage conformance。
- 新数据库完整迁移链通过，0020/0021 SQL 哈希与测试库迁移记录一致。并行采集功能的 tool_scope 迁移保持在 0021，未混入 Pi 的 0020。
- API 源码及测试类型检查、TypeScript 弃用检查（466 个源文件）、架构边界检查、相关 Biome check、git diff --check 通过。
- API 构建及 5 项隔离生产产物启动/资源/配置检查通过。
- 在线文章修订 18：删除 DontsKb 旧实现对照，统一讲解最新 Pi；7 幅 Mermaid 渲染通过；119 个无关根块原样保留，保存正文与预览完全一致。

数据库验证使用本轮新建的隔离服务和测试库，不使用日常/生产数据库。代码未提交、推送或部署；生产执行记录尚未运行清理迁移。存储仍按完整日志恢复，未实现物理日志压缩；没有运行真实供应商模型或生产恢复演练。
