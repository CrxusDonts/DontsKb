<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-hero-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-hero-light.svg">
  <img alt="DontsKb 自托管个人知识库与写作工作区" src="docs/assets/readme-hero-light.svg" width="100%">
</picture>

<br>

<p>
  <a href="#核心能力">核心能力</a> ·
  <a href="#多端矩阵">多端矩阵</a> ·
  <a href="#系统架构">系统架构</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#文档中心">文档中心</a> ·
  <a href="docs/README.md">全部文档</a>
</p>

<p>
  <img src="https://img.shields.io/badge/Backend-Java_25_%C2%B7_Spring_Boot_4.1.2-2C2C30?style=flat-square&amp;labelColor=18181B" alt="Java 25 and Spring Boot 4.1.2">
  <img src="https://img.shields.io/badge/Web-React_19_%C2%B7_Tiptap_3-2C2C30?style=flat-square&amp;labelColor=18181B" alt="React 19 and Tiptap 3">
  <img src="https://img.shields.io/badge/Native-Flutter_macOS_%26_Android-2C2C30?style=flat-square&amp;labelColor=18181B" alt="Flutter macOS and Android">
  <img src="https://img.shields.io/badge/Deploy-Self--Hosted-2C2C30?style=flat-square&amp;labelColor=18181B" alt="Self-Hosted">
</p>

</div>

DontsKb 是一套面向个人的自托管知识库与写作工作区。它把资料收集、长文写作、AI 协作和个人博客放进同一个 Java 25 后端（`backend/`）里运行，账号由部署者自行初始化，不开放外部注册，所有正文和附件都留在你自己的服务器上。

Web、macOS、Android 客户端、浏览器扩展与内嵌编辑器统一使用 Native 液态玻璃设计系统（[DESIGN.md](DESIGN.md) · [设计系统说明](docs/design/design-system.md)）：导航与工具层采用悬浮磨砂玻璃，桌面正文区保持实感纸面与明暗自适应代码块，适合长时间连续写作；公开博客则独立渲染，保留自己的站点外观。

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-workflow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-workflow-light.svg">
  <img alt="DontsKb 知识流转：收集沉淀、块级长文、审阅协作与独立博客快照" src="docs/assets/readme-workflow-light.svg" width="100%">
</picture>

</div>

<a id="核心能力"></a>
## 核心能力

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>收集箱</strong><br><br>
      先留住零散的链接、摘录、灵感和图片，有空时再整理成正式文章。
      <ul>
        <li>网页链接由后台安全抓取正文，并把封面图转存到私有对象存储，防止原网页失效；装了浏览器扩展还可以直接把当前页的渲染快照发回仓库。</li>
        <li>列表支持瀑布流和时间流切换，点开可在阅读灯箱、书签卡片与原始快照间自由切换。</li>
        <li>每条收集都支持像时间线一样持续追记想法，后台可静默生成 AI 摘要和图片 OCR，随时一键转为知识库正式页面。</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <strong>块级长文与工作区活动</strong><br><br>
      长文以版本化结构存储，方便持续写作、整理层级和维护页面之间的关联。
      <ul>
        <li>支持页面树、收藏、双源标签、中文全文检索，以及引用与反向链接定位；正文内置明暗自适应代码块、Mermaid 和 Draw.io 图表，还能直接嵌入自适应、可手势缩放的 HTML 作品。</li>
        <li>首页活动视图（Workspace Activity）按天汇总写作、收集和 Agent 使用热图，并列出每日明细与 Token 小计。</li>
        <li>每次编辑先写入本机 IndexedDB，再异步提交服务器；保存时校验最新修订号避免覆盖新改动，并提供版本历史对比恢复、回收站及 ZIP/Markdown/HTML 交换。</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>个人 AI Agent</strong><br><br>
      基于 AgentScope Java 2.0.5，在设置中配置好模型后即可在 Web、macOS 和 Android 上使用统一的对话与产物预览工作区。
      <ul>
        <li>默认先把文档和收集箱修改整理成不可变提案，由你确认后再落盘并返回回执；需要连续改稿时可切到免审批模式，系统会自动保存改前检查点（Checkpoint）方便随时回退，长文超长时也能分段续改。</li>
        <li>复杂问题可派生只读子代理（Subagents）并行检索；系统通过分层记忆与后台静默归并沉淀个人偏好，并用四层上下文压缩配合输入栏实时表盘稳住长对话。</li>
        <li>支持在对话中授权连接远程 HTTP 或 GitHub OAuth MCP，能在原会话安排单次或重复定时任务、从任意消息另开分支对话（Fork），也可调用 E2B 代码沙箱和个人技能（<code>SKILL.md</code>）。</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <strong>快照隔离的个人博客</strong><br><br>
      从知识库挑选想公开的文章，预览确认后发布到独立路由 <code>/blog/{siteKey}</code>。
      <ul>
        <li>内置个人主页、文章列表、标签、归档、搜索、RSS 和 sitemap；发布时可让 AI 协助填写简介与摘要，支持拖放或粘贴封面，并按需放开单篇附件的公开下载。</li>
        <li>公开页只读取发布时冻结的快照。之后在知识库继续修改草稿，或者删除来源文档，都不会意外覆盖或撤回已经公开的文章。</li>
      </ul>
    </td>
  </tr>
</table>

> [!NOTE]
> 数据与会话边界：正式业务数据保存在 PostgreSQL，会话与限流存于 Redis，私有附件的原始字节不可变地存于私有 S3，防止误覆盖或越权读取。登录和设备授权统一使用 30 天滑动续期的 opaque Bearer 会话（活跃访问且剩余不足 15 天时自动续期，不使用 Cookie 或 JWT）；主题、正文字体和栏宽随账号同步，侧栏宽度等布局状态保留在本机。

<a id="多端矩阵"></a>
## 多端矩阵

| 入口 | 适用场景 | 技术底座 | 入口文档 |
| --- | --- | --- | --- |
| Web 工作区 | 浏览器日常写作、收集整理、首页活动查看、Agent 协作与博客发布 | React 19、Vite 8、Tiptap 3、Tailwind 4、Cloudflare Workers / Caddy | [Web 工作区](apps/web/README.md) · [使用指南](docs/user-guide.md) |
| Flutter macOS | 原生 macOS 桌面端，内嵌编辑器宿主、钥匙串安全会话与 Sparkle 自动更新 | Flutter 3.50、Pigeon、`@dontskb/editor-host` | [Flutter 客户端](apps/flutter_client/README.md) · [编辑器宿主](apps/editor-host/README.md) |
| Flutter Android | 手机与折叠屏适配、系统分享收件箱、本地草稿与 Keystore 隔离会话 | Flutter 3.50、Android SDK 36、Hybrid Composition WebView | [Android 客户端](docs/android.md) · [Flutter 客户端](apps/flutter_client/README.md) |
| Chromium 扩展 | MV3 扩展（`v0.1.4`），一键保存当前页渲染快照与选区摘录，带设备授权和本地队列 | Manifest V3、Chrome >=120、`@dontskb/sdk` | [浏览器扩展](apps/browser-extension/README.md) |
| CLI 与 TypeScript SDK | `dontskb`（`v0.6.1`，自带 5 项外部 Agent 技能与自更新）及 `@dontskb/sdk` | Node.js >=22.22、TypeScript 5.9、OpenAPI 生成类型 | [CLI](apps/cli/README.md) · [CLI 指南](docs/cli.md) · [SDK](packages/sdk/README.md) |
| 独立公开博客 | 只读个人博客站点与发布预览，静态资源随 Java 后端同版本打包 | Java 服务端模板、Vite 静态资源（`@dontskb/blog`） | [个人博客](docs/personal-blog.md) · [博客资源包](backend/blog/frontend/README.md) |

<a id="系统架构"></a>
## 系统架构

### 总体架构

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/arch-overview-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/arch-overview-light.svg">
  <img alt="DontsKb 总体系统架构：多端入口、边缘路由、Java 25 八模块单体与私有数据执行层" src="docs/assets/arch-overview-light.svg" width="100%">
</picture>

</div>

生产环境下，Web 静态资源直接托管在 Cloudflare Workers（同时保留 Caddy 容器作为自托管回退），边缘节点将 `/api*`、`/blog*` 等请求流式回源到单个 Java 25 进程，并在公开博客路径剥离用户凭据。正文以版本化 Tiptap / ProseMirror JSON（`schemaVersion=4`）为权威格式，Markdown 仅作导入导出与检索投影；所有端共用 `backend/` 产出的 OpenAPI 3.1 契约与 `@dontskb/api-client` 生成类型。

### 多端客户端与写作链路

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/arch-clients-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/arch-clients-light.svg">
  <img alt="DontsKb 多端客户端共享内核与本机草稿先行保存闭环架构" src="docs/assets/arch-clients-light.svg" width="100%">
</picture>

</div>

如果为 Web、macOS 和 Android 各自重写一套富文本编辑器，文档格式与历史修订很快就会漂移；直接套全页 Web 壳，又会损失原生的导航、系统分享和钥匙串体验。DontsKb 用 Flutter 承接原生外壳、安全存储和工作区交互，同时把块级编辑器收敛进独立的 `@dontskb/editor-host`（按需加载语法高亮、Mermaid、Draw.io 与 HTML 预览包），通过 Pigeon 与原生层通信，与 Web 共享同一套 `@dontskb/editor` 模型和接口类型。写作时，每次编辑先写入本机草稿再携带修订号 `baseRevision` 提交；后端在单个事务里完成冲突校验、不可变历史落库以及搜索和反链投影刷新，服务端确认后也只清理对应修订的本地草稿，不会覆盖后续新输入。详见 [架构与数据模型](docs/architecture.md)。

### 个人 AI Agent 运行架构

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/arch-agent-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/arch-agent-light.svg">
  <img alt="DontsKb 个人 AI Agent 推理循环、上下文治理与可控写入架构" src="docs/assets/arch-agent-light.svg" width="100%">
</picture>

</div>

不论普通提问、资料检索还是改稿，客户端都从同一个幂等消息入口提交请求，服务端在单事务内入库入队，随后由虚拟线程上的 `AgentWorker` 驱动 AgentScope `2.0.5` 循环执行，并由独立守护线程持续续期 30 秒租约和复核预算；关掉标签页或断网不会中断后台任务，重连后按事件序号续传 SSE 即可。长对话依靠三项机制稳住：可拆分的检索派给只读子代理（Subagents）并行完成，个人偏好由分层记忆在后台静默归并，输入窗口通过四层上下文压缩（L1 工具结果微压缩、L2 任务内自动摘要、手动会话压缩与真实窗口目录）配合实时表盘控制。模型回答完成不等于写入成功：正式修改默认先冻结为不可变提案由人确认；切到免审批模式后按修订号自动落库并留存改前 Checkpoint 方便一键恢复，而 `ask_user` 澄清提问与首次 MCP 扩权授权始终交由人工决定。详见 [跨端 Agent 运行协议](docs/agent-runtime.md) 与 [后端 Agent 运行实现](backend/docs/agent-runtime.md)。

### Java 后端八模块与数据安全边界

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/arch-backend-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/arch-backend-light.svg">
  <img alt="DontsKb Java 25 后端八模块分层边界与数据安全基础设施架构" src="docs/assets/arch-backend-light.svg" width="100%">
</picture>

</div>

- 编译期模块隔离与事务级咨询锁：跨模块只能调用公开 `*.api.*` 接口，ArchUnit 在测试中强制校验每个模块的 SQL 仅访问自身物理表；需要按账号串行化的跨记录操作统一通过 `OwnerLockApi` 获取 PostgreSQL 事务级咨询锁，不锁用户主表行，避免阻塞并发写入。
- 私有附件直传与 30 天滑动会话：上传文件先由后端签发短时预签名票据，客户端直接将字节写入私有 S3，后端校验大小与 SHA-256 后再入库，正式附件字节不可变且读取必验归属；登录与设备授权统一使用 30 天滑动续期的 opaque Bearer 会话，凭据不进入 URL 或日志。
- 受控出站与博客快照隔离：网页抓取、远程 MCP、模型请求与 E2B 沙箱调用全部放在数据库事务之外，抓取链路逐跳校验公网 IP 并可经 `ops/cf-proxy` 受控出站；公开博客只读取发布时冻结的快照与独立媒体授权清单，不暴露私有附件标识。详见 [后端架构现状](backend/docs/architecture.md)。

<details>
<summary>展开仓库目录结构与核心技术栈</summary>

```text
apps/
  web/                React 19 + Tiptap 3 Web 工作区与 Cloudflare Worker 配置
  flutter_client/     Flutter macOS 与 Android 统一原生客户端
  editor-host/        供原生壳 WebView 复用的独立块编辑器宿主
  browser-extension/  Chromium MV3 收集扩展（v0.1.4）
  cli/                dontskb CLI（v0.6.1，内置 5 项 Skills 与自更新）
backend/              Java 25 八模块单体（common / identity / asset / knowledge / capture / blog / agent / backend-app）
packages/
  ui/                 Native 液态玻璃公共组件库与明暗 Token（@dontskb/ui）
  editor/             块定义、校验、富块渲染与 Markdown/HTML 交换器
  api-client/         Java OpenAPI 3.1 镜像、生成类型与统一响应解包
  sdk/                多端通用 TypeScript SDK
deploy/ · ops/        自托管生产 Compose、发布脚本与出站代理 Worker
docs/                 产品共识、Native 设计规范、API 契约与运维手册
```

| 层级 | 关键版本与组件 |
| --- | --- |
| Monorepo 工具链 | Node.js `>=22.22`、`pnpm@11.25.0`、TypeScript `5.9.3`、Turbo `2.10.12`、Biome `2.5.13`、Vitest `5.0.0` |
| Web 与扩展 | React `19.2.8`、Vite `8.2.2`、Tailwind CSS `4.3.3`、Tiptap `3.31.3`、Dexie `4.4.5`、Mermaid `11.17.2` |
| 原生客户端 | Flutter `3.50.1`、Dart `>=3.14.0`、`shadcn_ui`、`go_router`、`dio`、`pigeon` |
| Java 后端 | Java `25`、Spring Boot `4.1.2`、AgentScope Java `2.0.5`、MyBatis-Plus `3.5.18`、Sa-Token `1.46.0`、Flyway（`V1`~`V29`） |

</details>

<a id="快速开始"></a>
## 快速开始

### 前置依赖

- Node.js `>=22.22` 与 Corepack（pnpm 版本由根 `package.json` 固定）
- JDK 25、Python 3.10+
- Docker 与 Docker Compose（用于启动本地 PostgreSQL、Redis 与 SeaweedFS S3 兼容存储）

### 本地启动

1. 在 `backend/` 构建后端可执行 JAR、启动本地中间件并初始化个人账号（密码至少 12 位，用户名可自定义）：

```bash
cd backend
./mvnw verify
python3 scripts/dev.py up
python3 scripts/dev.py init-user owner
```

2. 回到仓库根目录安装依赖并启动联合开发环境：

```bash
corepack pnpm install
corepack pnpm dev
```

打开 [http://localhost:5173](http://localhost:5173) 并使用刚创建的账号登录。

<details>
<summary>原生客户端构建、CLI 安装与生产部署</summary>

- 联调独立目录中的后端时，可通过 `DONTS_BACKEND_ROOT=/abs/path/to/backend corepack pnpm dev` 指定路径。
- 构建 Flutter macOS / Android 客户端需额外准备 `apps/flutter_client/.flutter-version` 指定的 Flutter `3.50.1`、Xcode（macOS）或 JDK 17 与 Android SDK 36（Android），先构建 `@dontskb/editor-host` 与 `@dontskb/blog` 预览资源，完整步骤见 [Flutter 客户端](apps/flutter_client/README.md) 与 [Android 客户端](docs/android.md)。
- 执行 `scripts/install-cli.sh` 可安装 `dontskb`，运行 `dontskb skills list` 与 `dontskb skills install` 可为外部编码代理安装 5 项内置技能，详见 [CLI 使用指南](docs/cli.md)。
- 单测、类型检查与隔离集成测试均在本地或专用测试库按需运行，GitHub Actions 负责多端构建与发布；完整命令与运维规程见 [测试与环境说明](docs/testing-and-environments.md)、[生产运维手册](docs/operations.md) 与 [Java 前后端部署](backend/docs/production-deployment.md)。

</details>

<a id="文档中心"></a>
## 文档中心

| 角色与任务 | 核心入口 |
| --- | --- |
| 产品共识与日常使用 | [产品与工程共识](docs/product.md) · [使用指南](docs/user-guide.md) · [收集卡片](docs/capture-cards.md) · [内置助手](docs/internal-agent.md) · [个人博客](docs/personal-blog.md) |
| 设计系统与子包说明 | [DESIGN.md](DESIGN.md) · [Native 设计系统](docs/design/design-system.md) · [@dontskb/ui](packages/ui/README.md) · [@dontskb/editor](packages/editor/README.md) · [@dontskb/api-client](packages/api-client/README.md) |
| 架构、内容契约与 API | [架构与数据模型](docs/architecture.md) · [内容契约](docs/content-contracts.md) · [变更 API](docs/content-changes-api.md) · [收集 API](docs/captures-api.md) · [附件 API](docs/assets-api.md) · [Agent 运行协议](docs/agent-runtime.md) |
| 开发、测试与生产运维 | [开发指南](docs/development.md) · [服务端文档中心](backend/docs/README.md) · [后端开发指南](backend/docs/development.md) · [测试与环境说明](docs/testing-and-environments.md) · [生产运维手册](docs/operations.md) |

更多客户端与服务端专题见 [全仓文档导航](docs/README.md)、[Java 后端说明](backend/README.md) 与 [编码代理协作指南](AGENTS.md)。

## 产品边界与仓库说明

- 面向单用户私有工作区，不提供多人实时协作或完整离线知识库编辑；未同步草稿先存在本机，保存时通过修订号检查避免覆盖新改动。
- 收集箱的网页快照只负责抓取主文和转存封面，不做整站离线归档；后台 AI 生成的摘要、OCR 和 `ai` 标签都作为派生信息保存，不会改动你的原始输入和手动标签。
- 个人博客面向发布快照提供服务；在知识库修改或删除来源文档，不会自动更新或撤回已经公开的文章。
- Draw.io 图表在编辑时加载官方在线嵌入画布；内置 Agent 专注写作检索与可审阅编辑，不往通用多租户 Agent 平台方向扩张。
- 仓库根目录当前尚未配置公开开源 `LICENSE` 文件，如需对外分发或二次部署，以仓库维护者后续明确的许可条款为准。
