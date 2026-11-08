# 内置个人 Agent

当前实现为同级 Java 模块化单体的 agent 模块，使用 AgentScope Java 2.0.4。Web 页面与情境侧栏只消费 Java 任务、审批和 SSE 契约；旧 Nest/Pi、旧会话 provider、选区命令事件与自动 AI 富化已退役。

生产开关保持关闭，本地开发可显式设置 VITE_AGENT_PREVIEW=true。未配置真实模型时显示不可用，不用静态或合成回答冒充真实能力。

实际能力、配置、审批/回执、MCP/记忆、恢复及验证边界统一见 [Agent 运行说明](agent-runtime.md)。系统设置里的 Agent 分类管理记忆、连接与授权；模型配置仍由服务端环境提供，不恢复旧模型设置接口。

[已确认设计](superpowers/specs/2026-11-07-agent-redesign-design.md) 描述目标，不代表所有能力都已上线。旧实现只能从 Git 历史读取，不能作为当前用户指南。
