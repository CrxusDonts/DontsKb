<h1 align="center">DontsKb</h1>

<p align="center">自托管的个人知识库与 AI Agent 工作区</p>
<p align="center">收集碎片资料，连续写作长文，让可审阅的助手协同整理，并将选定文章发布为个人博客。</p>

<p align="center">
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&amp;logo=typescript&amp;logoColor=white" alt="TypeScript"></a>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-20232A?style=flat-square&amp;logo=react&amp;logoColor=61DAFB" alt="React"></a>
  <a href="https://tiptap.dev/"><img src="https://img.shields.io/badge/Tiptap-1A1A1A?style=flat-square&amp;logo=tiptap&amp;logoColor=white" alt="Tiptap"></a>
  <a href="https://flutter.dev/"><img src="https://img.shields.io/badge/Flutter-02569B?style=flat-square&amp;logo=flutter&amp;logoColor=white" alt="Flutter"></a>
  <a href="https://v2.tauri.app/"><img src="https://img.shields.io/badge/Tauri-24C8D8?style=flat-square&amp;logo=tauri&amp;logoColor=white" alt="Tauri"></a>
  <br>
  <a href="https://openjdk.org/"><img src="https://img.shields.io/badge/Java-25-437291?style=flat-square" alt="Java"></a>
  <a href="https://spring.io/projects/spring-boot"><img src="https://img.shields.io/badge/Spring_Boot-6DB33F?style=flat-square&amp;logo=springboot&amp;logoColor=white" alt="Spring Boot"></a>
  <a href="https://github.com/agentscope-ai/agentscope-java"><img src="https://img.shields.io/badge/AgentScope-Java-615CED?style=flat-square" alt="AgentScope Java"></a>
  <a href="https://www.postgresql.org/"><img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&amp;logo=postgresql&amp;logoColor=white" alt="PostgreSQL"></a>
  <a href="https://redis.io/"><img src="https://img.shields.io/badge/Redis-DC382D?style=flat-square&amp;logo=redis&amp;logoColor=white" alt="Redis"></a>
  <a href="https://workers.cloudflare.com/"><img src="https://img.shields.io/badge/Cloudflare_Workers-F38020?style=flat-square&amp;logo=cloudflareworkers&amp;logoColor=white" alt="Cloudflare Workers"></a>
</p>

<p align="center">
  <a href="#核心能力">核心能力</a> ·
  <a href="#多端入口">多端入口</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#架构与目录">架构与目录</a> ·
  <a href="docs/README.md">全部文档</a>
</p>

---

DontsKb 是一套面向单用户的自托管个人知识工作区，采用统一的 Java 25 模块化后端（`backend/`）管理正文、收集条目、私有附件、历史修订、个人 Agent 任务与个人博客快照。账号由部署者自行初始化，不开放外部注册；所有数据与对象存储都保存在你自己的基础设施上。

<a id="核心能力"></a>
## 核心能力

| 模块 | 能力说明 |
| --- | --- |
| 收集箱 | 记录灵感、网页链接、摘录与图片；支持瀑布流/时间流切换、双栏阅读灯箱、扩展 DOM 快照直传、后台安全抓取与封面缓存、可选后台 AI 摘要与 OCR、时间线轻追记及一键转正为知识库页面 |
| 块编辑与知识关系 | 基于版本化 Tiptap JSON 的块级编辑器，支持标题、列表、表格、折叠块、分栏、代码高亮、图片/附件以及 Mermaid 与 Draw.io 图表；维护页面树、收藏、双源标签、中文全文检索、引用与反向链接定位 |
| 个人 AI Agent | 基于 Java AgentScope 的长程任务流：支持 `@` 上下文与 `/` 技能、沙箱执行与图文产物预览、受控 MCP 工具调用、记忆与提问确认；对知识库和收集箱的写入需先形成不可变提案，由人工确认后再应用并返回权威回执 |
| 个人博客 | 在独立公开路由 `/blog/{siteKey}` 展示个人主页、文章列表、标签、归档、搜索、RSS 与 sitemap；按发布快照对外服务，知识库后续草稿修改不会自动覆盖线上内容 |
| 草稿与恢复 | 编辑草稿先持久化本机 IndexedDB 再异步同步服务器，支持修订冲突检测、版本历史 diff 对比恢复、页面/收集回收站、Markdown/HTML/原生 ZIP 导入导出及跨页面结构化复制 |
| 私有存储与部署 | PostgreSQL 保存提交数据，Redis 承担会话与限流，私有 S3 存放不可变原始字节与附件；前端可通过 Cloudflare Workers + Static Assets 或自托管 Caddy 容器接入 Java API |

主题、正文字体和栏宽随账号跨设备同步，侧栏尺寸等布局状态留在本地。详细操作见[使用指南](docs/user-guide.md)。

<a id="多端入口"></a>
## 多端入口

| 入口 | 适用场景 | 入口文档 |
| --- | --- | --- |
| Web 工作区 | 浏览器日常写作、收集整理、Agent 协作与博客发布 | [Web 客户端](apps/web/README.md) · [使用指南](docs/user-guide.md) |
| Flutter macOS 客户端 | 原生 macOS 桌面应用（内嵌编辑器宿主、钥匙串凭据、原生窗口与快捷键体验） | [Flutter 客户端](apps/flutter_client/README.md) |
| Android 客户端 | Tauri Android 移动与折叠屏阅读、系统分享收集与本机草稿恢复 | [Android 客户端](apps/mobile/README.md) |
| Tauri macOS 桌面端 | 基于 Tauri 2 的桌面壳与远程 Web 工作区封装 | [macOS 桌面端](apps/desktop/README.md) |
| Chromium 扩展 | MV3 浏览器扩展：一键收藏当前页 DOM 快照、选区摘录与备注，支持设备授权接入 | [浏览器扩展](apps/browser-extension/README.md) |
| CLI 与 Node.js SDK | `dontskb` 命令行工具与 `@dontskb/sdk`，用于脚本检索、阅读、校验写入与媒体工作流 | [CLI](apps/cli/README.md) · [@dontskb/sdk](packages/sdk/README.md) |

<a id="快速开始"></a>
## 快速开始

### 前置依赖

- Node.js `>=22.22` 与 Corepack（pnpm 版本由仓库固定）
- JDK 25、Python 3.10+、Docker（启动本地 PostgreSQL、Redis 与对象存储中间件）
- 构建 Flutter macOS / Tauri 原生壳时另需对应 Flutter SDK、Xcode 与 Rust 工具链

### 本地启动

1. 按[服务端开发指南](backend/docs/development.md)构建 Java 后端 JAR、启动本地中间件并初始化账号（如 `python3 scripts/dev.py up` 与 `python3 scripts/dev.py init-user owner`）。
2. 在仓库根目录启动联合开发环境：

```bash
corepack pnpm install
corepack pnpm dev
```

打开 [http://localhost:5173](http://localhost:5173) 并使用初始化的用户名密码登录。通过 `DONTS_BACKEND_ROOT=/abs/path/to/backend` 可指定外部后端路径。

所有单测、类型检查、格式化与集成验收都在本地或隔离测试环境按需运行；GitHub Actions 仅负责各端构建、签名打包与生产发布，具体命令见[测试与环境说明](docs/testing-and-environments.md)。

<a id="架构与目录"></a>
## 架构与目录

```mermaid
flowchart LR
    Clients["Web / Flutter / Tauri 客户端"] --> Gateway["边缘路由或本地开发入口"]
    Tools["CLI 与 Chromium 扩展"] --> Gateway
    Readers["博客访客"] --> Gateway
    Gateway --> Static["Web 静态资源"]
    Gateway --> Api["Java 25 / Spring Boot 模块化单体"]
    Gateway --> Blog["Java 博客模板与公开快照"]
    Blog --> Api
    Api --> Pg[("PostgreSQL")]
    Api --> Redis[("Redis")]
    Api --> S3[("私有 S3 对象存储")]
```

正文以版本化 Tiptap / ProseMirror JSON 为权威格式，Markdown 仅用于导入导出与检索投影；HTTP 契约以 `backend/` OpenAPI 与 `@dontskb/api-client` 生成类型为唯一依据。

```text
apps/
  web/                React + Tiptap Web 工作区与 Cloudflare Worker
  flutter_client/     Flutter macOS 原生客户端
  editor-host/        供原生壳内嵌复用的独立块编辑器宿主
  desktop/            Tauri macOS 桌面客户端
  mobile/             Tauri Android 折叠屏客户端
  browser-extension/  Chromium MV3 收集扩展
  cli/                dontskb CLI
backend/              Java 25 八模块单体、OpenAPI 契约、博客与运维脚本
packages/
  ui/                 公共组件库与设计系统（Light Editorial Paper）
  editor/             块定义、校验与 Markdown/HTML 交换器
  api-client/         OpenAPI 生成类型与统一鉴权响应解包
  sdk/                多端通用 TypeScript SDK
deploy/ · ops/        自托管 Compose、部署脚本与出站代理 Worker
docs/                 产品共识、设计规范、API 契约与运维文档
```

## 文档导航

| 主题 | 文档 |
| --- | --- |
| 产品定位与设计取舍 | [产品与工程共识](docs/product.md) |
| 客户端架构与保存会话 | [架构与数据模型](docs/architecture.md) · [开发指南](docs/development.md) |
| 写作、收集与个人博客 | [使用指南](docs/user-guide.md) · [收集卡片](docs/capture-cards.md) · [个人博客](docs/personal-blog.md) |
| Agent 能力、审批与协议 | [内置助手](docs/internal-agent.md) · [Agent 运行协议](docs/agent-runtime.md) |
| 正文契约、变更与附件 API | [内容契约](docs/content-contracts.md) · [变更 API](docs/content-changes-api.md) · [附件 API](docs/assets-api.md) |
| 测试、备份与生产部署 | [测试与环境说明](docs/testing-and-environments.md) · [生产运维手册](docs/operations.md) · [Java 部署说明](backend/docs/production-deployment.md) |

更多专题与服务端细则见[客户端文档导航](docs/README.md)与[服务端文档导航](backend/docs/README.md)。

## 当前边界

- 面向单用户与个人私有工作区，暂不提供多人实时协作或完整离线知识库编辑；未同步草稿保存在本机并由修订检查保护冲突。
- 收集箱的网页快照抓取正文与封面图转存私有 S3，不作整站离线归档；后台 AI 仅补充派生摘要与 `ai` 标签，不改写原始输入和用户标签。
- 个人博客依赖独立发布快照；在知识库内编辑或删除来源页面不会自动更新或撤回已发布的公开文章。
- Draw.io 图表依赖在线官方嵌入画布编辑，图表内容会在编辑时加载到对应页面。
