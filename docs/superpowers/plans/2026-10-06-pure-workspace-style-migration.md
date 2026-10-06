# Pure 风格全站样式迁移 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 将已确认的 Pure 风格落实到全站公共主题、工作区和各业务界面，并以真实应用验证视觉与既有交互。

**Architecture:** 继续以 `@dontskb/ui` 维护唯一 Token 和 BeUI 公共控件，Tailwind 管理通用外观，feature CSS 管理布局、正文与引擎几何。按共享主题 → 工作区 → 各业务组合顺序迁移，删除被替代的外观规则；业务状态、API、数据库和编辑引擎继续使用现有实现。

**Tech Stack:** React 19、BeUI 来源适配、Tailwind CSS 4、Motion、Floating UI、Tiptap、Headless Tree/dnd-kit、Vitest、Playwright；使用仓库固定 `corepack pnpm` 和 Node >=22.22。

**Spec:** [全站样式重写设计](../specs/2026-10-06-pure-workspace-style-design.md)，用户已确认三页预览与设计稿。

## Global Constraints

- 颜色、控件与浮层沿用公共 UI；不引入 Astro、UnoCSS、新字体服务或第二套组件库。不启用 Preflight。
- 标准控件最小 40px，工具栏紧凑控件 32px，触摸命中至少 44px；界面文字 13–14px，辅助文字 12px，元数据至少 11px。
- 正文默认 16px / 1.9，紧凑视图 15px / 1.85；标准正文约 680–760px，保留用户已选的宽版全宽与字体偏好。
- 采用设计稿浅冷灰、轻边框、蓝灰强调色；正常文字对比度至少 4.5:1，必要控件边界与焦点至少 3:1。状态色与语法色也需验证。
- 320/375/768/1024/1440/1920px 无页面横向溢出；200% 文字可换行，表格/代码允许局部滚动；尊重 reduced-motion。
- 保留草稿、保存、焦点、选区、阅读位置、确认、回执、同操作 ID 重试；不改公开 HTTP 契约、数据库、收集状态或 Agent 任务架构。
- 保留开工时已有的 `docs/README.md` 博客导航修改与 `2026-10-06-personal-blog-design.md`。只暂存本任务文件/差异；不重启或清理已有服务、工作树与数据。

## Review Focus

1. 已有导航宽度 220–480px、宽版/衬线偏好和长标题：内容区仍可用，偏好不被重置，正文实例不重挂载。
2. 真编辑器选区、中文组合输入和弹层关闭：菜单/Select Escape 只关闭最内层，选区书签、未提交输入和返回焦点保持可靠。
3. 320px 与 200% 文字、长路径和错误说明：主操作可达，布局不溢出，错误与真实进度不会被截断。
4. 收集详情含草稿、多选或未知结果：导航和响应式切换不会绕过守护、丢失选择或重新生成 operationId。
5. AI 长对话与提案审阅、持续发送、模型/材料弹层：输入区可达，滚动和补充内容保留，确认只对应当前权威提案。

## 文件与责任

| 文件/目录 | 本计划责任 |
| --- | --- |
| `packages/ui/src/tokens.css`、`tailwind.css`、控件与 BeUI surface | 唯一主题、尺寸、必要边界、浮层、状态外观 |
| `apps/web/src/styles/workspace.css`、workspace feature | Shell、导航、顶栏、阅读列、目录/详情几何 |
| `apps/web/src/features/editor/*.css`、媒体/图表 CSS | 正文节点与依赖选区的工具表面 |
| `apps/web/src/features/captures/` | 筛选、卡片、详情、批量与建议的视觉组合 |
| `apps/web/src/features/agent/` | 消息、材料、任务、提案与输入区的视觉组合 |
| settings/auth/search/documents/exports/imports/trash 与 UI 反馈 | 全站表单、其他场景及业务弹窗 |
| desktop CSS、extension popup | 同一视觉体系的平台适配 |
| `apps/web/tests/e2e/support/pure-style.ts`（新增） | 真实浏览器布局、对比度、文字放大辅助，不进入生产包 |
| `apps/web/tests/e2e/pure-workspace-layout.spec.ts`（新增） | 公共控件、真实写作 Shell、AI 与其他表面的视觉验收 |
| 现有业务单元与浏览器测试 | 行为保持的回归证据，不替换为静态 mock 控件 |

## Task 1: 公共主题与真实控件

**Files:** 修改 `packages/ui/src/tokens.css`、`tailwind.css`、`button.tsx`、`input.tsx`、`checkbox.tsx`、`switch.tsx`、`tabs.tsx`、`toolbar-button.tsx`、`status.tsx`、`inline-notice.tsx`、`dialog.css`、`beui/select-surface.tsx`；必要时修改 `dialog.tsx`、`menu.tsx`、`popover.tsx`、`tooltip.tsx` 的公共表面类。新建 `apps/web/tests/e2e/support/pure-style.ts` 与 `pure-workspace-layout.spec.ts`。

**Interfaces:** 消费现有原生事件、ref、string Select value 与公共组件 props，不改变签名。提供全站语义 Token、新增 `--border-control` 与 `border-control` 语义类；现有 `--surface-*`、`--text-*`、`--accent*`、`--focus-ring` 名称继续可用。测试辅助提供 `contrastRatio(foreground: string, background: string): number`、`expectNoHorizontalOverflow(page: Page): Promise<void>`、`setTextScale(page: Page, factor: 1 | 2): Promise<void>`。

- [x] 在真实 `component-system.html` 夹具增加「浅色/暗色控件与选中辅助文字有足够对比度」浏览器用例：从计算样式和实际表面取得颜色，文字 >=4.5、必要边界/焦点 >=3；标准控件 >=40px，触摸 >=44px；200% 下选项与错误可读。断言用户结果，不逐个断言 Token 字面量。
- [x] 对当前版本运行新用例，保存实际失败项和截图；若某条件原本通过，作为回归保留，不故意制造失败。
- [x] 按设计稿替换公共候选配色、阴影与 6/8/12/16px 圆角。将表单必要边界从装饰性 subtle border 改为 control；校准状态色和语法色。核对 Tailwind 生成来源、CSS layer 与圆角别名，消除无效/自引用映射，公共外观不依赖全局补丁。
- [x] 运行 `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/ui --reporter=verbose`、`corepack pnpm --filter @dontskb/ui check` 及新浏览器用例；复跑 `component-system-fixture.spec.ts` 的键盘、嵌套焦点和触摸契约，预期全部通过。
- [x] 仅暂存本任务差异，提交 `refactor(ui): 统一 Pure 主题与公共控件外观`。

## Task 2: 工作区 Shell、导航与正文

**Files:** 修改 `apps/web/src/features/workspace/workspace-shell.tsx`、`page-tree.tsx`、`sortable-page-tree.tsx`、`context-panel.tsx`、`document-outline-panel.tsx`、`use-page-tree-resize.tsx`，`apps/web/src/styles/workspace.css`，`features/editor/editor.css`、`columns-node-view.css`、`page-preview.css`，`features/assets/image-controls.css`、`features/media/image-viewer.css`、`features/diagrams/diagram.css`、`styles/html.css`。测试扩展 `pure-workspace-layout.spec.ts`，复用 `fixtures/editor-controls.tsx` 的真实 Shell/Editor。

**Interfaces:** 使用 Task 1 语义 Token。保留 `WorkspaceShellProps`、`ContextTab`、`usePageTreeResize(enabled: boolean)` 返回值、Headless Tree 与编辑控制器。导航默认 236px，保留原 `dontskb:page-tree-width` 220–480px 偏好；顶部控制区目标约 56px，拥挤/放大文字允许增高。目录宽约 220px；引用/属性/历史等详细内容按需 320px，使用 Shell 几何变量协调，不用视口级强制覆盖。

- [x] 新增「236px 默认导航与已保存 480px 导航都保持正文可用」「200% 长中文标题与顶栏可换行」「标准/宽版/字体切换不重建正文并保持锚点」真实浏览器用例；使用至少 500 块文档记录正文节点身份、草稿值及可见 blockId 位置，切换后仍相同/在一行误差内。
- [x] 运行定向用例，记录当前顶栏/目录/阅读布局不符合设计的实际证据。
- [x] 调整 Shell 与页面树的间距、轻导航、账户区域、图标收起入口和顶栏；移除重复标题及 `document-title-input` 重复外观声明。阅读画布直接使用 base，保持块控件 gutter；目录透明表面，其余详情使用轻分隔，实际宽度随内容区适配。
- [x] 同步标题、段落、引用、代码、表格、附件、图表、媒体及 HTML Dialog 的语义颜色和排版，清除硬编码阴影。宽版仍使用完整正文列；保存与本地草稿逻辑不迁入 UI。
- [x] 运行 workspace/editor 受影响单元测试及 `editor-controls-layout.spec.ts`、`sidebar-layout.spec.ts`、`workspace-mode-controls.spec.ts`、`header-syntax-layout.spec.ts`、`code-reading-layout.spec.ts`、`editor-selection-layout.spec.ts`、`ui-ux-review-layout.spec.ts`；对布局变动的相关用例定向重跑，预期无焦点/选区/阅读回归。
- [x] 仅暂存本任务差异，提交 `refactor(web): 重设工作区布局与正文阅读层次`。

## Task 3: 整理工作台完整迁移

**Files:** 修改 `apps/web/src/features/captures/capture-filters.tsx`、`capture-card.tsx`、`capture-inbox.tsx`、`capture-workbench.tsx`、`capture-detail.tsx`、`capture-detail.css`、`capture-composer.tsx`、`capture-composer.css`、`capture-document-dialog.tsx`、`capture-document-dialog.css`；收集 Shell 标题规则在 `workspace-shell.tsx` 协同调整。扩展 `apps/web/tests/e2e/capture-workbench.spec.ts` 与 `capture-inbox.spec.ts`。

**Interfaces:** 消费 Task 1/2 控件与 Shell，保留 CaptureFilters、workbench 回调、批量/AI API 与 command/preview/receipt 状态。右栏宽 320–380px；根据 workbench 容器宽度切换单区域，保留现有 720px 容器界限作为起点，在 480px 导航和 200% 文字组合下验证后调整。列表查看与勾选分别呈现 active border 与 selected surface。

- [x] 新增「1920px 空态不超过 380px 右栏且不形成灰色大框」「480px 导航下可进入并返回详情」「200% 长标题/来源/错误仍有可达整理入口」用例；复用已有 `setup(page)` 与真实路由，断言 inspector 宽上限、卡片/空态层次和实际操作。
- [x] 运行新增用例，记录 RED 或已通过的回归基线。
- [x] 以已确认预览重做筛选分组、搜索/收集入口、卡片密度、轻空态、详情原文/备注/结果、批量材料清单、预览和 AI 建议区。详情表单和 `Checkbox` 仍消费公共组件；不用新的 DOM 事件模拟业务选择。
- [x] 保留 dirty detail 离开守护、跨查看的多选、冻结状态 disabled、未知结果重试和相同 operationId。归档与回收站保持不同入口；确认按钮与错误恢复信息不能被折叠或省略。
- [x] 运行 captures 单元目录以及 `capture-workbench.spec.ts`、`capture-inbox.spec.ts`、`capture-composer-modal.spec.ts`；真实浏览器验证多选→查看→返回、AI 采用→调整、未知结果→重试、dirty→取消离开，预期现有行为断言继续通过。
- [x] 仅暂存本任务差异，提交 `refactor(captures): 迁移整理工作台的视觉与响应式布局`。

## Task 4: AI 对话、任务与提案表面

**Files:** 修改 `apps/web/src/features/agent/agent-panel.tsx`、`agent-panel.css`、`agent-attachments.tsx`、`agent-task-progress.tsx`、`agent-turn-result.tsx`、`agent-review.tsx`、`agent-history.tsx`、`agent-preview.tsx`、`agent-proposal-summary.tsx`、`agent-execution-progress.tsx`、`agent-execution-details.tsx`、`agent-change-list.tsx`。扩展 `pure-workspace-layout.spec.ts`、`agent-ux-activity.spec.ts`；复用 `fixtures/agent-citation.tsx` 的真实 AgentPanel 与提案。

**Interfaces:** 使用 Task 1/2 主题与 Shell，保留 `AgentPanelProps`、`AgentSnapshot`、assistant-ui 消息/输入协议、任务状态、现有宽度调整与提案模态焦点边界。桌面常规助手仍为可调右栏，展开模式保持「展开宽阅读模式」语义；不新增独立 AI 路由。

- [x] 新增「320px/200% 长对话下输入区和模型选择可达」「打开/关闭/重新查看提案保留补充输入与滚动」「浅色/暗色 user/assistant/proposal 层次清楚且状态可读」用例，确认对正式内容的按钮仍受原提案资格控制。
- [x] 运行新用例并记录失败项，和真实 `agent-citation.html?panel` 夹具基线截图比较。
- [x] 用轻 panel 区分用户消息，助手正文保持连续阅读；材料、执行阶段、提案和回执只在需要时形成边界。调整 header/context/composer 的尺寸与换行，保留发送/准备/等待/确认的真实文案。
- [x] 协调 AgentPanel 的常规并行宽度、展开/审阅 overlay 和移动布局，沿用现有焦点约束、书签和后台 Task。候选预览不能自动应用，点击关闭不丢弃输入或停止未授权取消的任务。
- [x] 运行 agent/workspace 受影响单元测试及 `agent-ux-activity.spec.ts`、`document-hyperlinks-fixture.spec.ts`、相关纯样式浏览器用例，预期提案确认、来源链接和反复查看继续通过；不调用付费模型作视觉验证。
- [x] 仅暂存本任务差异，提交 `refactor(agent): 统一助手对话与提案审阅外观`。

## Task 5: 其余全站表单、反馈与业务浮层

**Files:** 修改 `apps/web/src/features/settings/settings-page.tsx`、`settings-controls.tsx`、`device-sessions.tsx`，`apps/web/src/features/auth/login-page.tsx`，`apps/web/src/features/search/search-dialog.tsx`，`apps/web/src/features/documents/conflict-dialog.tsx`、`recovery-comparison.tsx`、`version-history.tsx`、`version-comparison.tsx`、`reference-list.tsx`、`tag-editor.tsx`，`apps/web/src/features/exports/export-dialog.tsx`、`apps/web/src/features/imports/import-dialog.tsx`、`apps/web/src/features/trash/trash-dialog.tsx`，`apps/web/src/ui/toast-notice.css`、`brand-select.css`、`loading-placeholder.css`。同组未重复目录的文件均位于前一个完整路径所在目录。

**Interfaces:** 消费公共控件与 Dialog/Menu/Notice；保留各 feature 的 onSubmit、异步 busy、draft、撤销回执和错误分支。登录保持现有统一鉴权客户端，设置保持已存在的保存/即时应用区别。只调整样式与必要布局 wrapper。

- [x] 扩展 `pure-workspace-layout.spec.ts`：真实登录页字段错误、搜索 Dialog 长路径、导出页面选择与 Escape、公共 Select 的嵌套 Escape、设置长模型名在 320px/200% 下均可操作。使用内存夹具与受控 API 响应，不对真实账户改设置。
- [x] 运行新增视觉场景并保存需修正的具体控件/布局基线。
- [x] 统一设置分组、认证、搜索结果、历史/冲突/恢复/引用、导入导出和回收站表面；把无用途的 panel 层和重复卡片容器消减为间距/细线。公共按钮不逐页覆写主题色、焦点或圆角。
- [x] 统一空态、loading、持久错误、普通通知与撤销通知外观，保持真实错误信息、恢复按钮及原有通知寿命/撤销所有权。
- [x] 运行受影响 settings/auth/search/documents/exports/imports/trash 单元目录与 `ui-ux-review-layout.spec.ts`、`departure-fixture.spec.ts`、`references-layout.spec.ts`、`brand-select-layout.spec.ts` 及新增夹具，预期可达性和保存/撤销行为全部通过。
- [x] 仅暂存本任务差异，提交 `refactor(web): 统一全站表单反馈与业务浮层`。

## Task 6: 平台适配、旧样式清理与文档

**Files:** 修改 `apps/web/src/styles/desktop.css`、`apps/browser-extension/src/popup/popup.css`、`apps/browser-extension/src/popup/app.tsx`，扩展 popup 单元/浏览器夹具；更新 `docs/components.md`、`docs/product.md` 的视觉方向、`docs/development.md` 的样式职责与本计划状态。旧规则清理回到其所有者文件，不新建全站 override stylesheet。

**Interfaces:** 桌面沿用 Web 同一 Token，扩展继续直接消费 `@dontskb/ui`；Tauri 窗口拖动、私有资源、登录、扩展收集队列与发布协议保持不变。新增验收报告 `docs/superpowers/reports/2026-10-06-pure-workspace-style-acceptance.md` 汇总范围与实际证据。

- [x] 记录桌面 CSS 与 popup 的当前主题/固定宽度；扩展验证长网址、预览失败、离线队列提示和字段错误在既有 popup 宽度可读。
- [x] 完成 popup 与桌面 chrome 的同源视觉适配；核查控件仍为 BeUI 公共入口、主题无外部请求、资源显示不依赖真实鉴权数据。
- [x] 用 `rg` 盘点目标 CSS/TSX 中硬编码颜色、阴影、过时圆角与多余表面。逐个确认用途并迁移语义，删除本任务已替代规则；代码画布、媒体数学或第三方内容的必要色值记录例外，不机械替换。
- [x] 运行扩展 `test`、`check`、`build`、`test:artifact`，Web desktop 模式打包与 `desktop-csp.spec.ts`；不重新发布客户端或扩展版本。未进行真机输入/安装烟测的项目明确报告。
- [x] 更新组件规范、产品视觉方向、实施计划与验收报告，核对本地链接；只暂存本任务文档，不纳入他人博客设计修改。提交 `refactor(ui): 完成平台适配与全站样式清理`。

## Task 7: 最终全站验收与交付

**Files:** 完善新浏览器测试与验收报告；仅当失败来自本任务时回到对应所有者修复。

**Interfaces:** 各任务已通过的控件与 feature；最终交付实际应用，不以独立设计预览充当业务验收。

- [x] 对三页浅色/暗色、空态/典型内容、320/375/768/1024/1440/1920px、200% 文字与 reduced-motion 执行实际应用截图和几何/对比度检查；截图保留在本任务产物目录并逐张视觉查看。
- [x] 运行 `corepack pnpm verify` 完成跨包类型、单元/HTTP、构建、产物、备份/工具静态保护；不创建数据库测试环境，视觉迁移无数据库结构变更。
- [x] 汇总 Task 2–5 的相关真实浏览器用例；Chromium 完整受影响场景通过后，WebKit 验证控件、编辑器/选区、收集和 AI 的关键夹具；只在新增修复或未解决问题需要时重跑通过项目。
- [x] 使用当前 Diff 做一次独立全分支审查，重点检查 Review Focus 五项、覆盖遗漏与样式所有权；由执行技能安排审查。修复明确缺陷并定向复验，报告物理 IME、Tauri 真机及扩展安装边界。
- [x] 执行 `git diff --check`、核对文档与提交范围；按当前授权提交、合并/推送。需要生产交付时核对指定 SHA、Actions、服务健康和公网 readiness，不把提交/推送等同部署完成。

## 执行方式与本次计划状态

推荐 Native：由当前代理顺序实现以上任务，最后进行一次独立审查。任务共享同一主题和 Shell，顺序实施可减少并行修改同一 CSS 文件的冲突；现有业务测试提供持续回归保护。

备选 Subagent-driven：每项由新子代理实现并独立审查，再继续下一项；上下文开销和交接更多，适合用户希望逐项独立审核时选择。

计划状态：用户已确认设计、计划与 Native 执行；Task 1–7 已实现并完成本地验收；交付按用户既有合并/推送授权执行。实际结果见验收报告。
