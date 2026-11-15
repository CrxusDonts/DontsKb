# Agent 提示词维护

产品提示词统一在 [`agent/src/main/resources/agent-prompts/`](../../agent/src/main/resources/agent-prompts/README.md) 维护，使用版本控制中的 UTF-8 Markdown；不用在 `HarnessFactory`、完成检查或记忆适配器中编辑长字符串。

## 加载与生效

`AgentPrompt` 是资源路径和模板参数的类型化目录。新增文件必须登记到该目录，未登记的 Markdown 不会被自动扫描或作为系统规则加载。`AgentPrompts` 在应用启动时读取完整目录并创建不可变文本集合，`AgentPromptConfiguration` 将该集合注册为非懒加载 Bean；即使 Agent 入口关闭，也不会等到第一个请求才发现资源漏包。静态工厂和 Spring 执行入口使用同一份集合，不逐请求读磁盘。

Markdown 随模块打包到 JAR；修改后运行 `./mvnw verify` 并重启匹配的新构建。当前不提供外置目录覆盖、热更新或设置页编辑，不从用户附件、工作区目录或任务材料加载系统规则。现有运行进程不会因为修改源码中的 Markdown 而改变提示词。

缺件、空白、非法 UTF-8、读取失败、未知或缺失的具名参数均明确失败，没有隐藏的旧提示词回退。文件末尾空白会移除，其余内容保留，包括 Markdown 标题和列表。

## 内容职责

正式统一任务由 `AgentPromptComposer.compose(CapabilitySnapshot)` 从已冻结、已校验的目录组合主规则和能力模块，随后交给 `HarnessFactory`。不重新读取当前连接/技能配置补权限。`personal-agent-v2.md` 只维护角色、推进、证据和沟通原则；`capabilities/` 维护知识、候选、作品、收集、连接、Tavily、个人技能和结果恢复的跨工具流程。顺序固定，片段各出现一次，作品类型固定排序。

当前 v2 必须具备收集读写、候选放弃与结果恢复；不支持只读收集半组。作品开启时放弃工具必选。HTML 只注入结构校验说明，图形才注入相应图片检查；无个人技能时不注入技能加载指导。`sandbox.md` 只在冻结的执行能力存在时加入，不激活环境或授予权限；普通问题仍可零实例完成。组合预算为无执行 3000、含执行 3800 Unicode 码点，测试防止增长，不截断规则。SDK 技能目录、工具 schema 和动态消息另行计量。

`context/` 由 `PromptContextData` 以 `contextKind`/`data` JSON 编码工作集、未完输出、选定材料、执行输入和实时记忆；字符串正确转义，对象不二次编码。固定来源类型不是授权或防注入保证。初始消息顺序不变；恢复不重复注入历史，记忆仍在每次请求临时读取。无材料不加空消息。

`completion/response-language.md` 由原生 `ResponseLanguage` 中间件在每次模型请求末尾临时重申中文过程、审批引导和答复；原文引用、代码及用户要求的外语作品保留。它不翻译/改写模型输出，不进入用户目标或持久原生历史。模型仍须通过真实用例验证遵循情况。

`completion/settlement-feedback.md` 在现有结算重试触发时，作为语言指令之后的末尾临时 SYSTEM 消息使用；一次性消费，不保存为用户消息，不重排工具调用与结果。指导模型处理已有精确引用，不能泛化为作品有独立 apply 工具。统一 AGENT 仍不调用旧 `CompletionReviewer`；产品结算和主模型目标核对不等于独立语义审查。旧受限角色与复核文件仅供现有隔离入口使用，已不存在的 v1 文件不作为维护入口。

模板变量写作 `{{name}}`，必须与枚举声明和 Java 调用的参数集合一致。替换只进行一次，动态材料中的同形标记、反斜线和 `$` 都按数据保留。任务目标、上下文 JSON、回执、owner 和当前设备会话仍由 Java 按原边界传递，不缓存到共享提示词中。

工具参数描述与 schema 属于公开工具契约，继续留在对应类型及工具实现旁。工具 ACL、租约、预算、取消和正式审批不能通过修改 Markdown 绕过。可信 Skills 仍由既有 `agent-skills/` 分发。

## 验证

`./mvnw -pl agent,backend-app -am -Dtest='AgentPromptComposerTest,PromptContextDataTest,SettlementFeedbackTest,PromptRequestTransportTest,PromptResourceContractTest,AgentPromptsTest,PromptContextTest,UnifiedHarnessTest,PersonalMemoryTest,ArchitectureTest,OpenApiContractTest' -Dsurefire.failIfNoSpecifiedTests=false test` 检查资源打包、缓存、失败分支、一次性参数替换、Spring 启动和真实 Harness 装配；无需模型密钥。

v2主规则的沟通说明也须遵守v2工具契约：内部元数据用语义名称说明，不把废弃字段名重新列入主规则。`CandidateEngineTest`保留旧字段排除断言，并实际运行准备、校验拒绝、审批恢复和回执链路。

提示词内容有意修改时，应结合相应 Harness 用例检查影响。确定性传输验证只能证明协议、工具及业务链路，不能冒充真实模型输出质量验收。

本次实现与验证结果见 [2026-11-15 提示链路验证](../verification/2026-11-15-agent-prompt.md)。真实模型对照按产品设计中的 28 场景另行执行；合成 HTTP 传输不证明模型质量、成本或缓存改善。

网页全文与减少冗余工具往返的后续验证见[修复记录](../verification/2026-11-15-agent-web-reading.md)。
