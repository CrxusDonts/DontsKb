# Agent 提示链路优化实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan inline with TDD and one final independent review.

**Goal:** 按已批准的修订设计，在当前 backend 实现按冻结能力组合的提示、结构化上下文和一次性末置结算反馈。

**Architecture:** 继续使用类型化 AgentPrompt 与启动缓存；纯组合器从已校验能力快照选择片段。现有工具、授权、回执、租约与模型 SDK 保持原契约。

**Tech Stack:** Java 25、AgentScope 2.0.5、JUnit/AssertJ、官方 Responses 模型与本地 HTTP stub。

**Spec:** [修订设计](../specs/2026-11-15-agent-prompt-design.md)

## Global Constraints

- 按用户要求在当前 backend 修改，不切换工作树，不覆盖其他 Web/部署修改；不提交、推送或部署。
- 不新增工具权限、公开 API、数据库迁移、模型调用阶段或 SDK 补丁。
- 内置组合不含执行能力最多 3000 Unicode 码点，含执行能力最多 3800；反馈最多 300。
- 当前 v2 收集读写与候选放弃必选；HTML-only 无图形指导；无个人技能无技能加载指导。
- 动态上下文由 JsonUtils 序列化为 contextKind/data，保留原消息顺序、角色、实时记忆与检查点边界。

## Review Focus

- 非法能力半组不能借组合规则获得可用工具；旧测试工厂不得让生产入口绕过冻结快照。
- 作品类型顺序及组合不依赖 Set 迭代；HTML-only 与个人技能关闭路径均测试。
- 用户数据包含引号、模板符号、标签、非 BMP 字符时完整保留为数据。
- 末置反馈只消费一次、不持久化，恢复后工具调用与返回配对保持；用原生 HTTP 请求验证。
- 校验和回归只证明传输/业务契约；真实模型质量、成本与缓存改善必须有独立真实评测证据。

### Task 1: 组合器、资源与正式入口

**Files:** 新增 AgentPromptComposer、能力 Markdown、AgentPromptComposerTest；修改 AgentPrompt、HarnessFactory、AgentScopeEngine、SandboxExecution 和旧文案断言。

**Interfaces:** 消费 CapabilitySnapshot；产出 `AgentPromptComposer.compose(CapabilitySnapshot)` 的系统字符串，正式工厂接收该快照。

1. 写组合测试：最小/全能力、HTML/图形、技能开关、非法快照、稳定顺序、字数预算。
2. 运行受影响 Maven 测试，确认缺少组合器而失败。
3. 实现组合、资源和生产入口；旧的显式工具工厂保留原测试入口语义，复用同一规则装配。
4. 重跑新组合与 UnifiedHarness/资源测试，检查实际装配的工具和系统提示。

### Task 2: 上下文数据包络与结算反馈

**Files:** 新增 PromptContextData、PromptContextDataTest、SettlementFeedbackTest；修改 initialInput、PersonalMemoryContext、SettlementFeedback、上下文与反馈资源。

**Interfaces:** `PromptContextData.render(AgentPrompt, Object)` 生成固定类型的数据包络；SettlementFeedback 保持原 Signal，临时 SYSTEM 末置。

1. 先写编码和消息级测试，并确认旧行为不能满足。
2. 实现 JSON 包络和反馈位置/资源，不改持久化、工具或触发次数。
3. 在官方 Responses 模型的本地 stub HTTP 验证反馈位置、工具配对及一次性/不持久化。
4. 运行 PromptContext、PersonalMemory、Candidate/审批恢复与结果投影回归。

### Task 3: 验证、维护文档与交付

**Files:** 更新 backend 提示维护文档、资源 README、设计状态；保存本次验证报告与评测场景入口。

1. 固定 28 场景及断言说明，区分确定性验证与真实模型对照。
2. 运行受影响测试和 backend verify；若触及恢复协作，运行隔离的 UnifiedAgentIT/现有验收入口。
3. 检查真实模型评测环境；无明确专用配置时说明具体缺项，不读取日常库、.env 或用合成模型冒充真实评测。
4. 一次独立审查完整差异；修复必要问题并重跑受影响验证。
5. 检查文档链接、git diff --check，报告实际结果和限制；保留未提交改动供用户审阅。
