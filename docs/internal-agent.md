# 内置个人 Agent

当前实现为backend/ Java 模块化单体的 agent 模块，使用 AgentScope Java 2.0.5。Web 页面与情境侧栏只消费 Java 任务、审批和 SSE 契约；旧 Nest/Pi、旧会话 provider、选区命令事件与自动 AI 富化已退役。

Agent 使用当前正式入口，不再保留开发预览或阶段门禁。未配置真实模型时显示不可用，不用静态或合成回答冒充真实能力。

实际能力、配置、审批/回执、MCP/记忆、恢复及验证边界统一见 [Agent 运行说明](agent-runtime.md)。系统设置里的 Agent 分类管理记忆、连接与授权；模型服务支持多个个人配置、会话选择和个人默认模型，凭据在服务端加密保存。

[已确认设计](superpowers/specs/2026-11-07-agent-redesign-design.md) 描述目标，不代表所有能力都已上线。旧实现只能从 Git 历史读取，不能作为当前用户指南。
