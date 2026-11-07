# 博客阅读服务

现有 Astro SSR 与阅读组件已接入 Java 公开快照 API，发布向导、opaque iframe 预览与匿名 reader 已在隔离真实环境完成验收。本轮未切换生产或发布新产物。

沿用 Astro SSR 与现有阅读组件。匿名读取 Java `/api/v1/public/blog/{siteKey}/...`；不携带应用 Bearer 或 Cookie。公开文章为 `/blog/{siteKey}/{slug}`，首页为 `/blog/{siteKey}`，归档、标签、搜索、About、RSS 和 sitemap 位于该站点的 `/-/` 子路径。

开发入口由 Web Vite 提供：`/api` 代理 Java，`/blog`（包含 `/blog-preview`）和 `/_astro` 代理本服务。构建后启动示例：

```sh
corepack pnpm --filter @dontskb/blog build
HOST=127.0.0.1 PORT=4321 BLOG_API_ORIGIN=http://127.0.0.1:8080 BLOG_ORIGIN=http://localhost:5173 APP_ORIGINS='http://localhost:5173,tauri://localhost,http://tauri.localhost,https://tauri.localhost' node apps/blog/dist/server/entry.mjs
```

`BLOG_API_ORIGIN` 是服务器访问 Java 的地址；`BLOG_ORIGIN` 是用户实际访问的前端 origin，用于公开链接。发布向导预览使用仅 `allow-scripts` 的 opaque iframe，不向 iframe 传递应用凭据。其公开 `/_astro` 模块资源必须允许跨 origin 加载（`Access-Control-Allow-Origin: *`）；私有预览图片由父窗口鉴权读取，再以字节传入。

`APP_ORIGINS` 以逗号或空白分隔，必须是明确可信的父窗口 origin；未配置时兼容单个 `APP_ORIGIN`，默认 `http://localhost:5173`。只有配置列表、父窗口 source 与 nonce 同时匹配才接受预览正文，CSP `frame-ancestors` 使用同一列表。部署只配置实际需要的原点，不使用通配符或 `null`。

`/health` 只表示 Astro 进程存活。Java readiness 和某个站点是否已公开是不同检查。类型、阅读协议和渲染单测分别执行 `corepack pnpm --filter @dontskb/blog check` 与 `corepack pnpm --filter @dontskb/blog test`；真实 Java UI 验收由隔离客户端环境执行。旧独立 browser/publishing 脚本包含旧 Nest/Agent fixture，不能作为新 Java 联调证据。
