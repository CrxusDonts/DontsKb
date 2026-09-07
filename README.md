# <div align="center">DontsKb</div>

<div align="center">
  <img alt="DontsKb banner" src="https://capsule-render.vercel.app/api?type=waving&height=180&color=0:FAF4E8,100:E7D7BD&text=DontsKb&fontColor=4A3B2A&fontSize=52&animation=fadeIn&fontAlignY=35" />
</div>

<div align="center">
  单用户、自托管的知识工作区：块编辑、页面树、标签/内链、版本历史、私有附件与搜索。
</div>

---

## 项目简介

DontsKb 是一个面向个人的知识库应用，当前以 Web 端为主，采用单用户、单工作区模式。

- **编辑器**：基于 Tiptap/ProseMirror 的块编辑体验
- **知识组织**：页面树、标签、`[[` 内链、反向链接
- **内容安全**：自动保存 + 本地草稿，支持冲突提示与恢复
- **版本管理**：自动/手动检查点，历史只读预览与恢复
- **附件能力**：支持 local 与私有 S3（预签名直传、受控读取）
- **搜索**：支持标题、标签与正文检索（含中文）

更多细节见：
- [导入与回收站](docs/imports-and-trash.md)
- [附件 API](docs/assets-api.md)
- [测试与环境说明](docs/testing-and-environments.md)
- [运维手册](docs/operations.md)

## 快速启动（Docker Compose）

适合先体验完整服务。

```bash
docker compose --env-file .env.test.example up -d --build
bash scripts/smoke.sh
docker compose --env-file .env.test.example run --rm migrate \
  corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
```

完成后访问 <http://localhost:8080>，使用初始化账号登录。

## 本地开发

### 环境要求

- Node.js >= 22.22
- Corepack（使用仓库固定 pnpm）
- Docker + Docker Compose（用于 PostgreSQL 与 MinIO）

### 开发步骤

1. 安装依赖

```bash
corepack pnpm install
```

2. 复制并填写本地环境文件（不要提交 `.env`）

```bash
cp .env.example .env
```

需要至少补齐：
- `BETTER_AUTH_SECRET`
- `JWT_SECRET`
- `MINIO_ROOT_PASSWORD`
- `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`（与 MinIO 用户名/密码保持一致）

3. 启动开发基础设施（PostgreSQL + MinIO）

```bash
corepack pnpm dev:infra
```

4. 首次初始化数据库与所有者账号

```bash
DATABASE_URL="${DATABASE_URL:?}" corepack pnpm --filter @dontskb/api db:migrate
corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
```

5. 启动 Web 与 API 热更新

```bash
corepack pnpm dev
```

默认端口：
- Web: `http://localhost:5173`
- API: `http://localhost:3000`
- PostgreSQL: `127.0.0.1:54329`
- MinIO S3: `127.0.0.1:59020`

## 常用命令

```bash
corepack pnpm check
corepack pnpm build
corepack pnpm test:unit
corepack pnpm test:integration   # 需 TEST_DATABASE_URL
corepack pnpm test:auth          # 需 TEST_DATABASE_URL
corepack pnpm test:e2e:chromium
corepack pnpm test:e2e:webkit
corepack pnpm verify
```

更完整的测试分层、隔离要求与执行前提见 [docs/testing-and-environments.md](docs/testing-and-environments.md)。

## 技术栈与目录

- **前端**：React + Vite + Tiptap
- **后端**：NestJS（Express）+ Drizzle + PostgreSQL
- **存储**：local 文件系统或私有 S3
- **工程化**：pnpm workspace + Turbo

```text
apps/
  web/                Web 应用
  api/                API 服务（业务模块、数据库迁移）
packages/
  editor/             编辑器共享能力与内容格式
  api-client/         OpenAPI 契约与客户端
  shared/             共享类型与模型
docs/                 文档与运维说明
tests/                根级工具/运维测试
scripts/              脚本入口
```

## 生产部署与恢复

生产与测试使用同一 `compose.yaml`，通过不同 env 文件区分。

- 生产部署流程、Cloudflare 回源约束：见 [docs/operations.md](docs/operations.md)
- 备份/恢复策略（数据库 + 附件一致性）：见 [docs/operations.md](docs/operations.md)

## 相关文档索引

- [测试与环境说明](docs/testing-and-environments.md)
- [运维手册](docs/operations.md)
- [导入与回收站说明](docs/imports-and-trash.md)
- [附件 API](docs/assets-api.md)
- [产品架构设计（长期）](docs/superpowers/specs/2026-09-05-dontskb-product-architecture-design.md)
