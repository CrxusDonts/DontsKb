# 工作区助手重构 Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans to implement task-by-task. 用户已授权自主设计、子 Agent review 和实现，不等待用户逐阶段审批。

**Goal:** 完成上下文明确、能力受限、结果可操作的工作区助手，并用真实 DeepSeek 验证业务工具。

**Architecture:** 保留 Pi Durable 与既有 Task/Proposal/Receipt。后端持久化 interaction 并同时过滤、校验工具；前端复用 BeUI 和公开 API，把来源、模式和交付物变成统一工作区。

**Tech Stack:** TypeScript、Nest、Pi 1.0.4、Drizzle/PostgreSQL、React、Tiptap、BeUI、Vitest、Playwright。

**Spec:** `docs/superpowers/specs/2026-10-09-contextual-assistant-design.md`

## Global Constraints

- Node >=22.22，固定 corepack pnpm 11.25.0；沿用 BeUI 与语义 token。
- 不改 `.env` 或输出凭据；模型仅使用合成材料；不访问生产或日常库进行测试。
- 严格 revision、草稿保护、不可变预览、显式采用、幂等回执和租约栅栏。
- 只新增迁移，公开契约修改后生成 OpenAPI；实现阶段保留本地改动，用户后续已授权全部提交并推送 main，按既有自动发布流程核验结果。

## Review Focus

- 半段、多段、重复文字及非文本选择：范围外正文和格式必须不变。
- 切换文章/会话、移除默认来源：冻结范围和未发送要求不得串线。
- 旧待确认建议与新问题并存：不得静默拒绝或误报保存。
- 提案调整、运行继续和刷新：能力范围与稳定审批身份不得丢失。
- 模型失败、超时、断流与参数修复：报告真实未完成结果，凭据不进入日志。

## Task 1: 后端交互契约与编辑范围

**Files:** agent-state.ts、agent-service.ts、agent-tools.ts、agent.dto.ts、agent.controller.ts、schema.ts、drizzle-agent-store.ts；新增 agent-interaction.ts、选区转换模块、增量迁移、相关 unit/http/integration。

**Interfaces:** SendAgentMessage 增加可选 mode、editTargetDocumentId、replyToTaskId；Run 增加 interaction；Task 增加 question。多份材料通过 editTargetDocumentId 指定唯一编辑目标，单一目标可以由服务端推导。AgentInteraction 服务端解析当前上下文并绑定 mode、documentId、baseRevision、selectionRanges。公开类型由 OpenAPI 生成。

- [x] 编写并运行失败用例：只读能力、目标越界、半段/重复选区、修订冲突、续跑/细化范围、公开默认 ask、历史恢复、pending 与只读并存、ask_user→replyToTaskId 的真实 waiting_input。
- [x] 实现可信范围建立、持久化/投影、工具白名单与执行校验、专用选区建议工具。
- [x] 运行受影响 API 测试、API check、生成 OpenAPI；在显式专用环境验证迁移/store。

## Task 2: UI/UX 与编辑器入口

**Files:** agent-provider.tsx、use-agent-conversation.ts、use-agent-panel-controller.ts、agent-composer.tsx、agent-conversation.tsx、agent-chat-shell.tsx、agent-panel.css、agent-attachments.tsx、selection-toolbar.tsx、document-editor.tsx；新增上下文/模式/材料选择模块及对应 browser/unit。

**Interfaces:** draft.mode 和发送 mode；selectionRanges+完整冻结上下文；显式默认来源与用户材料，绑定唯一编辑目标。

- [x] 编写并运行失败用例：当前稿命令绑定、来源移除、模式发送、多文选择、选区冻结、草稿同步保护、不静默拒绝旧提案。
- [x] 实现三种模式、来源条、材料picker、选区命令和范围显示；重整空态与结果层级，局部建议就地查看，完整审阅保留安全前提。
- [x] Chromium/WebKit 验证桌面和窄屏、焦点/历史/草稿/选区/审批；运行 Web check。

## Task 3: 分层 prompt 与工作方法

**Files:** agent-policy.ts、pi-agent-engine.ts、pi-work-methods.ts、resources/skills/*、agent-service.ts 的 prompt 组装边界；相关 policy/engine tests。

**Interfaces:** 稳定 policy、mode-aware 工作方法和可信 interaction 摘要；业务范围不由 prompt 授权。

- [x] 补充模式/上下文/工作方法加载测试并确认失败原因。
- [x] 精简公共规则、扩展三种工作方法、动态能力描述；保留冻结分页、引用、修复与权威完成判断。
- [x] 运行相关 unit、API check 与资源产物测试。

## Task 4: 真实模型业务评测

**Files:** tests/evals、tests/support、API test:agent-eval；必要的安全本地运行脚本。

**Interfaces:** 生产 PiAgentEngine + createAgentTools +真实 editor操作；内存端口只替代存储/文档/搜索，模型用本地 DeepSeek 配置。

- [x] 构建合成文章与可计算断言，先验证工具行为，再真实运行每个独立场景。
- [x] 覆盖草稿/分页/引用/三文综合/选区建议/调整/冲突与参数恢复；每场景300秒 abort和更长 testTimeout、finally终止，12模型请求/32工具上限；生产interaction/prompt factory与completion；运行器只传三项模型配置，总预算有上限。
- [x] 核心场景复跑；输出场景/工具/用量/耗时/业务断言，失败不输出原始 provider 异常或凭据。

## Task 5: 综合验收与交付文档

**Files:** docs/agent-runtime.md、docs/internal-agent.md、docs/testing-and-environments.md；此计划与实际验证报告。

- [x] 独立子 Agent 审查完整差异并修复阻塞问题。
- [x] 受影响测试、跨包 check、build、lint/format、diff检查；只在新增修改或未解决失败需要时重跑。
- [x] 记录实际 DeepSeek、浏览器、迁移验证与限制；明确未执行生产发布。

## 执行记录

- 初始工作区 main，干净。审查发现范围保护和真实工具 eval 缺口已纳入设计。
- 设计和计划由子 Agent 审查后开始并行实现；分配互不重叠的源码路径，集成和最终验收由主 Agent 负责。

- 设计审查修订：默认 ask；半段 UTF-16与建议稿范围变换；保存快照一致；只读与待确认并存；ask_user/replyToTaskId；卡片不直接采用；评测生产组装链路与终止预算。

- 实现与独立最终复核完成。API 全量 966、Web 全量 1,078、专用 PG 20、Chromium/WebKit 98、生产产物 5、依赖边界 3 均通过；类型、构建及静态检查通过。最后文字修改另外运行 116 个受影响测试。
- 七个真实模型场景完成定向复跑；最后集成轮 6/7，通过来源修复时保留全部交付内容的通用规则，三文综合再复跑 2/2 通过。未放松断言，完整失败与修复记录见 [验证报告](../reports/2026-10-09-contextual-assistant-verification.md)。
- 最后 review 修正了来源验收在压缩历史后的可信边界：以当前 Submission 原始输入 entry 为起点，缺失边界不得扫描历史或静默完成；同时验证阅读子锚点与 blocked 收尾。
- 专用测试 PostgreSQL 已停止并保留数据，5198 UI 隔离预览保留；未改日常/生产库、未改 .env，未提交、推送或部署。
- 实现验收之后，用户授权全部提交和推送；交付阶段核对当前差异与远端 main，提交重构、合并 main，并跟进 CI 和自动部署。
