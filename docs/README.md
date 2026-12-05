# 文档中心

[返回项目首页](../README.md) · [后端文档中心](../backend/docs/README.md) · [编码代理协作指南](../AGENTS.md)

> [!NOTE]
> 这里汇总 DontsKb 全仓的专题文档。核实系统行为时，以当前代码和公开 OpenAPI 契约为最高依据，其次查阅下方专题与可执行测试；改动功能时同步更新对应文档。

## 产品与使用

| 文档 | 适合查阅的内容 |
| --- | --- |
| [产品与工程共识](product.md) | 产品定位、体验原则、核心数据对象与取舍顺序 |
| [使用指南](user-guide.md) | 日常操作说明：导航、首页活动、编辑、收集箱、助手、博客与登录 |
| [收集箱](capture-cards.md) | 多端录入、网页正文快照、后台 AI 摘要、时间线追记与一键转文章 |
| [收藏、搜索筛选与版本对比](navigation-and-history.md) | 收藏与最近访问、组合筛选搜索，以及历史差异对比与恢复 |
| [导入与回收站](imports-and-trash.md) | Markdown / HTML / ZIP 预览导入、工作区导出，以及软删除和恢复 |
| [个人博客](personal-blog.md) | 独立博客站点、AI 拟定发布资料、封面与预览确认、HTML 作品内嵌 |

## 多端与设计系统

| 文档 | 适合查阅的内容 |
| --- | --- |
| [Native 设计系统](design/design-system.md) | Native 液态玻璃全端 Token、`@dontskb/ui/kit/*`、Flutter 原语与画廊（母本见 [DESIGN.md](../DESIGN.md)） |
| [Web 工作区](../apps/web/README.md) | React 与 Tiptap 工作区的本地启动、目录入口和验证方式 |
| [Flutter 原生客户端](../apps/flutter_client/README.md) | macOS 与 Android 统一原生端、内嵌编辑器、钥匙串和签名打包 |
| [Android 客户端](android.md) | 悬浮底栏与折叠屏适配、系统分享队列、应用内更新和签名 APK |
| [内嵌编辑器宿主](../apps/editor-host/README.md) | 供 Flutter macOS 和 Android 嵌入的 Tiptap WebView 宿主与构建产物 |
| [浏览器扩展](../apps/browser-extension/README.md) | Chromium MV3 扩展安装、设备授权、DOM 快照直传和本地队列 |
| [CLI 使用指南](cli.md) · [包说明](../apps/cli/README.md) | `dontskb` 命令行用法：设备授权、读写文章、局部修改、内置 Skills 与自更新 |
| [公共 UI 组件库](../packages/ui/README.md) | `@dontskb/ui/kit/*` 基础组件与 Native `theme.css` 变量定义 |
| [编辑器核心包](../packages/editor/README.md) | `@dontskb/editor` 节点模型、结构校验、Markdown/HTML 转换与富块渲染 |
| [API 客户端生成包](../packages/api-client/README.md) | Java OpenAPI 镜像、类型生成命令与统一响应处理 |
| [Node.js SDK](../packages/sdk/README.md) | 浏览器与 Node 可用的 API 客户端、认证会话和可恢复写入 |
| [DontsTool 知识库插件](tool-plugin.md) | `/tool` 紧凑编辑窗口、收集箱视图与 WKWebView 原生桥接协议 |

## 架构与公开契约

| 文档 | 适合查阅的内容 |
| --- | --- |
| [架构与数据模型](architecture.md) | Java 八模块单体、各端包职责、首页活动口径与本机草稿边界 |
| [客户端与后端边界](client-backend-boundary.md) | 单仓前后端分工、OpenAPI 单一信源、部署入口和 CLI 协议边界 |
| [内容定义与分层校验](content-contracts.md) | 编辑器模型版本 10、传输封装 `schemaVersion=4`、HTML 与受控可视化块 |
| [文档变更 API](content-changes-api.md) | 有界读取、按块定位、语义编辑预览与幂等提交 |
| [收集卡片 API](captures-api.md) | 收集箱公开端点、快照与 AI 理解状态、跨模块接口 |
| [附件 API](assets-api.md) | 预签名直传票据、完成核验、私有字节下载与错误语义 |
| [媒体操作与生命周期](media-operations.md) | 图片、图表与 HTML 替换流程、不可变字节和历史引用保护 |

## 个人 Agent

| 文档 | 适合查阅的内容 |
| --- | --- |
| [内置写作助手概览](internal-agent.md) | 个人 Agent 能力边界、设置入口与专题阅读指引 |
| [Agent 运行协议](agent-runtime.md) | 统一消息入口、默认审批与 Bypass、定时任务、分支、SSE 流与沙箱 |
| [Agent 工作区交互](agent-frontend.md) | Web 与 Flutter 跨端交互、Cuelark 组件、上下文表盘和超时护栏 |
| [派生子 Agent 设计](designs/agent-subagents.md) | 单层并行只读子任务、轻摘要推送与按需拉取轨迹详情 |
| [上下文压缩设计](designs/agent-context-compaction.md) | L1 微压缩、L2 任务内自动摘要、模型窗口目录与手动会话压缩 |
| [分层记忆设计](designs/agent-layered-memory.md) | 工作/情景/语义/程序性四层记忆，以及对话停顿后的后台偏好归并 |
| [远程 MCP 连接设计](designs/agent-mcp-connections.md) | GitHub 官方远程 MCP、自定义 HTTPS MCP、OAuth 与聊天内资源授权 |
| [对话中的执行过程](designs/agent-execution-panel.md) | 执行记录折叠、思考摘要、游标分页和失败诊断交互 |
| [CLI 与 Agent 工具契约审计](designs/agent-tool-contract-audit.md) | 外部 CLI 命令与内置工具的逐项参数、边界和恢复策略 |

## 开发、测试与运维

| 文档 | 适合查阅的内容 |
| --- | --- |
| [开发指南](development.md) | 全栈本地启动、Flutter 与编辑器宿主构建、样式边界、OpenAPI 生成与发版日志 |
| [测试与环境说明](testing-and-environments.md) | 确定性单测、隔离 Java 联调、Agent 专项矩阵与真机验收边界 |
| [生产运维手册](operations.md) | Cloudflare Workers 前端、Java 部署、出站代理、认证续期与联合备份恢复 |
| [Git 提交规范](commit-convention.md) | 中文 Conventional Commits 规则、类型、scope 与本地 hook |
| [编码代理协作指南](../AGENTS.md) | 仓库工程底线、数据安全规则与验证交付约定 |

## Java 后端常用入口

完整的服务端专题索引见 [后端文档中心](../backend/docs/README.md)，日常最常查阅的 5 个入口如下：

- [后端开发指南](../backend/docs/development.md)：JDK 25、Maven 构建、本地中间件与环境变量。
- [后端架构状态](../backend/docs/architecture.md)：Maven 八模块划分、DDD 分包与 ArchUnit 规则。
- [HTTP 与正文公开契约](../backend/docs/contracts.md)：响应包络、错误码、认证方式与业务端点。
- [Java 生产构建与部署](../backend/docs/production-deployment.md)：服务器镜像构建、缓存复用与空库 V1 初始化。
- [后端 Agent 引擎说明](../backend/docs/agent-runtime.md)：AgentScope Java 2.0.5 接入、事务租约和超时预算。

## 历史参考

<details>
<summary>已退役阶段的设计记录与旧视觉规范（仅作历史背景，不作为当前实现依据）</summary>

- [旧版公共组件说明](components.md)：早期 BeUI 与 Tauri 阶段文档，已被 [Native 设计系统](design/design-system.md) 取代。
- [旧版工作区表面](ui-surfaces.md)：早期轻磨砂表面规范，已被 [Native 设计系统](design/design-system.md) 取代。
- [内置助手架构审查](internal-agent-architecture-review.md)：2026-09-09 Node/Pi 阶段状态与存储审查记录。
- [Agent 与 CLI 早期路线图](agent-cli-roadmap.md)：Node/Pi 阶段规划文档，现行实现见 [CLI 使用指南](cli.md) 与 [Agent 运行协议](agent-runtime.md)。

</details>
