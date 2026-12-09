# 架构与数据模型

[首页](../README.md) / [文档中心](README.md) / 架构与公开契约

DontsKb 把所有客户端与唯一 Java 业务后端放在同一个仓库里维护。服务端各模块的内部边界、事务规则与 ArchUnit 约束见[后端架构状态](../backend/docs/architecture.md)，本文聚焦全仓拓扑、各端包职责、首页活动统计口径与本机草稿边界。

## 整体拓扑

业务后端位于 `backend/`，是一个基于 Java 25、Spring Boot 4.1.2 与 Spring MVC 的八模块单体应用（`common`、`identity`、`asset`、`knowledge`、`capture`、`blog`、`agent`、`backend-app`），最终打包为单一可执行 JAR 部署。PostgreSQL（Flyway 单文件 81 表 / 8 视图 V1 基线：`agent` 46、`knowledge` 11、`capture` 8、`publishing` 7、`asset` 6、`identity` 3，含 `pg_trgm` 与 `pgvector` 混合向量索引及模块内受控 JSONB/KV 收口，严守模块表边界）与 MyBatis-Plus 保存全部权威业务数据，Redis（单一 RedissonClient）承载 Sa-Token 会话、共享限流和博客 HTML 缓存，私有 S3 兼容存储保存不可变的附件与媒体原始字节。

```mermaid
flowchart LR
  Web["Web 工作区"] --> Edge["Cloudflare Workers / Caddy"]
  Flutter["Flutter macOS 与 Android\n(含 editor-host)"] --> API["Java 八模块单体 API"]
  Ext["Chromium 扩展 / CLI / SDK"] --> API
  Edge --> API
  Edge --> Blog["Java 博客渲染"]
  Blog --> API
  API --> PG[("PostgreSQL / Flyway")]
  API --> Redis[("Redis / Redisson")]
  API --> S3[("私有 S3 / R2")]
  API -. "模型 / E2B / MCP / Tavily" .-> Proxy["外部服务 / 可选 cf-proxy"]
```

生产环境下，Web 前端直接托管在 Cloudflare Workers + Static Assets（`dontskb-web`），由边缘节点提供 SPA 静态资源，并把 `/api*`、`/health*`、`/blog*` 与 `/robots.txt` 流式回源到 Java 后端；公开博客路径会在边缘剥离用户凭据，避免私有会话泄露给公开页面。仓库同时保留 Caddy 容器作为自托管回退，详见[生产运维手册](operations.md)。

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

`apps/web` 与 `apps/editor-host` 共享 `@dontskb/editor` 的编辑命令与校验逻辑；浏览器专用代码按需从 `@dontskb/editor/browser/*` 导入。只读正文与 Agent Markdown 代码块复用同一套 `MermaidPreview` 与受控富块渲染。

## 首页活动统计口径（Workspace Activity）

Web 和 Flutter 首页共用后端两个只读接口：区间概览 `GET /api/v1/workspace/activity?range=7d|30d|all&timeZone=<IANA>`，以及点击某一天时按需拉取的 `GET /api/v1/workspace/activity/day?date=YYYY-MM-DD&timeZone=<IANA>&page=1`。

- **自然日窗口**：`7d` 和 `30d` 都包含今天，按设备 IANA 时区划分自然日；`all` 从账号最早可见活动开始算。接口只返回有活动的日期，日历上将写作/收集与 Agent 两行按日期对齐。
- **写作与收集**：依据现存可访问文档的保存历史和收集创建时间统计。同一篇文档一天内保存多次只点亮当日一次，跨多天保存在区间「编辑页面」总数里也只算一篇；「活跃天数」统计有保存或新增收集的自然日数。
- **Agent 用量**：按区间内实际活动过的会话去重，空会话、重命名和分支继承来的历史不重复计入。模型请求统计已绑定模型并预留预算的尝试次数；「已记录 Token」累加已结算请求的输入与输出（缓存命中的输入已包含在内）。部分请求缺少可信用量时，同时返回已知小计和未知次数；全部未知时小计为 `null`（界面隐藏），无请求时显示 `0`。
- **当天明细**：每页最多 50 项，按当天最近活动倒序返回当前账号可打开的文档、收集卡片与会话，点选后按各端原有路由直达。

## 草稿、保存与审批边界

正式正文、稳定 `blockId`、修订号乐观锁、不可变历史以及搜索/链接/资源投影，全部在 Java 后端的同一个数据库事务里提交，避免出现「正文保存了但历史或搜索没更新」的半成品状态。

- **Web 本机草稿**：每次编辑先落盘到 Dexie v2 的 `sessions` 表（主索引 `[documentId+sessionId], documentId`，保留 v1 `drafts` 表定义以兼容旧库且不做破坏性合并）再提交服务端。服务器确认后只删掉匹配的那份草稿，绝不覆盖更新的本机编辑或另一编辑会话的数据；读取与写入仅处理当前 `contentSchemaVersion` 的记录，忽略旧结构草稿，并对更高未支持版本抛出 `UnsupportedDraftContentVersionError` 以原样保留未来版本草稿。
- **Flutter 本机草稿与队列**：打开文档时先冻结正文快照，离开或切页前统一走保存检查；Agent 已点发送、尚待服务端回执的请求保存在应用私有目录，按服务器 origin、账号与会话隔离，收到回执才清除；收集录入与 Android 系统分享共用创建回执核对，确认卡片 ID 和修订吻合后才清理本地暂存。
- **Agent 写入边界**：模型把话说完不代表正式落库。文章修改、新建收集和外部 MCP 写入统一经不可变提案与权威回执完成（包括 Bypass 模式下的自动落库与 Checkpoint 改前恢复），详见[Agent 运行协议](agent-runtime.md)。
