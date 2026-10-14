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
  <a href="https://nestjs.com/"><img src="https://img.shields.io/badge/NestJS-E0234E?style=flat-square&amp;logo=nestjs&amp;logoColor=white" alt="NestJS"></a>
  <a href="https://www.postgresql.org/"><img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&amp;logo=postgresql&amp;logoColor=white" alt="PostgreSQL"></a>
  <a href="https://orm.drizzle.team/"><img src="https://img.shields.io/badge/Drizzle-1A1A1A?style=flat-square&amp;logo=drizzle&amp;logoColor=C5F74F" alt="Drizzle ORM"></a>
  <a href="https://astro.build/"><img src="https://img.shields.io/badge/Astro-BC52EE?style=flat-square&amp;logo=astro&amp;logoColor=white" alt="Astro"></a>
  <a href="https://www.docker.com/"><img src="https://img.shields.io/badge/Docker-2496ED?style=flat-square&amp;logo=docker&amp;logoColor=white" alt="Docker"></a>
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="docs/user-guide.md">使用指南</a> ·
  <a href="docs/capture-cards.md">收集箱</a> ·
  <a href="docs/internal-agent.md">内置助手</a> ·
  <a href="docs/personal-blog.md">个人博客</a> ·
  <a href="docs/README.md">全部文档</a>
</p>

---

DontsKb 是一个自托管的个人知识工作区，提供中文界面和块编辑器。你可以把收集的资料整理成页面，通过引用和搜索查找相关内容，也可以请内置助手阅读、检索或准备修改。选定的文章经预览、确认后，可发布到独立的个人博客。

Web、macOS 和 Android 客户端共用同一工作区，Chromium 扩展和 `dontskb` CLI 提供其他收集入口。正文、附件、历史版本和助手任务保存在自己的服务上，支持 Docker Compose 部署。当前采用单用户、单工作区模式，由部署者初始化账号。

## 你可以用它做什么

| 用途 | 功能 |
| --- | --- |
| 收集与整理 | 保存链接、网页摘录、想法和图片，按条件筛选、关联页面或归档。多张卡片可预览后合并成文。配置模型与网页提取后，新卡片可在后台生成标题、摘要和整理建议 |
| 写作与排版 | 块编辑器支持标题、列表、表格、折叠块和分栏，可用斜杠菜单、块拖拽和查找替换编辑。正文可插入图片、附件、Mermaid 和 Draw.io 图表，代码支持语法高亮 |
| 页面组织与关系 | 用页面树、收藏、标签、最近访问和中文全文搜索查找内容。“引用”显示本页引用的页面，“反向链接”显示引用本页的页面。两类关系都可展开上下文、定位引用段落 |
| AI 助手 | 附加文章、选区、草稿或附件，让助手回答问题、联网检索或润色。复杂任务保留进度和材料，并提供继续入口。写入页面前需预览、确认修改 |
| 个人博客 | 在独立域名展示个人资料和选定文章，提供归档、标签、搜索、RSS 与 sitemap。每次发布或更新都需确认，已公开的文章可以撤回 |
| 保存与恢复 | 自动保存编辑内容，保留本地草稿，提示修订冲突。可通过历史检查点、版本对比和回收站恢复内容；支持 Markdown 和附件 ZIP 导出、批量导入及应用内结构化复制 |
| 存储与备份 | PostgreSQL 保存已提交的数据，私有附件可存 local 或 S3。数据库与附件联合备份，只恢复到空目标；支持过期上传清理 |

主题、正文字体和正文宽度随账号保存，换设备登录后会恢复。侧栏尺寸等布局偏好保留在本机。详细操作见[使用指南](docs/user-guide.md)。

## 选择你的入口

| 入口 | 适合做什么 | 开始使用 |
| --- | --- | --- |
| Web 工作区 | 写作、管理页面、整理收集箱、使用助手与发布博客 | [快速开始](#快速开始) · [使用指南](docs/user-guide.md) |
| macOS 客户端 | 使用同一工作区，快捷键唤起收集、原生下载与钥匙串登录 | [安装、开发与更新](docs/desktop.md) |
| Android 客户端 | 折叠屏阅读、搜索、系统分享收集与本机草稿恢复 | [APK、构建与验证](docs/android.md) |
| Chromium 扩展 | 收藏当前网页、附加备注或收集选中文字 | [安装与设备授权](apps/browser-extension/README.md) |
| CLI + AI Skill | 让外部 Agent 搜索、阅读、收集、预览并提交页面变更 | [CLI 指南](docs/cli.md) · [收集 Skill](apps/cli/skills/dontskb-capture/SKILL.md) |
| Node.js SDK | 在脚本中复用认证、可恢复变更与附件流程 | [@dontskb/sdk](packages/sdk/README.md) |

桌面端连接已有的 DontsKb 服务。扩展与 CLI 在浏览器中完成设备授权后接入：扩展通过 ZIP 安装，使用浏览器开发者模式；CLI 可从仓库 Release 安装或本地构建。SDK 是仓库内私有工作区包。

## 快速开始

### 在本机试用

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

### 部署到自己的服务器

从 [.env.production.example](.env.production.example) 准备私有配置，设置独立凭据、公网 HTTPS 和回源保护。执行 Compose 命令时，用 `--env-file` 指定该文件。完整步骤见[生产运维手册](docs/operations.md)，外部 PostgreSQL 见[外部数据库部署](docs/operations.md#external-postgresql)。

助手和博客可以按需开启：

- 启用内置助手时，先配置独立的 `SETTINGS_ENCRYPTION_KEY`，再到应用设置中填写模型连接。网页检索与提取需要 Tavily 配置。见[内置助手](docs/internal-agent.md)。
- 启用个人博客时，配置独立博客域名，并启用 `blog` Compose profile，再在设置中预览、发布站点资料。见[个人博客部署](docs/personal-blog.md#可选生产部署)。

## 本地开发

需要 Node.js ≥ 22.22、Corepack 和 Docker Compose，pnpm 版本由仓库固定。首次启动需按[开发指南](docs/development.md)准备 `.env`、填写密钥、迁移数据库并初始化账号。完成后日常运行：

```bash
corepack pnpm install
corepack pnpm dev:infra
corepack pnpm dev
```

打开 [localhost:5173](http://localhost:5173)。Web 和 API 在本机热更新，独立开发 Compose 提供 PostgreSQL 与 MinIO。桌面端开发另需 Rust 与 Xcode，见[桌面端开发](docs/desktop.md#开发与构建)；博客开发见[个人博客](docs/personal-blog.md#本地开发)。

按影响范围执行 `corepack pnpm test:changed`、`corepack pnpm check:changed`；跨包检查使用 `corepack pnpm verify`。真实数据库、浏览器和恢复演练另按[测试与环境说明](docs/testing-and-environments.md)选择。

## 系统概览

```mermaid
flowchart LR
    Workspace["Web · macOS · Android<br/>React · Tiptap"] --> Entry["Caddy<br/>按域名路由"]
    Tools["CLI · Chromium 扩展"] --> Entry
    Reader["博客读者"] --> Entry
    Entry --> Web["Web 静态资源"]
    Entry --> API["NestJS API<br/>知识 · 收集 · Pi 助手 · 发布"]
    Entry --> Blog["Astro 博客<br/>可选独立站点"]
    Blog -->|"公开阅读 API"| API
    API --> DB[("PostgreSQL")]
    API --> Assets[("私有附件<br/>local / S3")]
```

正文以版本化 Tiptap / ProseMirror JSON 为准，Markdown 用于交换。Web、桌面和外部工具使用同一套公开 HTTP 接口。

助手提交修改时，服务端检查文章修订并要求用户确认。博客读取单独保存的发布版本，知识库中的后续编辑不会自动更新公开文章。

```text
apps/web/                React 工作区、编辑器界面与助手
apps/api/                业务模块、公开 API 与数据库迁移
apps/desktop/            Tauri macOS 客户端
apps/mobile/             Tauri Android 折叠屏客户端
apps/browser-extension/  Chromium 收集扩展
apps/cli/                dontskb CLI 与收集 Skill
apps/blog/               Astro 个人博客
packages/editor/         正文契约、编辑扩展与 Markdown 转换
packages/api-client/     OpenAPI 契约与 HTTP 客户端
packages/sdk/            Node.js SDK
packages/ui/             Web、桌面与扩展的公共组件与主题
packages/blog-content/   博客内容转换与阅读契约
packages/shared/         共享类型
ops/ · scripts/ · tests/ 部署、开发与验证工具
docs/                    当前专题文档与历史设计记录
```

详细模块职责、保存流程和数据模型见[架构说明](docs/architecture.md)。

## 文档导航

| 想了解什么 | 从这里开始 |
| --- | --- |
| 产品定位与体验取舍 | [产品与工程共识](docs/product.md) |
| 写作、页面关系与版本恢复 | [使用指南](docs/user-guide.md) · [导航与历史](docs/navigation-and-history.md) |
| 收集资料、后台 AI 处理与整理 | [收集卡片](docs/capture-cards.md) |
| 助手配置、修改确认与任务运行 | [内置助手](docs/internal-agent.md) · [Agent 运行协议](docs/agent-runtime.md) |
| 导入、导出与回收站 | [使用指南：导出](docs/user-guide.md#导出与跨页面复制) · [导入与回收站](docs/imports-and-trash.md) |
| 个人博客、桌面端与外部工具 | [博客](docs/personal-blog.md) · [桌面端](docs/desktop.md) · [CLI](docs/cli.md) · [扩展](apps/browser-extension/README.md) |
| 开发、组件与验证 | [开发指南](docs/development.md) · [公共组件](docs/components.md) · [测试说明](docs/testing-and-environments.md) |
| 部署、备份与恢复 | [生产运维手册](docs/operations.md) |
| 正文、原子变更与附件接口 | [内容契约](docs/content-contracts.md) · [变更 API](docs/content-changes-api.md) · [附件 API](docs/assets-api.md) |

全部专题与特定版本的验收记录见[文档导航](docs/README.md)。

## 当前边界

- 当前面向个人使用，尚不支持多人实时协作或完整离线知识库。本地草稿保留未同步修改，修订冲突需要手动处理。
- 助手能力取决于已配置的模型和工具。生成建议、等待确认和写入页面是不同状态。收集卡片保存成功后，网页正文可能尚未提取；已提取的正文也不构成完整网页归档。
- 博客是可选的公开阅读站点，文章需要单独发布。删除知识库中的来源页面不会自动撤回已发布文章。
- Markdown 交换可能损失复杂排版，导出时会记录转换告警。页面导出不能代替数据库与附件的联合备份。Draw.io 使用官方在线嵌入画布编辑，需要联网，图表内容会加载到该页面。
