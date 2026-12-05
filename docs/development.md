# 开发指南

[首页](../README.md) / [文档中心](README.md) / 开发、测试与运维

本仓库统一管理多端客户端（Web、Flutter macOS 与 Android、内嵌编辑器、浏览器扩展、CLI 与共享包）以及 `backend/` 下的 Java 25 / Spring Boot 4.1.2 八模块业务后端。前端与工具链固定使用 Node >= 22.22、Corepack 与 `pnpm@11.25.0`。

## 本地全栈启动

首次在本地跑起来分两步：先在 `backend/` 打包 JAR、拉起开发用中间件（PostgreSQL / Redis / SeaweedFS）并初始化个人账号，再回到仓库根目录启动全栈入口。

```sh
# 1. 准备 Java 后端与本地开发中间件（详见 backend/docs/development.md）
cd backend
./mvnw verify
python3 scripts/dev.py up
python3 scripts/dev.py init-user owner   # 已有账号时跳过

# 2. 回到仓库根目录安装前端依赖并启动前后端联调
cd ..
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

`corepack pnpm dev` 默认查找同仓 `backend/`（可用 `DONTS_BACKEND_ROOT` 指定其他路径），并委托 `backend/scripts/workspace.py` 同时拉起 Java（`127.0.0.1:8080`）和 Web Vite（`http://localhost:5173`）。Vite 会把 `/api`、`/health`、博客页面、预览、资源和 `/robots.txt` 代理到 Java，同时在公开博客路径剥离登录凭据，让本地行为和线上保持一致。按 `Ctrl+C` 只停掉本次进程，不会删除中间件数据。

如果后端已经在 `8080` 跑着，你只想单独起 Vite 调界面，直接运行：

```sh
corepack pnpm --filter @dontskb/web dev
```

改动 Java 代码后需要重新 `./mvnw verify` 并重启后端；改动 Web 代码自动热更新，发布博客文章也无需重跑前端构建。

## Flutter 原生端与内嵌编辑器

macOS 和 Android 原生端在 `apps/flutter_client`（固定 Flutter 3.50.1），文章编辑区与博客后台预览分别把 `apps/editor-host` 和 `@dontskb/blog` 的静态产物嵌进 WebView 运行。编译或调试 Flutter 端之前，先在根目录把这两份产物建好：

```sh
corepack pnpm --filter @dontskb/editor-host build
corepack pnpm --filter @dontskb/blog build:desktop-preview
```

macOS 联调、打包与 Sparkle 更新看[Flutter 原生客户端](../apps/flutter_client/README.md)；Android 折叠屏、签名证书与 APK 构建看[Android 客户端](android.md)。

## 设计系统与样式边界

全工作区采用 [Native 设计系统](design/design-system.md)（液态玻璃视觉体系，视觉母本见 [DESIGN.md](../DESIGN.md)）：

- **Web 与浏览器扩展**：基础组件统一从 `@dontskb/ui/kit/*` 导入，图标统一用 `lucide-react`；颜色、圆角、磨砂玻璃与明暗自适应代码块变量集中在 `packages/ui/src/kit/theme.css`（Tailwind v4 `kb-*` 类）。样式层刻意不启用 Tailwind Preflight 重置，避免冲掉 Tiptap 编辑器与正文默认排版。业务状态和 API 请求留在各自 feature 内，扩展直接复用 `@dontskb/ui`，不跨包引用 Web 源码。本地开发可访问免登录组件画廊 `/dev/design-system?theme=light`（或 `dark`）。
- **Flutter 与内嵌编辑器**：Flutter 在 `apps/flutter_client/lib/ui/core/kb_tokens.dart` 和 `ui_core.dart` 中保持 1:1 Token 映射；`apps/editor-host/public/editor.css` 同步镜像 `--kb-*` 变量，让 WebView 编辑区与宿主实感纸面底色一致。
- **独立公开博客**：公开博客（`backend/blog/frontend`）保留自己的阅读样式，不套用工作区 Native 外观。会被公开博客共享导入的 `packages/editor/src/browser/rich-blocks.css` 与 `rich-block-renderer.ts` 保持中立，避免工作区换肤波及线上博客。
- **无障碍与编辑体验底线**：保留对 `prefers-reduced-motion`、`prefers-reduced-transparency`、`forced-colors` 和 44px 粗指针热区的支持；改样式时不放宽输入法组合、选区、焦点返回和离开保护测试。

## 前端目录与依赖边界

`apps/web/src/features/` 按共同演进的功能域划分，不按文件类型平铺。跨 feature 引用必须列在 `apps/web/feature-boundaries.json` 中，不暴露全量聚合 barrel；`platform/` 只承接传输、存储与原生桥接，不反向导入 `app/` 或业务 feature。这些依赖方向由 `corepack pnpm test:tooling` 自动守卫。

## OpenAPI 契约与类型生成

服务端静态文件 [openapi.yaml](../backend/backend-app/src/main/resources/static/openapi.yaml) 是全仓唯一的 HTTP 协议源。改完后端接口后，运行这两条命令同步客户端类型与 CLI schema，不要手改生成产物：

```sh
corepack pnpm --filter @dontskb/api-client backend:generate --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"
node apps/cli/scripts/generate-content-schema.mjs
```

API 客户端导出 `createBackendClient`、`backendData` 和 `BackendComponents`；SDK 从 `@dontskb/sdk` 根入口导出 `createClient`。正文传输格式固定为 `{schemaVersion: 4, editor: ...}`，由适配层与客户端本地编辑器版本 10 显式转换。

## 本地验证入口

```sh
corepack pnpm test:changed    # 只跑相对 HEAD 受影响包的单测
corepack pnpm check:changed   # 只跑受影响包的类型检查
corepack pnpm verify          # 完整 lint、format、弃用检查、文档断链、单测、类型、构建与工具链检查
corepack pnpm test:e2e        # 委托 backend/scripts/test_client.py 跑隔离 Java + 浏览器验收
corepack pnpm test:agent      # 委托 backend/scripts/test_agent.py 跑隔离 Agent 验收
```

`verify` 不依赖模型密钥或日常数据库，但包含一条需要本地 Docker 的 Caddy 容器校验。不同改动该选哪套验证，见[测试与环境说明](testing-and-environments.md)。

## 发布日志与 Release 规范

四条发布产线（`flutter-macos-v*`、`android-v*`、`v*` CLI、`browser-extension-v*`）都由 [generate-release-notes.mjs](../scripts/generate-release-notes.mjs) 自动生成中文 Release 日志。脚本只比较同一产线的上一个正式 tag，按产线路径过滤提交，并依照[Git 提交规范](commit-convention.md)归类为破坏性变更、新增功能、问题修复和优化改进，自动跳过 `chore(release)`、`test`、`ci`、`docs` 记录并附上安装校验信息。

- GitHub 仓库首页 `Latest` 标记固定归 `flutter-macos-v*` 正式版持有；预发布包、Android、CLI 与浏览器扩展统一带 `--latest=false`，保持各端自动更新与安装脚本的 tag 约定不变。
- 大版本想在日志顶部补充「本次亮点」或升级提醒时，发版前运行 `corepack pnpm release:notes -- --tag <tag> --write` 生成 `docs/releases/<tag>.md`，润色后随发版提交，CI 会自动把它置顶渲染。

## 工作树清理

动手前先看 `git status --short` 和现有差异，保留与当前任务无关的修改、其他工作树和本地产物。不要把 `git clean`、`git reset`、递归删目录或 `docker system prune` 当作顺手步骤。清理已有进程、工作树、数据库、对象存储卷或本地 `.env` 之前，必须先核实归属并获得明确授权。
