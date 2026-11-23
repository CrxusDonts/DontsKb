# 博客浏览器资源

博客 HTML 由 Java 服务根据已发布数据渲染；源码与 Java 模板同属 backend/blog，按同一提交和版本打包。此包只构建 CSS、浏览器脚本和图标，不生成站点或运行 Node 服务。

从产品仓库根执行：

```sh
corepack pnpm --filter @dontskb/blog check
corepack pnpm --filter @dontskb/blog test
corepack pnpm --filter @dontskb/blog build
```

构建默认写入 `dist-assets`；可设置 `BLOG_BUILD_OUTPUT` 指向独立的构建目录。构建不会清空输出目录，打包时应使用新的空目录，以免包含旧资源。将整个输出目录（包含 `.vite/manifest.json`）打包到 Java classpath 的 `static/blog-assets`，从 `/blog-assets/` 提供服务。manifest 中的 `src/entries/blog.ts` 是通用模块，其 `css` 是页面样式；`src/entries/preview.ts` 仅供预览页面加载。资源及其动态依赖由 Vite 生成带哈希的文件名。

预览页面由服务端提供可信父窗口来源列表，浏览器桥接校验父窗口、精确来源与 nonce 后才接收内容，不接收应用凭据。主题初始化在页面 head 中同步执行，以避免闪烁。

Web 和 macOS 的发布预览复用公开页的站点简介与正文布局。正文预览使用发布快照中的标签、预计阅读时间和标题锚点，支持宽窗侧栏和窄窗抽屉。明确授权的附件在预览中显示文件名和大小，公开后才提供匿名下载链接。macOS 通过 Java 公开接口补充当前公开的站点名和首页文章，复用公开首页的排序与前六篇范围。已发布文章显示已认证记录中的首次公开日期，新文章首次确认后才有该日期。跨页跳转仍由公开站点提供。
