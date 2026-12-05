# 博客浏览器资源（`@dontskb/blog`）

[项目首页](../../../README.md) · [文档中心](../../../docs/README.md) · [个人博客](../../../docs/personal-blog.md) · [后端首页](../../README.md)

> 公开个人博客和发布预览使用的前端静态资源包，与 Java 模板同在 `backend/blog/` 中按同一提交打包。博客页面 HTML 由 Java 服务直接根据发布快照渲染，本包只负责编译样式、浏览器交互脚本、原生离线预览壳与站点图标，不启动独立的 Node 服务。

## 常用命令

在仓库根目录执行：

```bash
# 类型检查与单元测试
corepack pnpm --filter @dontskb/blog check
corepack pnpm --filter @dontskb/blog test

# 构建公开博客与 Web 预览静态资源（默认输出到 dist-assets/）
corepack pnpm --filter @dontskb/blog build

# 构建 Flutter 客户端离线博客预览资源（输出到 apps/flutter_client/assets/blog-preview/）
corepack pnpm --filter @dontskb/blog build:desktop-preview
```

## 两种构建产物

| 脚本 | 输出路径与内容 | 使用方 |
| --- | --- | --- |
| `build` | 默认写入 `dist-assets/`（可用 `BLOG_BUILD_OUTPUT` 指定空目录），包含 `.vite/manifest.json`、带哈希的 `src/entries/blog.ts`、`src/entries/preview.ts` 与样式文件 | 打进 Java classpath 的 `static/blog-assets`，由服务端在 `/blog-assets/` 提供给公开博客和 Web 预览 |
| `build:desktop-preview` | 写入 `apps/flutter_client/assets/blog-preview/`，产出 `preview.js`，并由 `scripts/build-desktop-preview-shell.mjs` 基于服务端 `templates/blog/preview.html` 生成移除 Thymeleaf 属性的内联 `index.html` | 打进 Flutter 客户端安装包，供 macOS 与 Android 离线预览发布效果 |

执行 `build` 时不会清空已有目录；正式打包请指向一个全新空目录，避免混入旧哈希文件。

## 交互能力与安全边界

- 独立视觉与防闪烁主题：公开博客维护独立的阅读排版和冰蓝书签 Native 风格站点图标（`public/favicon.svg`），不套用工作区的液态玻璃外观。主题初始化脚本在 `<head>` 中同步执行，避免打开页面时明暗闪烁。
- 阅读与富媒体交互：内置代码高亮、Mermaid 图表、嵌入式 HTML 作品自适应、图片与大图的缩放拖拽查看器、折叠块、目录抽屉以及静态站内搜索弹窗。
- 预览桥接安全：Web 预览页只接受服务端下发的可信父窗口来源；浏览器桥接会先核对父窗口、精确 origin 与一次性 nonce，确认无误后再接收正文数据，绝不接收应用凭据。
- 跨端预览一致：Web 与 Flutter（macOS 和 Android）的发布预览复用公开页的站点简介、正文布局、标签、预计阅读时间和标题锚点，同时适配宽屏侧栏与窄屏抽屉。明确授权的附件在预览时只展示文件名与大小，正式公开后才生成匿名下载链接；已发布文章显示首次公开日期，跨页跳转仍由公开站点提供。

## 相关文档

- [个人博客专题说明](../../../docs/personal-blog.md)
- [Flutter 客户端](../../../apps/flutter_client/README.md)
- [@dontskb/editor](../../../packages/editor/README.md)
- [后端运维与打包说明](../../docs/operations.md)
