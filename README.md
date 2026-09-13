<h1 align="center">DontsKb</h1>

<p align="center">自托管的个人知识工作区</p>
<p align="center">用块编辑器记录想法，用页面、链接和搜索整理知识。</p>

<p align="center">
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&amp;logo=typescript&amp;logoColor=white" alt="TypeScript"></a>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-20232A?style=flat-square&amp;logo=react&amp;logoColor=61DAFB" alt="React"></a>
  <a href="https://vite.dev/"><img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&amp;logo=vite&amp;logoColor=white" alt="Vite"></a>
  <a href="https://tiptap.dev/"><img src="https://img.shields.io/badge/Tiptap-1A1A1A?style=flat-square&amp;logo=tiptap&amp;logoColor=white" alt="Tiptap"></a>
  <br>
  <a href="https://nestjs.com/"><img src="https://img.shields.io/badge/NestJS-E0234E?style=flat-square&amp;logo=nestjs&amp;logoColor=white" alt="NestJS"></a>
  <a href="https://www.postgresql.org/"><img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&amp;logo=postgresql&amp;logoColor=white" alt="PostgreSQL"></a>
  <a href="https://orm.drizzle.team/"><img src="https://img.shields.io/badge/Drizzle-1A1A1A?style=flat-square&amp;logo=drizzle&amp;logoColor=C5F74F" alt="Drizzle ORM"></a>
  <a href="https://www.docker.com/"><img src="https://img.shields.io/badge/Docker-2496ED?style=flat-square&amp;logo=docker&amp;logoColor=white" alt="Docker"></a>
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="docs/user-guide.md">使用指南</a> ·
  <a href="docs/product.md">产品共识</a> ·
  <a href="docs/development.md">本地开发</a> ·
  <a href="docs/operations.md">部署文档</a> ·
  <a href="docs/architecture.md">架构说明</a>
</p>

---

DontsKb 面向个人写作和知识整理，提供中文界面、块编辑器和可调整的页面侧栏。正文、附件与历史版本由你自己的服务保存，支持 Docker Compose 部署。

Agent / CLI 的服务端内容基础已提供按块读取、变更预览及幂等原子提交；接口、并发与历史规则见[文档变更 API](docs/content-changes-api.md)。内置 Pi 助手可使用这些能力，经预览和用户确认后写入；配置与使用见[内置助手](docs/internal-agent.md)。命令行客户端 `dontskb` 供外部 Agent 经浏览器设备授权后无密码操作知识库（搜索、阅读、原子变更与图片/图表/附件），构建与使用见[CLI 使用指南](docs/cli.md)。


目前采用**单用户、单工作区**模式，提供浏览器访问，账号由部署者初始化。

## 核心能力

| | 你可以做什么 |
| --- | --- |
| **写作与排版** | 使用标题、列表、表格、折叠块和分栏组织正文；通过斜杠菜单、工具栏、块拖拽和文档内查找替换完成编辑 |
| **页面与知识关联** | 用页面树、收藏和标签整理内容，通过最近访问、内部链接、反向链接、大纲与可筛选的中文全文搜索找到内容 |
| **图片与图表** | 上传私有图片和附件，调整图片尺寸与说明；编写带语法高亮的代码，绘制 Mermaid 或 Draw.io 图表 |
| **保存与恢复** | 自动保存、IndexedDB 本地草稿、修订冲突提示、历史检查点、版本对比与页面回收站，保留修改和恢复入口 |
| **内容迁移** | 选择页面导出 Markdown 与附件 ZIP，预览并批量导入文件；应用内复制保留图片、附件和内部链接 |
| **自托管存储** | PostgreSQL 保存正式内容，附件可存本地或私有 S3；支持联合备份、空目标恢复与过期上传清理 |

详细操作见[使用指南](docs/user-guide.md)，导入规则与删除恢复见[导入与回收站](docs/imports-and-trash.md)。

## 快速开始

需要 Git、Docker Engine 和 Compose，且本机 `8080` 端口可用。

```bash
git clone git@github.com:CrxusDonts/DontsKb.git
cd DontsKb

docker compose --env-file .env.test.example up -d --build --wait
```

服务启动后，初始化所有者账号：

```bash
docker compose --env-file .env.test.example run --rm migrate \
  corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
```

按提示输入密码，然后访问 **[localhost:8080](http://localhost:8080)** 登录。所有者初始化不会重置已有账号密码。

此入口使用仅限本机的测试配置，附件默认保存到本地持久化卷。完整栈只暴露 Caddy 入口，数据库迁移在 API 启动前执行；停止容器不会删除数据卷。

部署到服务器时，请使用 [.env.production.example](.env.production.example) 准备私有配置，替换凭据并配置公网 HTTPS 与回源保护。`.env.prod` 等自定义文件名需通过 `--env-file` 显式指定，完整步骤见[生产运维手册](docs/operations.md)。

使用腾讯云等外部 PostgreSQL 时，最后叠加 `compose.external-db.yaml`，让 API、迁移与备份直接连接 `DATABASE_URL`，不启动自部署 PostgreSQL。外部模式默认 PG 16，自部署仍默认 PG 17；用 `POSTGRES_MAJOR_VERSION` 显式匹配目标版本。连接、导入及现有服务器切换顺序见[外部数据库部署](docs/operations.md#external-postgresql)。

## 本地开发

需要 **Node.js ≥ 22.22、Corepack、Docker Compose**。pnpm 版本由仓库固定。

首次开发按[开发指南](docs/development.md)准备 `.env`、填写密钥、迁移数据库并初始化所有者；完成后日常使用：

```bash
corepack pnpm install
corepack pnpm dev:infra
corepack pnpm dev
```

打开 **[localhost:5173](http://localhost:5173)**。Web 和 API 在本机热更新，PostgreSQL 与 MinIO 由独立的开发 Compose 管理。开发模板默认使用 MinIO，部署测试模板默认使用 local；启动基础设施不会自动迁移已有附件。

| 命令 | 用途 |
| --- | --- |
| `corepack pnpm dev:infra:status` | 查看开发基础设施状态 |
| `corepack pnpm dev:infra:stop` | 停止开发基础设施，保留数据卷 |
| `corepack pnpm test:changed` | 测试相对 HEAD 的未提交改动及消费者 |
| `corepack pnpm check:changed` | 检查对应包的类型 |
| `corepack pnpm lint` | Biome 静态检查：领域层依赖边界与死代码 |
| `corepack pnpm verify` | 静态检查、包级测试、类型检查、构建及产物、备份和工具检查 |

真实数据库、浏览器和恢复演练按影响范围单独执行。完整命令与环境隔离要求见[测试与环境说明](docs/testing-and-environments.md)。

## 系统概览

```mermaid
flowchart LR
    Browser["浏览器<br/>React · Tiptap"] --> Entry["Caddy<br/>同源入口"]
    Entry --> Web["Web 静态资源"]
    Entry --> API["NestJS API"]
    API --> DB[("PostgreSQL<br/>正文 · 关系 · 历史")]
    API --> Local[("local 附件")]
    API -->|"授权与校验"| S3[("私有 S3 附件")]
    Browser -->|"预签名上传与读取"| S3
```

正文以带版本的 Tiptap / ProseMirror JSON 保存，Markdown 用于交换。API 按业务模块组织，Web 通过 OpenAPI 类型化客户端访问；附件存储可选择 local 或 S3。

```text
apps/web/             浏览器应用与编辑界面
apps/api/             API、业务模块和数据库迁移
packages/editor/      内容格式、编辑扩展和 Markdown 转换
packages/api-client/  OpenAPI 契约与 HTTP 客户端
packages/sdk/         Node.js SDK：会话、可恢复变更和附件流程
packages/shared/      共享类型
ops/ · scripts/       部署、开发与运维工具
tests/                根级运维和工具测试
docs/                 使用、开发、架构与验收文档
```

模块职责、保存流程、附件授权和 ER 图见[架构与数据模型](docs/architecture.md)。

## 文档

| 想了解什么 | 从这里开始 |
| --- | --- |
| 产品为什么这样设计、遇到取舍如何判断 | [产品与工程共识](docs/product.md) |
| 如何写作、整理页面和使用图表 | [使用指南](docs/user-guide.md) |
| 如何导入、导出和恢复删除的页面 | [使用指南：导出](docs/user-guide.md#导出与跨页面复制) · [导入与回收站](docs/imports-and-trash.md) |
| 如何搭建开发环境和配置存储 | [开发指南](docs/development.md) |
| 如何部署、备份和恢复服务 | [生产运维手册](docs/operations.md) |
| 如何理解模块、数据表和接口 | [架构与数据模型](docs/architecture.md) · [附件 API](docs/assets-api.md) |
| 如何验证改动 | [测试与环境说明](docs/testing-and-environments.md) |
| 历史设计和验收依据 | [文档导航](docs/README.md) |

## 当前边界

- 本地草稿保护未同步修改，尚不构成完整离线工作区；修订冲突需要手动处理。
- Markdown 交换可能损失复杂排版，导出会记录转换告警；服务备份与页面导出用途不同。
- Draw.io 编辑使用官方在线嵌入画布，需要联网，图表内容会加载到该页面。
- 当前提供 Web 端与通过私有 GitHub Release 安装的 `dontskb` CLI（也可本地构建，见[CLI 使用指南](docs/cli.md)）；原生客户端与多人协作尚未提供。真实 R2、物理中文输入法等验收范围以[对应报告](docs/README.md#设计与历史验收)为准。

## SDK

脚本、内置 `dontskb` CLI 和外部 Agent 可复用仓库内私有 [@dontskb/sdk](packages/sdk/README.md)。无需发布 npm；Web 会话、草稿和自动保存继续由 Web 管理。

收集箱支持先保存链接、摘录、想法和图片，再关联或整理为页面；提供 Web、CLI + AI Skill 和 Chromium 扩展入口。链接预览尽力生成，收藏成功不依赖预览。见[收集卡片指南](docs/capture-cards.md)。
