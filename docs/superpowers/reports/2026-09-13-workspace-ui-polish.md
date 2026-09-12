# 工作区 UI 统一与交互优化验收报告（2026-09-13）

## 范围与结论

本轮按现有 React Web 产品的灰绿主题完成工作区 UI 优化，没有引入新的品牌风格、后台协议或数据迁移。实现覆盖最初的七项范围，以及后续追加的浏览/编辑动效、助手交互、媒体查看器手势、页面树上下文菜单、同类状态切换动效、助手发送链路即时反馈和浏览器标签页图标。

## 完整验收清单

1. **正文空间与阅读宽度：完成。** 页面详情在没有旧偏好时默认收起；旧的展开/收起偏好继续生效。标准/宽版选择持久化，并在切换时用首个可见正文块恢复阅读锚点。2400px fixture 中标准画布不超过 900px，宽版画布超过 1900px；正文段落保持不超过 840px，代码块和图片超过 1500px。宽版取消画布的第二层上限，正文顶层段落保持舒适行长，表格、代码、图片和图表可以使用正文栏剩余宽度。页面树和详情栏开关会按实际剩余列宽重排，编辑器 DOM 不重挂载。
2. **顶栏与编辑工具：完成。** 浏览/编辑入口和保存状态位于顶栏；主题、正文宽度和退出等账号操作进入账号菜单，页面树收起后仍可到达。编辑工具栏保留高频入口，低频格式与说明收进“更多”。浏览态不渲染纯编辑工具栏和假下拉箭头，只保留真实可用的选区“交给助手”；编辑态恢复全部能力。375px 下菜单保持可操作，菜单打开时选择浮条不会遮挡菜单。Esc 可在鼠标保留编辑选区的情况下关闭菜单。
3. **搜索层级：完成。** 搜索输入成为视觉中心，筛选默认折叠；启用的条件显示数量与可移除条件。空查询明确显示“最近访问”，并说明筛选只在输入关键词后生效。搜索结果和最近访问从页面树构造父级路径，以区分同名页面。搜索输入、关闭与筛选按钮具备清晰焦点和触屏尺寸。
4. **长标题辨识：完成。** 页面树继续保持紧凑单行和有限侧栏宽度；页面名的悬停/键盘提示同时显示完整标题和父级路径。当前项用轻底色、细边标记和字重区分，避免大面积绿色覆盖。
5. **主题与文字：完成。** 语法注释色调整为满足普通文字 4.5:1 目标的浅/深主题值，按当前代码表面计算分别约为 4.68:1 和 6.43:1；辅助信息使用现有 13px 层级，12px 留给状态等次要信息。共享遮罩、阴影、边框、选中面和危险色使用语义 token，深浅主题沿用灰绿体系。
6. **触屏与键盘：完成。** 浏览/编辑、搜索关闭/筛选、账号操作、图片查看器和页面树触屏入口补到 44px。模式切换保留正文 DOM、滚动锚点和文本选区。浮层支持 Escape、遮罩关闭及焦点返回；页面树保留方向键、Enter，并新增 Shift+F10/Context Menu 键。
7. **弹窗与下拉统一：完成。** `BrandSelect` 增加 disabled、ghost 变体、错误/说明关联、长选项换行及粗指针触发器尺寸。设置页剩余四个原生 select 与助手模型选择已迁移；选项数量有限，没有加入不必要的模型搜索。Portal 仍优先挂载到 `trigger.closest('dialog')`，原生 dialog 顶层中的列表可交互。确认框支持场景化取消文案、真实遮罩点击关闭，并保留原生 dialog 的焦点能力；危险操作继续使用独立危险按钮语义。
8. **代码自动换行文案：完成。** 可见文案改为“自动换行”，提示说明“超长行按代码块宽度折行，不改变代码内容”；`aria-pressed` 和纯本地展示状态保持不变。
9. **浏览/编辑模式动效：完成。** 共享状态切换样式提供约 140–200ms 的背景、文字和按压反馈。编辑工具、块控制和工具栏以轻量 opacity/translate 呈现；不对正文整体淡出、不延迟可编辑状态、不重建编辑器。`prefers-reduced-motion` 下近乎即时。
10. **助手完整交互：完成。** 面板和遮罩有短促进入/退出反馈，移动端保持 modal、Escape、遮罩和焦点返回。历史/当前会话加载使用稳定占位；空态、发送、等待回复、停止、失败、重试、工具执行和提案结果使用明确阶段。流式内容只对新消息做一次轻量提示，不逐 token 动画。接近底部时跟随；用户上滚后停止强拉，并提供“有新内容”返回最新位置。附件、上下文和不可变提案确认边界未改变。
11. **媒体缩放手势归属：完成。** 图片、Mermaid 和 Draw.io 共用查看器。仅查看器画布注册 non-passive 的 `wheel` / Safari gesture 监听；可取消的 Ctrl+wheel 或捏合以指针位置为锚点缩放当前媒体，限幅 10%–400%。普通 wheel 不被阻止，继续滚动/平移；按钮、键盘和适应窗口仍可用。编辑态单纯选中媒体不会改变正文保存尺寸。
12. **页面树上下文菜单：完成。** 仅页面节点阻止浏览器 contextmenu，右键目标不会导航或改变当前编辑会话。菜单支持当前前端已有且无需新 API 的打开页面、新建子页面和复制链接；操作始终绑定右键目标。Esc 返回原节点，菜单避让视口；触屏“页面操作”按钮复用同一菜单。没有臆造重命名、收藏或回收站接口。
13. **同类状态切换动效：完成。** `state-switch` / `state-switch-option` 复用于浏览/编辑、标准/宽版、页面/本文目录、详情标签、助手预览标签、Mermaid 图表/源码和查看器适应/原始大小。动效只覆盖颜色、阴影、轻量位移/透明度与按压反馈，没有 `transition: all`、宽高补间或内容重挂载。
14. **大屏空间反馈：完成。** 宽版不再受 1180px 画布上限约束；实际以工作区扣除页面树、详情或助手列后的可用正文栏为准，并使用 16–32px 响应式 gutter。纯文本保留独立行长，技术内容可横向展开。2400px 浏览器实测覆盖详情开关、页面树开关、持久化和回到标准宽度。
15. **助手发送链路即时反馈：完成。** 定位到点击后虽然同步设置了 sending，但浏览器在首个 await 前还会处理大上下文序列化并进入首次创建会话 → 拒绝待处理提案 → 发送消息 → 刷新状态的串行链路，因此网络等待前的状态没有机会绘制。现在发送快照建立后先让出一个渲染帧，再准备请求；本地待发送卡片区分“准备发送 / 正在发送 / 等待回复”。按钮立即防重复，输入框仍可编辑下一条；服务器接受前不伪装成已保存消息。草稿、附件上下文、既有幂等指纹和失败恢复边界保持不变，响应不会清掉后来输入的新草稿或挂到错误会话。
16. **浏览器标签页图标：完成。** 新增 64×64 SVG favicon：沉静绿圆角底、无字体依赖的浅色 D 几何路径，并在 `index.html` 声明 `image/svg+xml`。开发服务器返回正确 MIME，生产构建复制到 `dist/favicon.svg`。

## 验证证据

- `corepack pnpm --filter @dontskb/web exec vitest run ...`：10 个受影响测试文件，129 个测试全部通过。覆盖助手面板/发送链路、编辑器模式切换选区、格式工具栏、代码换行、搜索、页面树、工作区和设置下拉。
- `E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://127.0.0.1:5199 ... playwright test agent-review brand-select format-toolbar sidebar workspace-polish --project=chromium`：40/40 通过。覆盖 1600/1440/833/390/375px 及 2400px 大屏，浮层键盘与 dialog 顶层、浏览态工具可用性、模式 DOM/选区/锚点稳定、助手慢 POST 即时反馈、页面树右键目标、宽版实际尺寸、图片手势和 Mermaid 共用查看器。
- `E2E_BROWSER=webkit ... playwright test brand-select workspace-polish`：11/11 通过。覆盖 WebKit 下 dialog Portal、窄屏模式、2400px 宽版、账号菜单、图片查看器和 Mermaid。
- `corepack pnpm --filter @dontskb/web check`：通过。
- `corepack pnpm --filter @dontskb/web build`：通过，8189 modules transformed；构建仍显示现有的大 chunk 提示，不影响产物生成。
- `corepack pnpm lint`：通过，767 files checked。
- `corepack pnpm format:check`：最终通过。
- `git diff --check`：最终通过。
- `curl -I http://127.0.0.1:5199/favicon.svg`：200，`Content-Type: image/svg+xml`，362 bytes；`dist/favicon.svg` 存在且与 public 资源同为 362 bytes。
- 人工查看 Chromium fixture 截图：2400×1200 浅色宽版中技术块使用正文栏宽度；390×844 深色搜索在入场完成后输入框、筛选、加载状态、边框与遮罩层级清晰。未访问真实账号或正式内容，未重启本地服务。

## 尚未取得的环境证据

- 没有实体 Mac 触控板输入设备证据；自动化仅能合成可取消的 Ctrl+wheel，已验证缩放事件被查看器画布接管、普通 wheel 未被阻止。WebKit 行为测试通过，但不能等同于真实 Safari 捏合手势验收。
- `navigation-history.spec.ts` 需要 `E2E_EMAIL` / `E2E_PASSWORD` 和专用隔离数据库，本轮没有读取或打印凭据，因此没有重跑；其中因筛选默认折叠而更新的交互步骤由搜索单元测试和 fixture 浏览器用例覆盖。
- 没有调用真实付费模型；助手发送慢请求使用 900ms 可控 fixture 验证。它证明首帧反馈、防重复和草稿隔离，不代表真实供应商的首 token 延迟。
- 没有执行真实用户数据、数据库、认证、部署、提交或推送操作。

## 本轮文件清单

产品代码与样式：

- `apps/web/index.html`
- `apps/web/public/favicon.svg`
- `apps/web/src/features/agent/agent-history.tsx`
- `apps/web/src/features/agent/agent-panel.css`
- `apps/web/src/features/agent/agent-panel.tsx`
- `apps/web/src/features/agent/agent-preview.tsx`
- `apps/web/src/features/agent/agent-provider.tsx`
- `apps/web/src/features/agent/agent-turn-result.tsx`
- `apps/web/src/features/agent/use-agent-conversation.ts`
- `apps/web/src/features/assets/image-controls.tsx`
- `apps/web/src/features/diagrams/diagram-node-view.tsx`
- `apps/web/src/features/editor/code-block-node-view.tsx`
- `apps/web/src/features/editor/document-editor.tsx`
- `apps/web/src/features/editor/editor.css`
- `apps/web/src/features/editor/format-toolbar.tsx`
- `apps/web/src/features/editor/toolbar-menu.tsx`
- `apps/web/src/features/media/image-viewer.tsx`
- `apps/web/src/features/search/search-dialog.tsx`
- `apps/web/src/features/search/search-filters.css`
- `apps/web/src/features/settings/device-sessions.tsx`
- `apps/web/src/features/settings/settings-page.tsx`
- `apps/web/src/features/workspace/context-panel.tsx`
- `apps/web/src/features/workspace/page-name-button.tsx`
- `apps/web/src/features/workspace/sortable-page-tree.tsx`
- `apps/web/src/features/workspace/theme-toggle.tsx`
- `apps/web/src/features/workspace/workspace-shell.tsx`
- `apps/web/src/styles/tokens.css`
- `apps/web/src/styles/workspace.css`
- `apps/web/src/ui/brand-select.css`
- `apps/web/src/ui/brand-select.tsx`
- `apps/web/src/ui/confirm-action.css`
- `apps/web/src/ui/confirm-action.ts`

测试与 fixture：

- `apps/web/tests/e2e/agent-review.spec.ts`
- `apps/web/tests/e2e/fixtures/agent-citation.tsx`
- `apps/web/tests/e2e/fixtures/editor-controls.tsx`
- `apps/web/tests/e2e/fixtures/page-creation.tsx`
- `apps/web/tests/e2e/fixtures/ui-overlays.tsx`
- `apps/web/tests/e2e/format-toolbar-layout.spec.ts`
- `apps/web/tests/e2e/navigation-history.spec.ts`
- `apps/web/tests/e2e/sidebar-layout.spec.ts`
- `apps/web/tests/e2e/workspace-polish-layout.spec.ts`
- `apps/web/tests/unit/features/agent/agent-panel.test.tsx`
- `apps/web/tests/unit/features/agent/use-agent-conversation.test.tsx`
- `apps/web/tests/unit/features/editor/code-block-node-view.test.tsx`
- `apps/web/tests/unit/features/editor/document-editor.test.tsx`
- `apps/web/tests/unit/features/editor/format-toolbar.test.tsx`
- `apps/web/tests/unit/features/search/search-dialog.test.tsx`
- `apps/web/tests/unit/features/workspace/sortable-page-tree.test.tsx`
- `apps/web/tests/unit/features/workspace/workspace-shell.test.tsx`

文档：

- `docs/user-guide.md`
- `docs/superpowers/reports/2026-09-13-workspace-ui-polish.md`

工作树中的四份未跟踪设计/计划文档（`2026-09-10-engineering-harness-hardening.md`、`2026-09-11-cli-handoff.md`、`2026-09-13-capture-cards.md`、`2026-09-13-capture-cards-product-proposal.md`）不属于本轮文件，未修改、未删除，也不应进入本轮提交。
