# 独立个人 Agent 与 AgentScope 接入边界

[文档导航](README.md)

当前优先完成知识库，Agent 详细设计与实现延后。本页保留长期方向，不作为知识库首版前置条件；不为此继续扩展模块、运行时或审批框架。见 [ADR 0005](decisions/0005-knowledge-first-fresh-start.md)。

用户已选定 AgentScope Java 2。候选 `agentscope-harness` 版本在根 `pom.xml` 的 `agentscope.version` 中登记，目前未进入应用类路径，未创建 Agent，也未发起模型请求。

编码 Agent 的仓库规则见根 [AGENTS.md](../AGENTS.md)；本页描述产品中的个人 Agent。

## 产品定位与设计方向

用户已明确：最终要形成独立的个人 Agent，知识库聊天界面只是入口之一，知识库功能只是其可调用能力之一。

建议 Agent 独立拥有会话、任务、执行状态、审批和事件，身份复用个人后端的账号体系。会话不强制绑定知识库文档或工作区，业务上下文按需附加并验证权限。未来独立 Agent 界面和其他应用入口复用同一套 Agent 能力；记忆、主动任务和入口范围仍需单独设计，不视为已经确定的功能清单。

模块建议命名为 `agent`。核心不直接依赖知识或收集实现；业务工具适配器由组装层连接 Agent 接入契约与业务公开入口，规则仍由所属业务执行。具体依赖建议见[首批模块方案](designs/backend-modules.md)。

独立产品能力不等于已经选择独立部署或独立仓库。当前继续采用模块化单体，运行拓扑若要改变需另行确定。

## 资料与实现顺序

从[官方 Java 2 文档](https://java.agentscope.io/)、[对应发布版本](https://github.com/agentscope-ai/agentscope-java/releases)和[源码](https://github.com/agentscope-ai/agentscope-java)核对 API。主分支示例可能早于或晚于 Maven 正式版，不直接视为兼容证明。

架构讨论应确定 Harness 与业务工具的边界、用户/工作区/会话身份、模型 Provider、持久化、后台执行和事件协议。优先复用框架已经提供的能力；状态恢复与外部副作用仍需应用验证。

## 需要证明的行为

- 无模型密钥也能运行确定性的默认测试。
- 工具基于可信服务端身份执行，不能依赖模型提供的 userId/workspaceId 作为授权。
- 同一请求重复提交、取消与重试不会重复执行不可幂等业务写入。
- 审批等待、客户端断线、服务重启分别具有可解释的状态和恢复路径。
- 模型事件转换为稳定的产品事件，前端无需依赖框架内部对象。
- 内容修改通过已实现的[对外内容操作](features/content-operations.md)契约执行，保留并发版本、历史与引用规则。

上述为接入验收需求，尚无对应业务实现或已通过的验收声明。确定模型 Provider 时再配置受控凭据；默认 CI 不调用真实模型。
