<h1 align="center">DontsKb</h1>

<p align="center">自托管的个人知识工作区</p>
<p align="center">收集资料，持续写作，连接知识，把选定的文章发布为个人博客。</p>

<p align="center">
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&amp;logo=typescript&amp;logoColor=white" alt="TypeScript"></a>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-20232A?style=flat-square&amp;logo=react&amp;logoColor=61DAFB" alt="React"></a>
  <a href="https://vite.dev/"><img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&amp;logo=vite&amp;logoColor=white" alt="Vite"></a>
  <a href="https://tiptap.dev/"><img src="https://img.shields.io/badge/Tiptap-1A1A1A?style=flat-square&amp;logo=tiptap&amp;logoColor=white" alt="Tiptap"></a>
  <a href="https://v2.tauri.app/"><img src="https://img.shields.io/badge/Tauri-24C8D8?style=flat-square&amp;logo=tauri&amp;logoColor=white" alt="Tauri"></a>
  <br>
  <a href="https://openjdk.org/"><img src="https://img.shields.io/badge/Java-25-437291?style=flat-square" alt="Java"></a>
  <a href="https://spring.io/projects/spring-boot"><img src="https://img.shields.io/badge/Spring_Boot-6DB33F?style=flat-square&amp;logo=springboot&amp;logoColor=white" alt="Spring Boot"></a>
  <a href="https://www.postgresql.org/"><img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&amp;logo=postgresql&amp;logoColor=white" alt="PostgreSQL"></a>
  <a href="https://redis.io/"><img src="https://img.shields.io/badge/Redis-DC382D?style=flat-square&amp;logo=redis&amp;logoColor=white" alt="Redis"></a>
  <a href="https://astro.build/"><img src="https://img.shields.io/badge/Astro-BC52EE?style=flat-square&amp;logo=astro&amp;logoColor=white" alt="Astro"></a>
  <a href="https://www.docker.com/"><img src="https://img.shields.io/badge/Docker-2496ED?style=flat-square&amp;logo=docker&amp;logoColor=white" alt="Docker"></a>
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="docs/user-guide.md">使用指南</a> ·
  <a href="docs/capture-cards.md">收集箱</a> ·
  <a href="docs/internal-agent.md">Agent 参考</a> ·
  <a href="docs/personal-blog.md">个人博客</a> ·
  <a href="docs/README.md">全部文档</a>
</p>

---

DontsKb 是一个自托管的个人知识工作区，提供中文界面和块编辑器。你可以把收集的资料整理成页面，通过引用和搜索查找相关内容。选定的文章经预览、确认后，可发布到独立的个人博客。

现有 Web 工作区、Tauri 共用界面、Chromium 扩展和 `dontskb` CLI 的非 Agent 功能已接入独立 Java 后端。正文、附件、历史和发布快照保存在自己的服务上，由部署者初始化个人账号，不开放注册。Agent 源码保留，入口与自动调用关闭，等待后续迁移。

2026-11-07 的隔离真实环境完成 23 组客户端验收，覆盖 Java、PostgreSQL、Redis、S3、现有 Web UI、Astro reader、实际构建 CLI 和 MV3 扩展。该结果不代表原生真机、生产切换或公开发行已验收；本轮未执行这些交付。

## 你可以用它做什么

| 用途 | 功能 |
| --- | --- |
| 收集与整理 | 保存链接、网页摘录、想法和图片，按条件筛选、关联页面或归档。多张卡片可预览后新建页面或追加到已有页面。普通网页元数据来自真实抓取状态，失败可显式重试，不自动生成 AI 摘要 |
| 写作与排版 | 块编辑器支持标题、列表、表格、折叠块和分栏，可用斜杠菜单、块拖拽和查找替换编辑。正文可插入图片、附件、Mermaid 和 Draw.io 图表，代码支持语法高亮 |
| 页面组织与关系 | 用页面树、收藏、标签、最近访问和中文检索查找内容。“引用”显示本页引用的页面，“反向链接”显示引用本页的页面。两类关系都可展开上下文、定位引用段落 |
| Agent（延后） | 保留旧源码与功能回归，当前 Java 客户端关闭入口、provider 初始化及自动 AI 请求 |
| 个人博客 | 在 `/blog/{siteKey}` 展示个人资料和选定文章，提供归档、标签、搜索、RSS 与 sitemap。每次发布或更新都需确认，已公开的文章可以撤回 |
| 保存与恢复 | 自动保存编辑内容，保留本地草稿，提示修订冲突。可通过历史检查点、版本对比和回收站恢复内容；支持 Markdown/HTML/原生 ZIP 预览确认导入、原生正文与附件 ZIP 导出及应用内结构化复制 |
| 私有存储 | PostgreSQL 保存已提交数据，S3 保存不可变私有字节。新环境的备份、恢复与清理以独立后端运维说明为准，旧栈运维工具不自动适用于新库 |

主题、正文字体和正文宽度随账号保存，换设备登录后会恢复。侧栏尺寸等布局偏好保留在本机。详细操作见[使用指南](docs/user-guide.md)。

## 选择你的入口

| 入口 | 适合做什么 | 开始使用 |
| --- | --- | --- |
| Web 工作区 | 写作、管理页面、整理收集箱与发布博客 | [快速开始](#快速开始) · [使用指南](docs/user-guide.md) |
| macOS 客户端 | 使用同一工作区，快捷键唤起收集、原生下载与钥匙串登录 | [当前接入与开发](apps/desktop/README.md) |
| Android 客户端 | 折叠屏阅读、搜索、系统分享收集与本机草稿恢复 | [当前构建与验证边界](apps/mobile/README.md) |
| Chromium 扩展 | 收藏当前网页、附加备注或收集选中文字 | [安装与设备授权](apps/browser-extension/README.md) |
| CLI | 在终端搜索、阅读、收集、预览确认材料及 CAS 保存原生正文 | [当前命令与边界](apps/cli/README.md) |
| Node.js SDK | 在脚本中复用设备授权、原生正文与附件流程 | [@dontskb/sdk](packages/sdk/README.md) |

桌面端连接已有的 DontsKb 服务。扩展与 CLI 在浏览器中完成设备授权后接入：扩展通过 ZIP 安装，使用浏览器开发者模式；当前 Java CLI 与扩展以本地构建产物完成验收，既有 Release 不会自动包含本轮改动。SDK 是仓库内私有工作区包。

## 快速开始

### 当前 Java 工作区

先按相邻 `DontsKb-server` 的开发指南构建 JAR、运行 `python3 scripts/dev.py up`，并用 `python3 scripts/dev.py init-user owner` 交互初始化账号；保留该后端自己的私有配置和数据。然后在本仓库执行下方[本地开发](#本地开发)入口，访问 `http://localhost:5173`，使用用户名和密码登录。具体命令见[开发指南](docs/development.md#当前java开发入口)。

新环境使用新的账号、opaque Bearer 会话与原生正文契约，不读取旧 Nest 凭据，不把旧数据库或附件目录直接当作 Java 数据。本轮未切换生产部署。

<details>
<summary>旧 Nest 部署参考（既有生产与历史试用流程，非当前 Java 入口）</summary>

以下保留原部署说明，供已有旧服务排查；不是本轮 Java 安装或验收步骤。

### 旧栈本机试用

需要 Git、Docker Engine 和 Compose，且本机 `8080` 端口可用。

```bash
git clone https://github.com/CrxusDonts/DontsKb.git
cd DontsKb

docker compose --env-file .env.test.example up -d --build --wait
```

服务启动后，初始化所有者账号：

```bash
docker compose --env-file .env.test.example run --rm migrate \
  corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
```

按提示输入密码，然后访问 [localhost:8080](http://localhost:8080) 登录。初始化命令不会重置已有账号密码。

测试模板只监听本机，使用 `dontskb-test` Compose 项目，附件默认保存在本地持久化卷。数据库迁移在 API 启动前执行，停止容器保留数据。模板中的固定测试凭据仅供本机试用。

### 旧栈服务器部署

从 [.env.production.example](.env.production.example) 准备私有配置，设置独立凭据、公网 HTTPS 和回源保护。执行 Compose 命令时，用 `--env-file` 指定该文件。完整步骤见[生产运维手册](docs/operations.md)，外部 PostgreSQL 见[外部数据库部署](docs/operations.md#external-postgresql)。

助手和博客可以按需开启：

- 启用内置助手时，先配置独立的 `SETTINGS_ENCRYPTION_KEY`，再到应用设置中填写模型连接。网页检索与提取需要 Tavily 配置。见[内置助手](docs/internal-agent.md)。
- 启用个人博客时，配置独立博客域名，并启用 `blog` Compose profile，再在设置中预览、发布站点资料。见[个人博客部署](docs/personal-blog.md#可选生产部署)。

</details>

## 本地开发

现有客户端的非 Agent 功能已接入独立 Java 后端，Agent 延后；本轮未切换生产部署。当前本地默认入口使用Node.js ≥22.22、Corepack、JDK25、Python3及Docker，pnpm版本由仓库固定。先在相邻`DontsKb-server`按其开发指南构建、启动专用中间件并初始化账号，再回本仓库运行：

```bash
corepack pnpm install
corepack pnpm dev
```

打开 [localhost:5173](http://localhost:5173)。该入口启动现有Web、构建后的Astro reader及Java JAR，不加载旧`.env`或启动Nest。后端不在相邻默认目录时设置`DONTS_BACKEND_ROOT=/absolute/path/to/backend`。Java修改后重新构建并重启此入口；Web保持热更新。旧`dev:infra`及旧部署工具供既有旧服务使用，不用于新Java环境。桌面端开发另需Rust与Xcode。

按影响范围执行 `corepack pnpm test:changed`、`corepack pnpm check:changed`；跨包检查使用 `corepack pnpm verify`。真实数据库、浏览器和恢复演练另按[测试与环境说明](docs/testing-and-environments.md)选择。

## 系统概览

```mermaid
flowchart LR
    Workspace["Web · macOS · Android<br/>React · Tiptap"] --> Entry["统一网页入口<br/>本地 Vite 5173"]
    Tools["CLI · Chromium 扩展"] --> Entry
    Reader["博客读者"] --> Entry
    Entry --> Web["Web 静态资源"]
    Entry --> API["Java / Spring Boot API<br/>知识 · 收集 · 发布 · 设备授权"]
    Entry --> Blog["Astro reader<br/>按 siteKey 读取公开快照"]
    Blog -->|"公开阅读 API"| API
    API --> DB[("PostgreSQL")]
    API --> Redis[("Redis<br/>会话与限流")]
    API --> Assets[("私有 S3 字节")]
```

正文以版本化 Tiptap / ProseMirror JSON 为准，Markdown 用于交换。Web、桌面和外部工具使用同一套公开 HTTP 接口。

当前 HTTP 契约以独立后端 OpenAPI 和 `createBackendClient` 的生成声明为准。Agent 延后；博客读取独立发布快照，知识库后续编辑不会自动更新公开文章。旧 Caddy/Nest 生产组合仍单独保留，未因本地接入而自动切换。

```text
apps/web/                已接 Java 的 React 工作区与编辑器；Agent 源码延后
apps/api/                旧 Nest 服务与历史迁移，非当前开发入口
../DontsKb-server/       当前 Java 后端、权威 OpenAPI 与增量迁移
apps/desktop/            Tauri macOS 客户端
apps/mobile/             Tauri Android 折叠屏客户端
apps/browser-extension/  Chromium 收集扩展
apps/cli/                dontskb CLI 与收集 Skill
apps/blog/               Astro 个人博客
packages/editor/         正文契约、编辑扩展与 Markdown 转换
packages/api-client/     Java OpenAPI 快照、生成类型及统一响应解包
packages/sdk/            当前 Java SDK；保留旧协议参考源码
packages/ui/             Web、桌面与扩展的公共组件与主题
packages/blog-content/   博客内容转换与阅读契约
packages/shared/         共享类型
ops/ · scripts/ · tests/ 部署、开发与验证工具
docs/                    当前专题文档与历史设计记录
```

客户端模块与保存流程见[架构说明](docs/architecture.md)，当前启动与协议选择见[开发指南](docs/development.md)。Java 服务端职责和数据模型以独立后端文档为准。

## 文档导航

以下既有专题包含旧 Nest、JWT、Agent 或部署协议参考；当前 Java 启动与认证以开发指南及各应用 README 为准，HTTP 请求以 Java OpenAPI 为准。

| 想了解什么 | 从这里开始 |
| --- | --- |
| 产品定位与体验取舍 | [产品与工程共识](docs/product.md) |
| 写作、页面关系与版本恢复 | [使用指南](docs/user-guide.md) · [导航与历史](docs/navigation-and-history.md) |
| 收集界面与旧 AI 处理参考 | [收集卡片](docs/capture-cards.md) |
| 延后 Agent 的设计与旧协议参考 | [内置助手](docs/internal-agent.md) · [Agent 运行协议](docs/agent-runtime.md) |
| 导入、导出与回收站 | [使用指南：导出](docs/user-guide.md#导出与跨页面复制) · [导入与回收站](docs/imports-and-trash.md) |
| 个人博客、桌面端与外部工具 | [博客](docs/personal-blog.md) · [桌面端](docs/desktop.md) · [CLI](docs/cli.md) · [扩展](apps/browser-extension/README.md) |
| 开发、组件与验证 | [开发指南](docs/development.md) · [公共组件](docs/components.md) · [测试说明](docs/testing-and-environments.md) |
| 部署、备份与恢复 | [生产运维手册](docs/operations.md) |
| 正文、原子变更与附件接口 | [内容契约](docs/content-contracts.md) · [变更 API](docs/content-changes-api.md) · [附件 API](docs/assets-api.md) |

全部专题与特定版本的验收记录见[文档导航](docs/README.md)。

## 当前边界

- 当前面向个人使用，尚不支持多人实时协作或完整离线知识库。本地草稿保留未同步修改，修订冲突需要手动处理。
- Agent 尚未迁移；普通网页元数据预览不会运行 AI、抓取远程预览图或把摘要冒充原始材料，也不等于完整网页归档。
- 博客是可选的公开阅读站点，文章需要单独发布。删除知识库中的来源页面不会自动撤回已发布文章。
- 单独 Markdown 交换可能损失复杂排版并返回告警；原生 ZIP manifest 保留完整正文、层级、标签和引用资源。页面导出不能代替数据库与附件的联合备份。Draw.io 使用官方在线嵌入画布编辑，需要联网，图表内容会加载到该页面。

本轮完成本地集成及隔离验收，没有发布新客户端产物、推送或部署生产；Android debug 构建不代表真机体验验收。
