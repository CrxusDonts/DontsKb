# 架构与数据模型

[首页](../README.md) / [文档中心](README.md) / 架构与公开契约

## 整体拓扑

![工作区、工具和公开阅读入口共用同一应用进程，分别使用数据库、缓存与对象存储](assets/system-map.svg)

Web、Flutter、浏览器扩展和 CLI 共享 [HTTP 契约](../backend/backend-app/src/main/resources/static/openapi.yaml)。[Java 应用](../backend/README.md)把身份、附件、知识库、收集、博客和 Agent 组合在一起，另由 `common` 提供公共类型、`backend-app` 负责装配。部署时只有一个可执行 JAR。

- **结构化数据**由 PostgreSQL 保存，涵盖正文、不可变版本、材料、提案与任务状态。Flyway 先初始化 V1，再应用[增量迁移](../backend/backend-app/src/main/resources/db/migration)。应用事务负责维护跨表规则和关联清理。
- **会话和缓存**使用 Redis，覆盖登录会话、限流和公开博客 HTML 缓存。**文件字节**存放在私有 S3 兼容桶。客户端拿到短时上传票据后直接传给对象存储，由 Java 核验并确认。业务凭据只发给应用服务。
- **公开阅读**和私有工作区共用应用，具有不同的读取规则。博客读取发布快照，单篇分享每次按令牌和有效期校验并读取活动文档的当前修订。Web 可由 Cloudflare Workers 或 Caddy 托管，两者都为公开阅读请求移除工作区凭据。见[生产拓扑](operations.md)。
- **外部能力**由后端按配置连接模型、Tavily、E2B 和 MCP。默认审批下的文章编辑经过预览、暂停、用户决策与修订校验。见[一次改稿的代码路径](internal-agent.md#一次改稿经过哪些代码)。

## 从一次操作追到负责的模块

| 你想追的流程 | 客户端先做什么 | 服务端在哪里确认结果 |
| --- | --- | --- |
| [保存一条网页摘录](captures-api.md) | 提交原始输入与操作号 | `capture` 返回卡片 ID，随后再提取主文和摘要 |
| [连续保存两次](document-save.md) | 先保护当前编辑会话的草稿 | `knowledge` 条件更新正文和关联数据，返回新修订 |
| [插入一张图片](assets-api.md) | 领取票据，直传字节 | `asset` 确认附件，`knowledge` 保存正文引用 |
| [让 Agent 改一段话](agent-protocol.md) | 发送消息、订阅事件、核对提案 | `agent` 读取知识库写入回执，继续执行原任务 |
| [把文章发给读者](personal-blog.md) | 选择实时分享或发布定稿 | `blog` 分别读取当前文章或已发布快照 |

## 客户端与共享包职责

| 目录 / 包 | 负责什么 |
| --- | --- |
| `apps/web` | React 19 / Tiptap 3 完整工作区，支持 Cloudflare Workers 边缘托管与 Caddy 自托管 |
| `apps/flutter_client` | 统一的 macOS 桌面与 Android（含折叠屏）原生客户端，承接系统安全存储、分享队列、应用内更新和全部业务工作区 |
| `apps/editor-host` | 供 Flutter macOS（WKWebView）与 Android（WebView）嵌入的 Tiptap 块级编辑器宿主，通过 Pigeon 桥接并对齐 Native 外观 |
| `apps/browser-extension` | Chromium MV3 扩展，用设备授权连接后端，提供当前页 DOM 快照直传收集与离线重试队列 |
| `apps/cli` | 面向外部 Agent 与脚本的 `dontskb` 命令行工具，内置 5 项 Skills、局部变更与自更新 |
| `packages/ui` | `@dontskb/ui/kit/*` 公共原语与 Native 令牌定义（`theme.css`），供 Web 和扩展复用，不直接调业务 API |
| `packages/editor` | 编辑器本地模型（版本 10）、结构校验、Markdown/HTML 转换和富块渲染器，显式适配 Java `schemaVersion=4` 传输契约 |
| `packages/api-client` | 存放 Java OpenAPI 镜像（`backend-openapi.yaml`）与生成的 TypeScript 类型，统一业务包络并保留二进制下载例外 |
| `packages/sdk` | 通过 `@dontskb/sdk` 导出 `createClient`，为 CLI、浏览器扩展等端提供认证会话与可恢复写入能力 |
| `backend/blog/frontend` | 公开博客前端静态资源（`@dontskb/blog`），随 Java JAR 打包并复用 `@dontskb/editor/browser/*` 的富块渲染器 |

## Web 模块组织与依赖方向

`apps/web/src/features/` 按一起演进的业务域组织，不按文件后缀拆全局目录，让改一个功能时相关代码尽量挨在一起：

| Feature | 内部功能组 |
| --- | --- |
| `editor` | `clipboard`、`menus`、`toolbars`、`node-views`、`selection`、`insertion` |
| `documents` | `editing`、`history`、`references`、`tags`、`creation` |
| `captures` | `composing`、`listing`、`detail`、`workflow` |
| `personal-agent` | `conversation`、`runtime`、`settings`、`approval`、`composer`、`messages`、`proposals`、`code`、`cuelark`、`workspace` |
| `workspace` | `tree`、`panels`、`navigation`（页面入口与常驻外壳放在根部） |

跨 feature 引用必须登记在 `apps/web/feature-boundaries.json` 中，由 `corepack pnpm test:tooling` 守卫，防止功能间随意互相渗透。`platform/` 只提供网络传输、存储作用域、认证锁与离开生命周期钩子，不反向导入 `app/`、`features/` 或 `ui/`。

文档页按 `workspace → documents` 单向装配。[页面入口](../apps/web/src/features/workspace/document-page.tsx)保留常驻外壳，切换文章时按文档 ID 重建[编辑会话](../apps/web/src/features/documents/editing/use-document-editing-session.ts)。工作区处理路由、面板和离开请求，文档模块决定能否编辑、保存、恢复或离开。文档模块不导入工作区，类型和懒加载也遵守这个方向。

例如在正文里删除一条内部链接，[工作区](../apps/web/src/features/workspace/workspace-shell-regions.tsx)把当前文章的实时正文传给[引用摘要](../apps/web/src/features/documents/references/references-summary.tsx)，撤销后计数立即恢复。切换到另一篇文章时，只接收文档 ID 匹配的正文。面包屑和引用面板共用[文档树查询](../apps/web/src/features/documents/use-document-tree.ts)，只有[侧栏树](../apps/web/src/features/workspace/tree/use-page-tree.ts)需要拖拽移动与失败回滚。

`apps/web` 与 `apps/editor-host` 共享 `@dontskb/editor` 的编辑命令与校验逻辑；浏览器专用代码按需从 `@dontskb/editor/browser/*` 导入。只读正文与 Agent Markdown 代码块复用同一套 `MermaidPreview` 与受控富块渲染。

## 首页活动统计口径（Workspace Activity）

Web 和 Flutter 首页共用后端两个只读接口：区间概览 `GET /api/v1/workspace/activity?range=7d|30d|all&timeZone=<IANA>`，以及点击某一天时按需拉取的 `GET /api/v1/workspace/activity/day?date=YYYY-MM-DD&timeZone=<IANA>&page=1`。

- **自然日窗口**：`7d` 和 `30d` 都包含今天，按设备 IANA 时区划分自然日；`all` 从账号最早可见活动开始算。接口只返回有活动的日期，日历上将写作/收集与 Agent 两行按日期对齐。
- **写作与收集**：依据现存可访问文档的保存历史和收集创建时间统计。同一篇文档一天内保存多次只点亮当日一次，跨多天保存在区间「编辑页面」总数里也只算一篇；「活跃天数」统计有保存或新增收集的自然日数。
- **Agent 用量**：按区间内实际活动过的会话去重，空会话、重命名和分支继承来的历史不重复计入。模型请求统计已绑定模型并预留预算的尝试次数；「已记录 Token」累加已结算请求的输入与输出（缓存命中的输入已包含在内）。如果 86 次请求中有 2 次用量未知，其余合计 34,000 Token，Web 和 Flutter 都显示已记录的 34,000。全部未知时小计为 `null`，两端隐藏这一项。无请求时显示 `0`。
- **当天明细**：每页最多 50 项，按当天最近活动倒序返回当前账号可打开的文档、收集卡片与会话，点选后按各端原有路由直达。

## 草稿、保存与审批边界

[保存时序与事务边界](document-save.md)用两次连续输入说明保存顺序。同一个账号可以同时在多处编辑，客户端还要分清哪一份本机数据可以清理。

- **Web 本机草稿**按文档和编辑会话分开保存。收到服务器回执时只清理匹配的草稿。遇到未来版本时保留原件。[存储与版本检查](../apps/web/src/features/documents/editing/draft-store.ts)
- **Flutter 本机草稿与队列**由不同存储负责。[文档草稿](../apps/flutter_client/lib/data/document_draft_store.dart)按服务地址、账号和文档分开持久化，编辑会话与草稿共享[不可变正文快照](../apps/flutter_client/lib/data/document_snapshot.dart)。本机写入失败时保留当前编辑并暂停提交，基准修订变化时保留冲突草稿，发现更高的封装或正文版本时原样保留文件。[Agent 待受理请求](../apps/flutter_client/lib/features/agent/agent_submission_store.dart)按服务地址、账号和会话隔离，根据回执核对后清除。Android 系统分享也会保留未收到创建回执的本地内容。
- **Agent 写入边界**：模型把话说完不代表正式落库。文章修改、新建收集和外部 MCP 写入统一经不可变提案与权威回执完成（包括 Bypass 模式下的自动落库与 Checkpoint 改前恢复），详见[Agent 运行协议](agent-runtime.md)。
