# 开发指南

[文档导航](README.md) · [客户端与后端边界](client-backend-boundary.md)

## 当前Java开发入口

本仓库是 Web、Astro reader、CLI、扩展及原生壳的客户端 monorepo。唯一业务后端为同级 DontsKb-server 的 Java25/SpringMVC 应用。Node >=22.22、Corepack 与 package.json 固定的 pnpm 用于客户端工具链，不再有 Node 业务 API。

先在服务端按其开发指南运行 ./mvnw verify、python3 scripts/dev.py up，并用 python3 scripts/dev.py init-user owner 交互初始化账号；已有账号不重复初始化。后端拥有自己的 PostgreSQL/Redis/S3 和忽略的 .local 配置，不读取客户端旧 .env 或旧数据。

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

默认查找相邻后端；非相邻目录用 DONTS_BACKEND_ROOT 指定。入口委托后端 scripts/workspace.py，启动 Java8080、Web5173 和 Astro4321。Vite 的 /api 指向 Java，/blog、/blog-preview、/_astro 指向 reader。Ctrl+C 只停止本次进程，保留中间件与数据。Java 修改后重新构建；Web 保持热更新。

## 已运行后端与 redesign 工作树

后端已在 8080 运行时，只启动本工作树的 Vite，不运行会管理 Java 进程的 `pnpm dev`。主工作区占用 5173，`redesign` 使用 5174：

```sh
cd apps/web
corepack pnpm exec vite --port 5174 --strictPort
```

需要查看 Agent 时，用以下命令替代上面的启动命令；修改 `VITE_AGENT_PREVIEW` 后须重启自己启动的 Vite。该开关只开启开发界面入口，不提供模型配置，也不证明真实模型可用；默认关闭。

```sh
VITE_AGENT_PREVIEW=true corepack pnpm exec vite --port 5174 --strictPort
```

以下回归命令在仓库根目录运行。`E2E_LAYOUT_FIXTURE=true` 由 Playwright 测试进程读取，用于启用纯布局 fixture 用例，不是 Vite 开关。全量重写回归需要先以上述命令启动 Agent 预览，再执行测试；默认环境回归则用不带 Agent 预览开关的 Vite。

```sh
E2E_BASE_URL=http://localhost:5174 E2E_LAYOUT_FIXTURE=true corepack pnpm --filter @dontskb/web exec playwright test
```

认证回归另需环境变量 `DONTSKB_TEST_PASSWORD`，不得写入文件或日志。测试数据使用任务前缀和时间戳，只清理本轮创建的数据，不修改共享账号偏好。结束时停止自己启动的开发进程；其他并行工作树的分支、端口与范围见[任务执行规则](redesign/tasks/README.md)。

## 组件与样式

[鼠尾草设计系统](design/design-system.md)是当前公共 UI 约定，组件唯一入口为 `@dontskb/ui/kit/*`，图标使用 `lucide-react`。状态与业务数据留在 feature，不在 kit 中调用业务 API。Web、桌面和 Android 共用 Web 界面；扩展直接使用 kit，不导入 Web 内部源码。

组件样式使用 Tailwind v4 的 `kb-*` 名称，颜色、圆角、阴影与动效以 `packages/ui/src/kit/theme.css` 为准，不写裸色值，不启用 Preflight。全局规则在 `apps/web/src/styles/base.css`，正文、ProseMirror 和 NodeView 内部规则在 `features/editor/editor-content.css`；不再添加过渡样式文件。旧 `tokens.css` / `tailwind.css` 的兼容别名仅供现有调用方，不作为新规则来源。

保持减少动效、减少透明、强制颜色和粗指针适配；状态带文字，图标按钮有可访问名称与提示。菜单、弹窗和编辑器的组合输入、选区、关闭保护和焦点返回由现有控制器负责，不能为换肤删除或放宽测试。开发画廊 `/dev/design-system?theme=light`（或 `dark`）无需登录；[视觉稿](redesign/mockups/)用于比例和层次对照。

## 目录与依赖边界

大 feature 按具体功能分组，同一功能的组件、状态和适配代码放在一起。根目录保留页面入口、跨组契约与少量组装文件；小功能不必机械增加子目录。正文样式继续使用 `features/editor/editor-content.css` 单一入口。

跨 feature 导入必须经过 `apps/web/feature-boundaries.json` 列出的模块；新增公开入口时同时说明其消费者，避免直接暴露整个 UI 实现。功能内部可以直接引用同组或同 feature 模块，不添加全量 barrel。

移动模块时同时更新静态导入、类型导入、动态导入、测试 mock、浏览器 `/src/...` URL 和 CSS 引用。平台模块不依赖业务 feature 或应用路由，原生动作由应用装配。依赖守卫通过 `corepack pnpm test:tooling` 执行。

## 公开协议生成

Java OpenAPI 是唯一协议来源。修改后生成客户端镜像和类型，不手改生成文件：

```sh
corepack pnpm --filter @dontskb/api-client backend:generate --source "$DONTS_BACKEND_ROOT/backend-app/src/main/resources/static/openapi.yaml"
node apps/cli/scripts/generate-content-schema.mjs
```

API 客户端只提供 createBackendClient / backendData / BackendComponents；SDK 使用 `@dontskb/sdk` 根入口的 `createClient`。认证是 opaque Bearer，没有 JWT refresh；旧存储命名空间不被认领。Java 内容为 schemaVersion=4 的原生 editor 树，本地编辑器版本与传输版本分开解释。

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
