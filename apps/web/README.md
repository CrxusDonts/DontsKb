# Web 工作区

React/Tiptap 工作区仅接入同级 Java 后端，保留页面树、编辑器、收集工作台、发布向导和统一设置。个人 Agent 位于 features/personal-agent，生产开关关闭，本地显式 VITE_AGENT_PREVIEW=true 可预览。旧 Nest/Pi Agent、旧模型设置与请求路径已删除。

在相邻 `DontsKb-server` 按其开发指南构建并初始化后，回到仓库根目录执行 `corepack pnpm dev`，访问 `http://localhost:5173`。该统一入口启动 Web、Java8080 和 Astro4321；`/api` 代理 Java，`/blog`、`/blog-preview`、`/_astro` 代理 reader，不读取旧根 `.env`。直接 `corepack pnpm --filter @dontskb/web dev` 只启动 Vite，所需服务须另行就绪。

业务使用 `useBackendClient` 和 `backendData`，类型从 Java 权威 OpenAPI 生成。登录使用用户名与最长 12 小时的 opaque Bearer，会话不刷新，也不认领旧 JWT/refresh 命名空间。正文保留 `{schemaVersion:4,editor:...}` 的原生编辑器 JSON，不能将旧局部正文强断言成当前模型。

本轮已完成隔离真实 Java UI 验收，覆盖保存与草稿重试、知识组织/历史/回收、收集与转换、附件、偏好、发布、导入导出及设备授权。入口是后端 `python3 scripts/test_client.py --client-root <本仓库>`，不会使用日常数据库；普通受控 HTTP fixture 与真实 Java 结果分别报告。此次未切换生产或发布新客户端，浏览器证据不代替 Android/macOS 真机验收。

启动与契约选择见[开发指南](../../docs/development.md)，reader 与原生配置分别见 [blog](../blog/README.md)、[desktop](../desktop/README.md) 和 [mobile](../mobile/README.md)。
