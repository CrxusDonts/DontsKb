# 开发指南

[首页](../README.md) / [文档中心](README.md) / 开发、测试与运维

## 本地全栈启动

从仓库根目录执行。准备 Node.js ≥ 22.22、Corepack、JDK 25、Python ≥ 3.10 和带 Compose 的 Docker。pnpm 版本由 [package.json](../package.json) 固定，Maven 使用仓库自带的 Wrapper。运行 Web 和 Java 不需要 Flutter 或模型密钥。

### 首次运行

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @dontskb/blog build

cd backend
./mvnw verify
python3 scripts/dev.py up
python3 scripts/dev.py init-user owner
cd ..

corepack pnpm dev
```

1. **安装与打包。** 博客和分享页的浏览器资源随 Java 应用分发。即使暂时不打算发布文章，首次打包前也要构建 `@dontskb/blog`。[打包检查](../backend/backend-app/pom.xml)会验证资源目录和 JAR 暂存目录中的 `.vite/manifest.json`。
2. **创建本地环境。** `dev.py up` 启动 PostgreSQL、Redis 和 SeaweedFS。初始化命令会执行迁移，在终端两次询问密码，至少 12 个字符，UTF-8 不超过 72 字节。可以把 `owner` 换成自己的用户名。已有账号时跳过这一步。
3. **登录。** 看到 `Workspace ready` 后打开 [http://localhost:5173](http://localhost:5173)。[Java 就绪检查](http://127.0.0.1:8080/health/ready)直接访问 8080 端口。先试着[写一篇文章](user-guide.md)，或者按[个人 Agent 指南](internal-agent.md)配置模型。

### 再次启动与调试

中间件仍在运行时，在根目录执行 `corepack pnpm dev` 即可。如果开发容器已停止，先在 `backend/` 下运行 `python3 scripts/dev.py up`。Ctrl+C 结束此次 Web 和 Java 进程，保留中间件及其数据。

[联合启动脚本](../backend/scripts/workspace.py)会复制已构建的 JAR，等待 Java 就绪再启动 Vite。Vite 代理 `/api`、博客与预览、`/blog-assets/`、`/s/` 和 `/robots.txt`。公开阅读请求会去掉认证头与 Cookie。

| 现象或任务 | 处理方法 |
| --- | --- |
| 提示缺少博客 manifest | 回仓库根目录执行 `corepack pnpm --filter @dontskb/blog build`，核对 `backend/blog/frontend/dist-assets/.vite/manifest.json` 后重新打包 |
| 提示 JAR 缺失或 Java 改动没有生效 | 在 `backend/` 运行 `./mvnw verify`，重新启动应用。修改博客前端时先重建资源 |
| Java 已经在 8080 监听 | 只启动 Web，执行 `corepack pnpm --filter @dontskb/web dev` |
| 默认端口被占用 | 核对已有进程，或运行 `corepack pnpm dev --backend-port 8082 --web-port 5174`。换 Web 端口时要同步检查对象存储的 CORS |
| 要联调另一份后端检出 | 指定 `DONTS_BACKEND_ROOT=/abs/path/to/backend corepack pnpm dev`，先核实对应开发库和 JAR |
| 模型服务商无法保存 | 查看[主密钥配置](../backend/docs/development.md#个人-agent-本地联调)，保留已经加密过数据的原密钥 |

数据库和文件存储的本地端口、私有配置和迁移约束见[后端开发指南](../backend/docs/development.md#本地开发栈)。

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

`apps/web/src/features/` 按共同演进的功能域划分，不按文件类型平铺。跨 feature 引用必须列在 `apps/web/feature-boundaries.json` 中，不暴露全量聚合 barrel；`platform/` 只承接传输、存储与原生桥接，不反向导入 `app/` 或业务 feature。新功能默认只允许内部引用。例如 `search` 可以在内部新增组件，`shell` 要引用它时，必须先在 `search` 的公开入口列表中登记具体文件。运行 `corepack pnpm test:tooling` 检查依赖方向和入口路径。Web 的静态运行时导入不能形成循环。纯类型引用与动态加载仍须走公开入口，但不计入同步加载链。

文档页还要遵守[工作区与文档的依赖方向](architecture.md#web-模块组织与依赖方向)。页面装配留在 `workspace`，`documents` 通过参数接收所需的数据与回调。即使工作区文件已经公开，文档模块也不能导入它。

## OpenAPI 契约与类型生成

服务端静态文件 [openapi.yaml](../backend/backend-app/src/main/resources/static/openapi.yaml) 是全仓唯一的 HTTP 协议源。改完后端接口后，运行这两条命令同步客户端类型与 CLI schema，不要手改生成产物：

```sh
corepack pnpm --filter @dontskb/api-client backend:generate --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"
node apps/cli/scripts/generate-content-schema.mjs
```

在仓库根目录运行 `corepack pnpm check:api`，可以只读核对 [OpenAPI 镜像](../packages/api-client/backend-openapi.yaml) 和 [TypeScript 声明](../packages/api-client/src/backend-schema.d.ts)。检查直接从 Java 契约生成预期结果，只更新镜像、漏掉声明也会失败。`corepack pnpm verify` 包含这项检查。

API 客户端导出 `createBackendClient`、`backendData` 和 `BackendComponents`；SDK 从 `@dontskb/sdk` 根入口导出 `createClient`。正文传输格式固定为 `{schemaVersion: 4, editor: ...}`，由适配层与客户端本地编辑器版本 10 显式转换。

## 本地验证入口

修改用户可见行为时，按[文档维护指南](documentation.md)找对应专题。涉及 HTTP 或 SSE 时，在同步类型后[核对协议样例](documentation.md#让例子接受检查)。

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
