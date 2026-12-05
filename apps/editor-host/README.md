# 原生编辑器宿主（`@dontskb/editor-host`）

[项目首页](../../README.md) · [文档中心](../../docs/README.md) · [Flutter 客户端](../flutter_client/README.md) · [正文内容契约](../../docs/content-contracts.md)

> 专门打包给 Flutter 原生客户端（macOS `WKWebView` 与 Android Hybrid Composition `WebView`）内嵌使用的 Tiptap 3 编辑器宿主。它复用 `@dontskb/editor` 的块定义与校验逻辑，把正文编辑界面编译成离线静态资源，确保原生端与 Web 端拥有一致的写作与排版体验。

## 常用命令

在仓库根目录执行：

```bash
# 构建主包与 4 个按需特性包，直接输出到 apps/flutter_client/assets/editor/
corepack pnpm --filter @dontskb/editor-host build

# 类型检查
corepack pnpm --filter @dontskb/editor-host check

# 安装浏览器并运行 Playwright 交互测试（支持 Chromium 与 WebKit）
corepack pnpm --filter @dontskb/editor-host exec playwright install chromium webkit
corepack pnpm --filter @dontskb/editor-host test
corepack pnpm --filter @dontskb/editor-host test --browser=webkit
```

## 构建流程与产物结构

执行 `build` 时，先由 `vite.config.ts` 打出核心编辑器包，再由 `vite.optional.config.ts` 按环境变量 `DONTSKB_EDITOR_FEATURE` 依次打出 4 个独立特性包，全部落盘到 `apps/flutter_client/assets/editor/`：

| 产物 | 入口文件 | 作用 |
| --- | --- | --- |
| `editor.js` | `src/editor.ts` | 核心 Tiptap 3 编辑器、标题栏、选区/块/表格工具条、斜杠菜单、内链预览与查找替换 |
| `syntax.js` | `src/syntax-entry.ts` | 代码块语法高亮（按需加载） |
| `mermaid.js` | `src/mermaid-entry.ts` | Mermaid 图表渲染，监听 `data-theme` 随亮暗主题重绘 |
| `drawio.js` | `src/drawio-entry.ts` | Draw.io 官方在线嵌入画布桥接 |
| `html-preview.js` 与 `html-runtime-host.html` | `src/html-preview-entry.ts` | 正文 HTML 作品块的视口自动预览与离线沙箱宿主 |

打包结束钩子还会把 `@dontskb/editor/browser/rich-blocks.css` 直接内联到输出目录的 `code-block.css` 中，这样原生 WebView 在离线状态下加载样式时不需要再解析外部模块。

## 核心约定与边界

- 宿主通信方式：编辑页面经 `src/editor-messages.ts` 与 Flutter Pigeon 通道双向收发事件，完成文档载入、草稿状态同步、图片粘贴缩放、Agent 回答插入与焦点流转。宿主自身不持有登录凭据，也不直接请求后端接口，私有附件由 Flutter 壳受控代取。
- 视觉无缝衔接：`public/editor.css` 和 `public/code-block.css` 镜像 Native 液态玻璃设计系统的亮暗变量。底色固定使用 `--kb-reading-surface-solid` 以与 Flutter 外框贴合，代码块随明暗主题切换表面与语法高亮色板。
- 按需加载与沙箱回收：语法高亮、Mermaid、Draw.io 与 HTML 预览都只在文档实际用到时加载。正文中的 HTML 作品块滑到视口附近时自动渲染，滚离后释放沙箱；会话失效时会立即关闭预览，重新登录后自动恢复。
- 测试边界：Playwright 测试用单 worker 校验查找替换、表格、代码块、选区和 Agent 插入；原生 WebView 桥接和物理中文输入法仍需通过 Flutter 集成测试和真机核验。

## 相关文档

- [Flutter 客户端](../flutter_client/README.md)
- [@dontskb/editor](../../packages/editor/README.md)
- [Native 设计系统](../../docs/design/design-system.md)
- [正文内容契约](../../docs/content-contracts.md)
