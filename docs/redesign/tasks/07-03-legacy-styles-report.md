# 07-03 旧样式清理记录

范围：`redesign` 工作树，执行子项目 7 Task 3。清理前基线为 `bb35eb0d`。后端仓库未修改，8080 与 Docker 未重启；开发服务器使用 `VITE_AGENT_PREVIEW=true`、5174，结束前停止本轮启动的进程。

## 文件处理与行数

| 原文件（相对 `apps/web/src`） | 原行数 | 处理 |
| --- | ---: | --- |
| `styles/workspace.css` | 951 | 删除旧外壳、旧状态、旧导航规则；重置、滚动条、选区与焦点进入 `styles/base.css`；正文宽度、字体、版本预览、定位闪烁进入 `editor-content.css`；仍在用的页面菜单、路径、提示、草稿错误、块控件迁为组件 Tailwind |
| `features/workspace/workspace-redesign.css` | 389 | 删除失效的首页卡片规则；保留的 canvas 约束及独立 PageTree 品牌排版迁为 Tailwind |
| `features/workspace/navigation-fidelity.css` | 119 | 删除过渡覆盖；页面树行、菜单、计数、tooltip 与固定操作区由组件 Tailwind 管理 |
| `features/workspace/mobile-workspace.css` | 39 | 安全区、顶部遮盖和折叠屏 pane 合并至 `base.css`；无调用方的状态类与旧 `dialog.ui-dialog` 规则删除 |
| `features/editor/editor.css` | 794 | 正文、列表、表格、代码、选区、占位符、details、查找标记进入 `editor-content.css`；块控件、上传占位、反馈卡和图片外框迁为 Tailwind；调色板迁到共享主题 token |
| `features/editor/blocks-fidelity.css` | 342 | NodeView 内部工具栏、容器断点与固定高度约束进入 `editor-content.css`，删除原过渡文件 |
| `features/editor/columns-node-view.css` | 42 | ProseMirror 列内部结构及窄屏堆叠进入 `editor-content.css` |
| `features/editor/page-preview.css` | 46 | 已由 PagePreview 内的 Tailwind / kit 覆盖，零代码引用后删除 |
| `features/assets/image-controls.css` | 382 | 媒体选区、尺寸手柄、固定高度、容器布局进入 `editor-content.css`；HTML 对话框尺寸进入组件 Tailwind；删除已由上传组件接管的覆盖 |
| `features/captures/capture-workbench.css` | 118 | 收集箱布局、批量条动效/暗色/强制颜色迁为组件 Tailwind；Sheet 关闭入口隐藏迁到 AppShell 条件类；原生确认指针规则进入 `base.css` |
| `features/tool-plugin/tool-plugin.css` | 95 | 紧凑工具视图、搜索与文章区全部迁为 ToolPage 内 Tailwind |
| `features/diagrams/diagram.css` | 38 | NodeView 内部结构进入 `editor-content.css`；原生顶层确认指针规则进入 `base.css`；独立 diagrams fixture 显式加载全局入口 |
| `styles/html.css` | 64 | 删除不再渲染的旧双栏布局；现有 HTML 组件使用 kit / Tailwind |
| `styles/desktop.css` | 32 | 桌面状态和资源更新通知的样式迁入创建 DOM 的 `platform/desktop.ts`、`preload-recovery.ts` |
| `features/media/image-viewer.css` | 5 | 查看器已使用 kit Dialog；旧原生 backdrop 没有引用，删除 |
| `styles/tokens.css`、`styles/tailwind.css` | 各 1 | 保留共享设计系统入口 |

清理前：17 个 CSS 文件，**3458 行**。清理后：4 个 CSS 文件，**1406 行**（`editor-content.css` 1346、`base.css` 58、两个入口各 1）。减少 **2052 行，约 59.3%**，达到低于 1500 行的目标。没有通过压缩成单行或把剩余旧 CSS 移出 Web 统计范围达成目标。

每条旧规则已按类名、id、属性选择器对 Web 源码做 grep 审计。ProseMirror、highlight.js 与扩展生成的结构结合实际 NodeView / fixture 核对。删除前查过整个 `apps` / `packages` 的引用，覆盖 desktop、mobile、browser-extension；所有运行时代码与 fixture 导入均已迁移。历史计划和任务说明中的原文件名保留为记录，不作为运行时引用。

## 验证与修复

- 新增样式归属、CSS 行数、颜色 token 约束：先运行 **3 失败**，清理后 **3 通过**。
- 宽版图片、上传失败边框、详情 Sheet 默认关闭入口：新增或加强原断言，先运行 **3 失败**，修复后包含相关原测试的定向检查 **7 通过 / 0 失败**。
- CSS 首次加载时缺少完整 layer 声明曾导致浅色代码按钮选中态对比度不足；用原始断言复现 2 失败，补回完整声明后代码阅读检查 **6 通过 / 0 失败**。
- 首轮全量运行中曾出现 8 失败；其中有实现过程的热更新、layer 次序、遗漏图片横向 margin、独立图表 fixture 缺全局样式，以及上方 Mermaid 异步加载使两次几何测量跨帧的问题。最终结果见下方，不把首轮视为通过。
- 媒体非重叠视觉测试补充 Mermaid 图片解码就绪等待，原矩形非重叠表达式和阈值完全不变；设计系统视觉测试等待同一个精确颜色值，避免读取主题切换过渡的中间色（曾读到 `rgb(119, 190, 154)` 而非目标 `rgb(124, 196, 160)`）。没有删除测试、增加重试、使用 fixme 或放宽行为断言。
- 清理前提交在同一工作树临时还原文件进行对照，结束后完整恢复本任务修改；对应 fixture 对照检查 **28 通过 / 0 失败**。未切换分支或创建/访问其他工作树。

最终命令与结果：

| 命令 | 结果 |
| --- | --- |
| `corepack pnpm install` | 成功，pnpm 11.25.0，Node 22.23.1，lockfile 无改动 |
| `corepack pnpm --filter @dontskb/web exec vitest run` | 193 文件、1343 通过 / 0 失败 |
| `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/style-boundaries.test.ts` | 3 通过 / 0 失败 |
| `corepack pnpm --filter @dontskb/web check` | 通过，0 类型错误 |
| `corepack pnpm --filter @dontskb/ui check` | 通过，0 类型错误 |
| `corepack pnpm --filter @dontskb/web build:bundle` | 通过；仍有已有的大 chunk 提示 |
| 普通 fixture 串行组（下方命令） | 235 通过 / 0 失败 / 1 跳过（WebKit 专属） |
| redesign A（下方命令） | 38 通过 / 0 失败 |
| redesign B（下方命令，A 完成后至少间隔 60 秒） | 15 通过 / 0 失败 |
| `corepack pnpm check:docs` | 279 Markdown，0 失效本地链接 |
| `git diff --check` | 通过 |

普通 fixture 在 `apps/web` 目录运行；shell 展开只匹配该目录下的顶层 spec，redesign 子目录由后两组完整覆盖：

```sh
E2E_BASE_URL=http://localhost:5174 E2E_LAYOUT_FIXTURE=true corepack pnpm exec playwright test tests/e2e/*.spec.ts --output=test-results/07-03-fixtures-serial
```

以下两组在仓库根目录运行，中间至少间隔 60 秒，尊重既有后端账号限流：

```sh
E2E_BASE_URL=http://localhost:5174 E2E_LAYOUT_FIXTURE=true corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/redesign/{agent,editor,inbox-batch,inbox,remaining-pages,design-system,merge-integration}.spec.ts --output=test-results/07-03-redesign-a
E2E_BASE_URL=http://localhost:5174 E2E_LAYOUT_FIXTURE=true corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/redesign/{settings,shell}.spec.ts --output=test-results/07-03-redesign-b
```

三组合计 **288 通过 / 0 失败 / 1 跳过**，覆盖全部 289 个收集到的用例，其中 redesign 全部 53 项通过。没有设置 retries。普通 fixture 中的 WebKit 专属候选输入用例在 Chromium 下跳过，未将其计为通过。

## 截图与视觉对比

全部截图位于 `apps/web/test-results/redesign/`（忽略提交），本轮命令日志与选择器审计保存在该目录的 `07-03-logs/`：

- `final-{editor,inbox,agent,settings,home}-{light,dark}.png`：1280 × 800，共 10 张。
- `before/`、`after/`：同名的前后原图。
- `comparison-light.png`、`comparison-dark.png`：逐页左右对照。
- `after/mockup-*.png`、`mockup-overview.png`：本轮阅读的全部七份视觉稿。

| 页面 | 浅色前后差异 | 暗色前后差异 | 与视觉稿的现存差异 |
| --- | --- | --- | --- |
| 编辑页 | 没有可见布局、排版或颜色差异 | 没有可见差异 | 截图采用本轮真实测试文档，未固定打开 Agent / 详情；正文与媒体的交互状态另由 fixture / redesign E2E 覆盖 |
| 收集箱 | 像素一致 | 无可见差异 | 当前账号列表为空；顶栏与列表重复“未整理”是 Task 4 项，本任务保留 |
| Agent | 像素一致 | 无可见差异 | 当前后端没有可用模型，展示真实未就绪提示与空会话；没有伪造稿中的模型、会话和提案。消息及提案视觉由已有 Agent fixture 覆盖 |
| 设置 | 没有可见差异 | 像素一致 | 可用分类与控件以真实能力为准，未增加稿中的示意开关 |
| 首页 | 仅最近访问时间从“15 分钟前”变为“18 分钟前” | 同浅色 | 使用当前账号真实最近访问，条目和数量与示意稿不同 |

除首页时间文字外，10 张截图在单通道差值大于 8 的统计下均无显著变化；首页变化约占 0.006% 像素。少量小于该值的边缘渲染差异没有布局或颜色回退。未将浏览器截图当作物理中文输入法或原生设备验收。

## 计划执行中的决定

1. 共享主题文件增加专用 `--kb-*` 颜色和字体 token：原编辑器内有硬编码语法与历史标记色，必须把这些定义移到设计系统源头；不改现有 token 值。若映射错误会影响编辑器颜色，已用浅暗色与语法检查覆盖。
2. 原生桥安全区 / pane 和空编辑器提示保留运行时变量名。这些是几何或状态输入，不是旧主题别名；重命名会要求改变桥与输入行为。旧主题变量已经从合并后的 Web CSS 移除。
3. 历史文件名文字不删改，仅要求所有活代码和 fixture 对原 CSS 零引用；否则会为了删除实现文件重写历史实施计划。
4. 前后基线首次被 Playwright 默认输出清理，已从清理前提交重建；其后测试使用独立 `--output`，截图另行保全。
5. 审查中的 Sheet 关闭入口与上传失败边框虽被标为 Minor，本轮将它们按“必须保留的既有视觉/状态行为”处理并修复；各有失败后通过的浏览器断言，不作为顺带美化。没有延期审查项。
6. 原生图表 fixture 补显式全局入口，防止顶层确认因缺少指针规则而无法点击；保留固定高度媒体规则并用现有媒体回归验证。
7. 因测试账号每分钟 10 次登录限制，将全量用例分为普通 fixture 236 项、redesign A 38 项、冷却后 redesign B 15 项；不修改后端规则或删除用例。
8. 未进行物理 Android / 折叠屏 / 中文输入法验收；不扩大到 Task 4 的产品和布局取舍，或 Task 5 的各客户端构建与交付。既有固定高度媒体规则保留，浏览器回归覆盖相关效果。

## 清单外的必要文件

Task 3 只列出 CSS 主要文件；组件改用 Tailwind、入口改名和验证需要同时修改下列调用方。所有变更均服务于该清理，没有业务 API、保存、鉴权、输入处理或数据结构变更。

```text
packages/ui/src/kit/theme.css
apps/web/src/features/assets/asset-node-view.tsx
apps/web/src/features/assets/image-controls.tsx
apps/web/src/features/captures/capture-batch-bar.tsx
apps/web/src/features/captures/capture-inbox.tsx
apps/web/src/features/captures/capture-workbench.tsx
apps/web/src/features/diagrams/diagram-node-view.tsx
apps/web/src/features/documents/document-page.tsx
apps/web/src/features/editor/asset-upload-extension.ts
apps/web/src/features/editor/block-controls.tsx
apps/web/src/features/editor/block-drag.ts
apps/web/src/features/editor/code-block-node-view.tsx
apps/web/src/features/editor/columns-node-view.tsx
apps/web/src/features/editor/document-editor.tsx
apps/web/src/features/editor/mermaid-preview.tsx
apps/web/src/features/html/html-dialog.tsx
apps/web/src/features/html/html-node-view.tsx
apps/web/src/features/shell/app-shell.tsx
apps/web/src/features/tool-plugin/tool-page.tsx
apps/web/src/features/workspace/document-breadcrumbs.tsx
apps/web/src/features/workspace/page-name-button.tsx
apps/web/src/features/workspace/page-tree.tsx
apps/web/src/features/workspace/sortable-page-tree.tsx
apps/web/src/features/workspace/use-page-tree-resize.tsx
apps/web/src/features/workspace/workspace-shell.tsx
apps/web/src/main.tsx
apps/web/src/platform/desktop.ts
apps/web/src/platform/preload-recovery.ts
apps/web/src/render-app.tsx
apps/web/tests/e2e/fixtures/capture-batch.tsx
apps/web/tests/e2e/fixtures/collection-panel.tsx
apps/web/tests/e2e/fixtures/departure.tsx
apps/web/tests/e2e/fixtures/diagrams.tsx
apps/web/tests/e2e/fixtures/divider.tsx
apps/web/tests/e2e/fixtures/document-review.tsx
apps/web/tests/e2e/fixtures/editor-controls.tsx
apps/web/tests/e2e/fixtures/external-revision.tsx
apps/web/tests/e2e/fixtures/favorite-feedback.tsx
apps/web/tests/e2e/fixtures/html-media.tsx
apps/web/tests/e2e/fixtures/html.tsx
apps/web/tests/e2e/fixtures/navigation-display.tsx
apps/web/tests/e2e/fixtures/nodes-fidelity.tsx
apps/web/tests/e2e/fixtures/page-creation.tsx
apps/web/tests/e2e/fixtures/pure-login.tsx
apps/web/tests/e2e/fixtures/rich-media.tsx
apps/web/tests/e2e/fixtures/signed-images.tsx
apps/web/tests/e2e/fixtures/toast-notice.tsx
apps/web/tests/e2e/fixtures/ui-overlays.tsx
apps/web/tests/e2e/fixtures/workspace-motion.tsx
apps/web/tests/e2e/redesign/design-system.spec.ts
apps/web/tests/e2e/redesign/inbox.spec.ts
apps/web/tests/e2e/redesign/merge-integration.spec.ts
apps/web/tests/e2e/rich-media-fixture.spec.ts
apps/web/tests/fixtures/blog-publish.tsx
apps/web/tests/unit/style-boundaries.test.ts
docs/design/design-system.md
docs/redesign/tasks/07-03-legacy-styles-report.md
docs/superpowers/specs/2026-10-06-pure-workspace-style-design.md
```

## 未解决的问题

Task 4 已知偶发：`workspace-drawer-focus.spec.ts:126` 在本轮并行运行两组浏览器时出现一次 Escape 后 `data-dragging` 仍为 true。该行为测试未修改、删除或放宽；相同用例与完整 fixture 串行复跑为 235 通过 / 0 失败 / 1 跳过；偶发原因修复仍归 Task 4，本任务不把一次串行通过当作已修复该偶发。

凭据处理事件：读取一次失败登录的 error-context 时，密码输入值意外进入本轮工具输出。相关本地文本报告已脱敏，代码、本文与提交不包含该口令；后端口令没有修改。后续诊断只读取状态和错误类别。
