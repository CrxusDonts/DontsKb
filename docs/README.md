# DontsKb 文档

[项目首页](../README.md) · [Java 后端文档](../backend/docs/README.md) · [公开 API](../backend/backend-app/src/main/resources/static/openapi.yaml)

第一次使用可以从[写一篇文章](user-guide.md)开始。想在自己的机器上运行，请看[本地全栈启动](development.md#本地全栈启动)。准备长期使用时，先读[部署和备份](operations.md)。

## 跟着一篇 Pi Agent 笔记读代码

[这篇笔记](examples/pi-agent-loop.md)从一段日志追问「为什么会出现两次 `turn_end`？」。下面按它在 DontsKb 里的经历排列。每个问题都可以单独读。

| 遇到的问题 | 读完能分清什么 |
| --- | --- |
| [卡片已经收下，为什么摘要还是空的？](captures-api.md) | 原始输入、网页快照和模型理解分别在什么时候完成 |
| [改一句话，怎样保住时序图？](content-changes-api.md) | 预览、提交和重复请求的回执各自保证什么 |
| [Agent 已经存了第 8 版，为什么还在排队？](agent-protocol.md) | HTTP 确认、任务状态和事件流的关系 |
| [保存时又敲了一行，哪一版会留下来？](document-save.md) | 连续编辑、另一台设备抢先保存和手工检查点的区别 |
| [图片传完了，手机为什么还看不到？](assets-api.md) | 文件上传、附件确认和文章引用之间还差哪一步 |
| [又改了一稿，同事和博客读者看到的一样吗？](personal-blog.md#同一篇笔记三个人看到哪一版) | 哪些入口跟着保存更新，哪些要重新发布 |

## 使用工作区

| 我想做什么 | 从哪里开始 |
| --- | --- |
| 收下网页和图片，再把零散的想法写成文章 | [收集卡片](capture-cards.md) · [浏览器扩展](../apps/browser-extension/README.md) · [Android 分享](android.md#系统分享与本地文件) |
| 找一篇旧文、对照两个版本、恢复误删内容 | [导航、搜索与历史](navigation-and-history.md) · [导入、导出与回收站](imports-and-trash.md) |
| 把一篇文章交给别人阅读 | [发送实时分享链接](personal-blog.md#单篇分享) · [发布博客快照](personal-blog.md) |
| 了解产品适合哪些场景 | [产品共识](product.md) · [工作区设计](design/design-system.md) · [视觉规范](../DESIGN.md) |

## 理解个人 Agent

1. [从第一次提问到一次真实写入](internal-agent.md)讲模型配置、工具调用、人工确认，以及一份改稿经过哪些代码。
2. **[一次 Agent 改稿，前后端怎样配合](agent-protocol.md)** 用通信时序图、任务状态机和[一组报文](examples/agent-edit.json)，讲清为什么文章保存后任务还在排队、断线后怎样接着读。
3. [客户端交互](agent-frontend.md)讲草稿、排队、执行记录和产物预览。需要查路径、字段和事件时，打开[接口与事件速查](agent-runtime.md#公开-http-api-与-sse-事件协议)。
4. [服务端执行](../backend/docs/agent-runtime.md)讲后台任务、模型循环、租约、预算和持久化。[系统提示词](../backend/agent/src/main/resources/agent-prompts/personal-agent-v3.md)和[工具目录](../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/AgentTool.java)可以直接对照代码阅读。

| 专题 | 重点 |
| --- | --- |
| [上下文压缩](designs/agent-context-compaction.md) · [个人记忆](designs/agent-layered-memory.md) | 当前任务怎样控制长度，跨会话又能想起什么 |
| [只读子任务](designs/agent-subagents.md) · [执行过程](designs/agent-execution-panel.md) | 怎样并行读资料、查看步骤和停止任务 |
| [远程 MCP](designs/agent-mcp-connections.md) · [代码沙箱](../backend/docs/features/agent-sandbox.md) | 哪些授权会交给工具，文件和脚本在哪里运行 |
| [CLI 使用指南](cli.md) · [工具契约审计](designs/agent-tool-contract-audit.md) | 外部编码助手如何接入，CLI 与内置工具有哪些区别 |

## 找到代码

[架构与数据模型](architecture.md)解释各端如何共享编辑器和后端。[接口边界](client-backend-boundary.md)说明契约由谁维护。

- 应用有 [Web](../apps/web/README.md)、[Flutter](../apps/flutter_client/README.md)、[编辑器宿主](../apps/editor-host/README.md)、[CLI](../apps/cli/README.md) 和 [DontsTool 插件](tool-plugin.md)。
- 共享包包括 [UI 组件](../packages/ui/README.md)、[块编辑器](../packages/editor/README.md)、[API 客户端](../packages/api-client/README.md) 和 [TypeScript SDK](../packages/sdk/README.md)。
- 服务端从 [Java 应用](../backend/README.md)进入，按需查[模块职责](../backend/docs/architecture.md)、[HTTP 契约](../backend/docs/contracts.md)与[技术决策](../backend/docs/decisions/README.md)。
- 处理数据时，先看[正文格式](content-contracts.md)和[文档变更](content-changes-api.md)，再查[收集接口](captures-api.md)、[附件接口](assets-api.md)与[媒体生命周期](media-operations.md)。

## 开发与维护

| 场景 | 文档 |
| --- | --- |
| 在本机开发 | [全栈开发](development.md) · [Java 环境与配置](../backend/docs/development.md) · [Android 构建](android.md) |
| 验证和提交修改 | [测试与隔离环境](testing-and-environments.md) · [后端测试](../backend/docs/testing.md) · [提交规范](commit-convention.md) · [仓库协作约定](../AGENTS.md) |
| 改了功能，怎样让说明和样例跟上 | [写作与维护](documentation.md) · [协议样例检查](documentation.md#让例子接受检查) |
| 部署或迁移 | [运维手册](operations.md) · [生产构建与部署](../backend/docs/production-deployment.md) · [联合备份与恢复](../backend/docs/operations.md#停写式联合备份与空目标恢复) |

<details>
<summary>历史设计记录</summary>

[早期组件](components.md)、[工作区表面](ui-surfaces.md)、[Node 与 Pi 阶段的架构审查](internal-agent-architecture-review.md)和[早期路线图](agent-cli-roadmap.md)记录了旧方案。核实现行行为时请对照源码、OpenAPI 与对应测试。

</details>
