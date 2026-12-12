# Web 工作区（`@dontskb/web`）

[项目首页](../../README.md) · [文档中心](../../docs/README.md) · [使用指南](../../docs/user-guide.md) · [开发指南](../../docs/development.md)

> DontsApp 的浏览器主工作区，基于 React 19 和 Tiptap 3 构建，直接对接同仓 `backend/` Java 服务。视觉遵循 Native 液态玻璃设计系统，用悬浮玻璃面板承接导航与工具栏，用高可读纸面承接长文写作。

## 常用命令

在仓库根目录执行：

```bash
# 联合启动本地 Java 后端（8080）与 Web 工作区（5173）
corepack pnpm dev

# 仅启动 Vite 开发服务器（需另行启动后端）
corepack pnpm --filter @dontskb/web dev

# 类型检查、构建与测试
corepack pnpm --filter @dontskb/web check
corepack pnpm --filter @dontskb/web build
corepack pnpm --filter @dontskb/web test
corepack pnpm --filter @dontskb/web test:e2e

# 部署到 Cloudflare Workers + Static Assets
corepack pnpm --filter @dontskb/web deploy:cf
```

## 本地联调与部署

1. 先按 [后端开发指南](../../backend/docs/development.md) 完成 Java 构建、本地中间件启动和账号初始化。
2. 回到仓库根目录执行 `corepack pnpm dev`，打开 `http://localhost:5173` 登录即可。本地开发时，Vite 会把 `/api`、`/blog`、`/blog-preview`、`/blog-assets`、`/s/` 和 `/robots.txt` 转发给 `8080` 端口的 Java 服务。
3. 执行 `build` 后，静态产物输出到 `apps/web/dist/`。生产环境支持两种部署方式：
   - Cloudflare Workers + Static Assets：配置在 `wrangler.jsonc` 和 `worker/index.ts`。命中 `/api/*`、`/health/*`、`/blog*`、`/blog-preview*`、`/blog-assets/*`、`/s/*`、`/robots.txt` 时先走 Worker 回源，其余路径直接返回 SPA 静态文件。
   - 自托管 Caddy 容器：通过 `apps/web/Dockerfile` 与 `apps/web/Caddyfile` 打包，编排文件见根目录 `compose.yaml` 和 `deploy/compose.yaml`。

## 工作区包含什么

- 写作与知识库：采用版本化 Tiptap JSON 编辑长文，支持代码块（随明暗主题自适应）、Mermaid、Draw.io 与嵌入式 HTML 作品。页面树、收藏、双源标签、全文检索、反向链接、版本对比恢复、回收站与 Markdown/HTML/ZIP 交换都在同一工作区内完成。
- 首页活动（Workspace Activity）：按日展示写作、收集和 Agent 的活动热图、当天明细以及区间 Token 小计。
- 收集箱：支持瀑布流和时间流两种视图，点开可在双栏灯箱里切换原文、书签与快照，也可以追加时间线笔记、查看后台生成的 AI 摘要或 OCR 结果，随时一键转为正式文章。
- 个人 Agent（Cuelark 界面）：把对话、过程时间线、文件产物预览和审批工作台放在一起。默认写入需要人工确认，也可以按需切到 Bypass 免审批模式并用改前检查点回滚；同时支持派生子 Agent 分栏、分层记忆、输入栏上下文表盘与压缩、远程 MCP 授权、定时任务、从任意消息另开对话以及 E2B 沙箱预览。
- 个人博客：在工作区内管理站点和文章，支持 AI 辅助生成公开摘要、拖放或粘贴封面、实时预览最终公开排版，并按独立快照发布或撤回。

## 开发约定与边界

- 接口与登录会话：所有业务请求经 `useBackendClient` 和 `backendData` 调用 `@dontskb/api-client` 生成的强类型客户端。登录采用用户名密码换取 30 天滑动续期的 opaque Bearer，会话绑定当前 origin，客户端不发独立刷新请求；公开博客路由会自动剥离应用凭据。
- 正文与本地草稿：正文结构始终保持 `{ schemaVersion: 4, editor: ... }`。每次编辑先写入本机 IndexedDB，再异步提交服务器；服务端确认后只清理对应修订的草稿，不会覆盖尚未提交的新改动。
- 设计系统边界：工作区组件复用 `@dontskb/ui` 与 Native 亮暗 Token；公开博客有自己的阅读排版，不套用工作区玻璃壳。
- 验收分层：运行 `python3 backend/scripts/test_client.py --client-root .` 可自动拉起临时中间件做真实 Java 全栈 UI 验收，不触碰日常数据库。Playwright fixture 测试与真实后端验收分开统计，浏览器自动化不能替代 macOS 和 Android 真机验收。

## 相关文档

- [架构与数据模型](../../docs/architecture.md)
- [Native 设计系统](../../docs/design/design-system.md)
- [测试与环境说明](../../docs/testing-and-environments.md)
- [博客浏览器资源](../../backend/blog/frontend/README.md)
