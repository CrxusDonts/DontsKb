# 开发指南

[文档导航](README.md) · [Java-only 边界](java-only.md)

## 当前Java开发入口

本仓库是 Web、Astro reader、CLI、扩展及原生壳的客户端 monorepo。唯一业务后端为同级 DontsKb-server 的 Java25/SpringMVC 应用。Node >=22.22、Corepack 与 package.json 固定的 pnpm 用于客户端工具链，不再有 Node 业务 API。

先在服务端按其开发指南运行 ./mvnw verify、python3 scripts/dev.py up，并用 python3 scripts/dev.py init-user owner 交互初始化账号；已有账号不重复初始化。后端拥有自己的 PostgreSQL/Redis/S3 和忽略的 .local 配置，不读取客户端旧 .env 或旧数据。

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

默认查找相邻后端；非相邻目录用 DONTS_BACKEND_ROOT 指定。入口委托后端 scripts/workspace.py，启动 Java8080、Web5173 和 Astro4321。Vite 的 /api 指向 Java，/blog、/blog-preview、/_astro 指向 reader。Ctrl+C 只停止本次进程，保留中间件与数据。Java 修改后重新构建；Web 保持热更新。

## 公开协议生成

Java OpenAPI 是唯一协议来源。修改后生成客户端镜像和类型，不手改生成文件：

```sh
corepack pnpm --filter @dontskb/api-client backend:generate --source "$DONTS_BACKEND_ROOT/backend-app/src/main/resources/static/openapi.yaml"
node apps/cli/scripts/generate-java-content-schema.mjs
```

API 客户端只提供 createBackendClient / backendData / BackendComponents；SDK 根入口与 /java 是同一实现。认证是 opaque Bearer，没有 JWT refresh；旧存储命名空间不被认领。Java 内容为 schemaVersion=4 的原生 editor 树，本地编辑器版本与传输版本分开解释。

## 验证

```sh
corepack pnpm test:changed
corepack pnpm check:changed
corepack pnpm verify
corepack pnpm test:e2e
corepack pnpm test:agent
```

前两项为包级快速筛选；verify 不依赖模型或数据库。test:e2e/test:integration 委托后端隔离 Java 客户端验收，test:agent 委托 Agent 隔离验收。前提与证据边界见 [测试说明](testing-and-environments.md)。没有旧 Node 数据库测试或迁移入口。

## 工作树清理

开始时记录 git status 和相关差异，保留其他工作树和未提交修改。不将 git clean、reset、目录递归删除或 Docker prune 当作实现步骤。退役文件仅按明确清单删除受 Git 跟踪的源码与配置；目录内忽略的 node_modules、dist、本地数据、截图与私有配置保留。清理既有进程、工作树或数据仍需核实归属和当前授权；不自动删除 .env、附件、数据库、容器或卷。
