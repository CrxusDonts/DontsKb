# Agent 提示词维护

产品提示词统一在 [`agent/src/main/resources/agent-prompts/`](../../agent/src/main/resources/agent-prompts/README.md) 维护，使用版本控制中的 UTF-8 Markdown；不用在 `HarnessFactory`、完成检查或记忆适配器中编辑长字符串。

## 加载与生效

`AgentPrompt` 是资源路径和模板参数的类型化目录。新增文件必须登记到该目录，未登记的 Markdown 不会被自动扫描或作为系统规则加载。`AgentPrompts` 在应用启动时读取完整目录并创建不可变文本集合，`AgentPromptConfiguration` 将该集合注册为非懒加载 Bean；即使 Agent 入口关闭，也不会等到第一个请求才发现资源漏包。静态工厂和 Spring 执行入口使用同一份集合，不逐请求读磁盘。

Markdown 随模块打包到 JAR；修改后运行 `./mvnw verify` 并重启匹配的新构建。当前不提供外置目录覆盖、热更新或设置页编辑，不从用户附件、工作区目录或任务材料加载系统规则。现有运行进程不会因为修改源码中的 Markdown 而改变提示词。

缺件、空白、非法 UTF-8、读取失败、未知或缺失的具名参数均明确失败，没有隐藏的旧提示词回退。文件末尾空白会移除，其余内容保留，包括 Markdown 标题和列表。

## 内容职责

统一入口依据任务受理时冻结的工具契约选择主规则：在途 v1 使用 `personal-agent.md`，新任务 v2 使用 `personal-agent-v2.md`；v2 按版本引用与 verification 完整性指导候选准备、修正和批准。需要执行环境时以空行分隔并拼接 `sandbox.md`；角色只在主规则声明，后者只描述已提供工具的用法，不激活环境或授予权限。历史受限任务入口保留对应角色文件；`completion/` 包含完成检查、范围、判断标准与纠正反馈；`context/` 提供未完输出、冻结材料、执行输入和实时个人记忆的固定说明。无冻结材料时不注入空材料消息。目录内 README 给出完整分组。

模板变量写作 `{{name}}`，必须与枚举声明和 Java 调用的参数集合一致。替换只进行一次，动态材料中的同形标记、反斜线和 `$` 都按数据保留。任务目标、上下文 JSON、回执、owner 和当前设备会话仍由 Java 按原边界传递，不缓存到共享提示词中。

工具参数描述与 schema 属于公开工具契约，继续留在对应类型及工具实现旁。工具 ACL、租约、预算、取消和正式审批不能通过修改 Markdown 绕过。可信 Skills 仍由既有 `agent-skills/` 分发。

## 验证

`./mvnw -pl agent,backend-app -am -Dtest='PromptResourceContractTest,AgentPromptsTest,CompletionReviewerTest,Harness204Test,UnifiedHarnessTest,PersonalMemoryTest,ArchitectureTest,OpenApiContractTest' -Dsurefire.failIfNoSpecifiedTests=false test` 检查资源打包、缓存、失败分支、一次性参数替换、Spring 启动和真实 Harness 装配；无需模型密钥。

v2主规则的沟通说明也须遵守v2工具契约：内部元数据用语义名称说明，不把废弃字段名重新列入主规则。`CandidateEngineTest`保留旧字段排除断言，并实际运行准备、校验拒绝、审批恢复和回执链路。

提示词内容有意修改时，应结合相应 Harness 用例检查影响。确定性传输验证只能证明协议、工具及业务链路，不能冒充真实模型输出质量验收。
