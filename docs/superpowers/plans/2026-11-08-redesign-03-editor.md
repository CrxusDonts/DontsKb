# 重写子项目 3：编辑页 实施计划

> **For agentic workers:** 本计划由 Codex CLI 按任务逐个执行，执行规则见 [docs/redesign/tasks/README.md](../../redesign/tasks/README.md)。步骤使用复选框（`- [ ]`）跟踪。

**Goal:** 文章页改为打开即编辑：取消浏览/编辑切换和常驻格式工具栏，改用选区浮动工具条与 `/` 插入菜单；正文版式、顶栏“更多”菜单、详情栏、全部块组件、历史与冲突审阅换成新设计系统。

**Architecture:** 保存、草稿、版本、冲突的数据层（`use-document-editing-session`、`save-controller`、`draft-store`、`use-document-versions`）一律不动，只改组件和样式。原常驻工具栏的每个操作都要在新入口中有去处（见 Task 2 的映射表）。编辑器与外壳之间继续通过 `EditorToolbarHost` 上下文传递绑定，但绑定只保留外壳需要的部分。

**Tech Stack:** `@dontskb/ui/kit/*`、Tailwind `kb-` 名称、lucide-react、Tiptap 3（`@tiptap/react/menus` 的 `BubbleMenu`）、Vitest + Testing Library、Playwright。

## Global Constraints

- 规格：[前端界面重写设计](../specs/2026-11-08-frontend-redesign-design.md) 第 1、3、5 节；视觉基准：[shell-editor.html](../../redesign/mockups/shell-editor.html)；组件与 token 用法见 [设计系统说明](../../design/design-system.md)。
- 本子项目改到的文件里，`@phosphor-icons/react` 全部换成 `lucide-react`；`apps/web/src/ui/` 中有 kit 对应物的组件（`button`、`toolbar-button`、`dialog`、`input`、`menu`、`select`、`textarea`、`popover`、`checkbox`、`tabs`、`segmented-control`）换成 `@dontskb/ui/kit/*`。没有 kit 对应物的（`loading-placeholder`、`empty-state`、`confirm-action`、`combobox`、`page-picker`、`notifications`）可以继续用，子项目 7 再处理。
- 改到的组件里，样式写成 Tailwind `kb-` 类；对应的旧 CSS 规则删除。ProseMirror 正文排版（`.ProseMirror` 下的标题、段落、列表、表格、代码等）需要保留在 CSS 中，但颜色、圆角、阴影改用 `--kb-*` 变量。
- 版式：正文 16px、行高 1.8；文章标题 28px、字重 650、字距 -0.01em；元信息 12px `text-kb-fg-muted`；正文二级标题 19px。阅读宽度：`standard` 为 680px，`wide` 保持现值；内容区上内边距 36px，左右 40px（手机 20px）。
- 快捷键不变：⌘/Ctrl+F 查找替换（仅编辑器聚焦或查找面板内）；⌘B/⌘I/⌘U 为编辑器格式；⌘K 仍是外壳命令面板（编辑器不绑定 ⌘K，不新增）。中文输入法组合期间（`event.isComposing` 或 `keyCode === 229`）任何浮层、快捷键、菜单都不响应。
- 必须保留的行为：先写本地草稿再提交；保存状态与冲突入口；离开保护；`blockId`/`baseRevision`；上传中阻止离开；块拖放、块菜单、`[[` 页面引用菜单；目标块导航（`?block=`）；外部写入（Agent 提案应用）期间禁止编辑；历史版本恢复前单独确认；冲突的三个选项（另存为新页面、使用服务器版本、稍后处理）。
- 只读只用于：历史版本预览、回收站预览、冲突/恢复对比、外部写入进行中、`editingDisabled`。其他情况正文和标题都可编辑。
- `personalAgentEnabled()` 为 false 时不出现“问 Agent”。
- 不改 Java 后端、`packages/api-client` 生成文件、`packages/editor`（数据模型与扩展）、`apps/blog`、`.env`。`apps/web/src/features/editor/` 里的 Tiptap 扩展逻辑（`*-extension.ts`、`clipboard-*`、`block-drag.ts`）只在任务明确要求时改。
- 删除只断言旧工具栏、旧浏览/编辑切换、旧像素与类名的测试；行为测试迁移到新入口，不能删除。
- 界面文案中文；代码注释简短，只写不显然的原因。

## 范围边界

| 本子项目做 | 留给后续 |
| --- | --- |
| 打开即编辑；标题、元信息、正文版式 | 页面锁定（需后端字段，规格第 10 节） |
| 选区浮动工具条、`/` 插入菜单换肤、查找替换移位 | — |
| “问 Agent”按钮：打开 Agent 面板 | 把选区作为上下文附进 Agent 对话 → 子项目 5 |
| 顶栏“更多”菜单补齐：历史、导出、移动、复制链接、查找替换 | — |
| 详情栏五个标签换肤 | — |
| 所有块组件换肤（行为不变） | — |
| 历史审阅、冲突审阅、草稿恢复对比改用 kit 宽对话框 | — |
| 工具插件页（`tool-plugin/tool-page.tsx`）去掉“预览/编辑”切换 | 工具插件页其余外观 → 子项目 6 |

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `apps/web/src/features/documents/document-page.tsx` | 删除 `viewMode` 状态与 `initialViewMode` prop；`editable` 只由禁用条件决定 |
| `apps/web/src/app/app.tsx` | 删除 `editIntentDocumentId` 与 `initialViewMode` 传递；仍接受并剥离旧链接里的 `?mode=edit` |
| `apps/web/src/features/workspace/workspace-shell.tsx` | 删除浏览/编辑切换、`viewMode` 相关 props 与手机阅读锚点逻辑；挂载新的“更多”菜单项与 `AskAgentContext` |
| `apps/web/src/features/workspace/document-title-input.tsx` | 标题始终为输入框（禁用条件下 `readOnly`），新版式 |
| `apps/web/src/features/documents/references-summary.tsx` | 元信息行：字数、引用数、反向链接数 |
| `apps/web/src/features/editor/selection-toolbar.tsx` | 选区浮动工具条（重写） |
| `apps/web/src/features/editor/selection-toolbar-more.tsx` | 工具条“更多格式”菜单（新） |
| `apps/web/src/features/editor/ask-agent-context.ts` | `AskAgentContext`（新） |
| `apps/web/src/features/editor/format-toolbar.tsx` | 删除 `FormatToolbar`/`FormatToolbarView` 组件；保留并精简 `EditorToolbarHost`、`ToolbarBinding` |
| `apps/web/src/features/editor/find-replace-panel.tsx` | 换肤；由 `DocumentEditor` 挂载 |
| `apps/web/src/features/editor/document-editor.tsx` | 删除 `showToolbar`；挂载查找面板与 ⌘F；发布精简后的绑定 |
| `apps/web/src/features/editor/slash-items.ts`、`slash-menu.tsx` | 新增“Mermaid 图表”；换肤 |
| `apps/web/src/features/workspace/document-page-more-menu.tsx` | 顶栏“更多”菜单的页面级条目（新） |
| `apps/web/src/features/workspace/context-panel.tsx`、`document-outline-panel.tsx`、`documents/reference-list.tsx`、`documents/tag-editor.tsx` | 详情栏换肤 |
| 块组件（Task 4、5 列出） | 换肤 |
| `apps/web/src/features/documents/version-history.tsx`、`version-comparison.tsx`、`conflict-dialog.tsx`、`recovery-comparison.tsx`、`document-review.css` | 历史与冲突审阅 |
| `apps/web/tests/e2e/redesign/editor.spec.ts` | 编辑页 E2E 与截图（新） |

---

### Task 1：打开即编辑与正文版式

**Files:** Modify `documents/document-page.tsx`、`app/app.tsx`、`workspace/workspace-shell.tsx`、`workspace/workspace-content.tsx`（若透传 `viewMode`）、`workspace/document-title-input.tsx`、`documents/references-summary.tsx`、`tool-plugin/tool-page.tsx`、`editor/editor.css`（只改正文版式相关规则）、`documents/use-create-page.ts`（只在需要时）；Test 迁移 `tests/unit/features/documents/document-page.test.tsx`、`tests/unit/app/app.test.tsx`、`tests/unit/app/document-move-navigation.test.tsx`、`tests/unit/features/workspace/review-navigation.test.tsx`、`tests/unit/kit/controls.test.tsx`（只删与浏览/编辑切换相关的断言）、`tests/e2e/support/edit-mode.ts`、`tests/e2e/editor-mode-focus.spec.ts`、`tests/e2e/workspace-mode-controls.spec.ts`、`tests/e2e/editor-structure-fidelity.spec.ts`、`tests/e2e/fixtures/editor-controls.tsx`。

**行为要求:**

1. 删除 `DocumentPage` 的 `initialViewMode` prop 与 `viewMode` 状态。`editable = !editingDisabled && !preparingCreation && !createPageBusy && externalWrite?.status !== 'pending'`。`viewModeLockedReason` 及其文案删除。
2. `WorkspaceShell`/`WorkspaceContent` 删除 `viewMode`、`onViewModeChange`、`viewModeChangeDisabledReason` props，删除顶栏 `Segmented`（浏览/编辑）、“更多”菜单中的“编辑页面/完成编辑，返回浏览”项，以及只为模式切换服务的 `preserveReadingAnchor`、`captureReadingAnchor`、`restoreReadingAnchor` 与 `nativeMobile && viewMode` 分支（约 256–278 行）。原先以 `viewMode !== 'edit'` 为条件的逻辑（约 404 行）改为以“编辑器是否可编辑”为条件。
3. `app.tsx`：删除 `editIntentDocumentId` 状态和传给 `DocumentWorkspace` 的 `initialViewMode`。路由仍解析 `mode=edit` 并照旧用 `replace` 剥离（兼容旧链接与新建页面跳转），但不再产生任何模式。新建页面后标题获得焦点的现有行为必须保留（若此前依赖 `initialViewMode='edit'`，改为依赖“新建页面”信号，例如保留 `mode=edit` 作为一次性的“聚焦标题”意图）。
4. 标题：`document-title-input.tsx` 在所有可编辑场景都渲染输入框；不可编辑时 `readOnly` 且 `aria-readonly="true"`，不再渲染静态 `h1` 分支（`workspace-shell.tsx` 约 878 行的 `viewMode === 'browse'` 条件删除）。样式 28px/650，`placeholder="未命名页面"`，`text-kb-fg`，占位符 `text-kb-fg-faint`。标题 Enter 把焦点移到正文开头的行为保留。
5. 元信息行（`references-summary.tsx`）：`{字数} 字`；引用数 > 0 时 `{n} 个引用`（按钮，点击打开详情栏“引用”标签）；反向链接数 > 0 时 `{n} 个反向链接`（按钮，打开“反向链接”标签）。删除“约 N 分钟阅读”。数据未就绪时整行不渲染（不显示 0、不显示省略号）。项之间用 `gap-3.5`，链接色 `text-kb-primary`，悬停下划线。
6. 正文版式按 Global Constraints；正文不套卡片、无边框、白底即内容面本身。
7. `tool-page.tsx`：删除“预览/编辑”按钮及 `initialViewMode="edit"`。
8. E2E 辅助 `tests/e2e/support/edit-mode.ts`：`enterEditMode` 改为只断言正文 `contenteditable="true"`（不再点击任何切换）；`setViewMode` 删除，调用处改用 `enterEditMode` 或直接删掉“切回浏览”的步骤。`workspace-mode-controls.spec.ts` 中只验证切换控件本身的用例删除，其中关于焦点、离开保护、上传锁定的断言迁移到“打开即编辑”的等价场景。

**测试要求:**

- 单测：打开文档后正文 `contenteditable="true"`，页面上不存在 `radio` “浏览”/“编辑”与按钮“编辑页面”；`externalWrite.status === 'pending'` 时正文与标题都不可编辑；元信息在加载中不渲染、引用数为 0 时不显示“个引用”、为 2 时显示“2 个引用”且点击后详情栏“引用”标签被选中。
- 访问 `/documents/:id?mode=edit` 后 URL 中的 `mode` 被剥离，且不报错。

- [ ] Step 1：先迁移/新增测试，确认新增断言失败。
- [ ] Step 2：实现。
- [ ] Step 3：`cd apps/web && corepack pnpm exec vitest run` 全量通过；`corepack pnpm --filter @dontskb/web check` 通过；`E2E_LAYOUT_FIXTURE=true` 下运行本任务改过的 E2E 文件全部通过。
- [ ] Step 4：登录截图文章页 1280×800 浅色，与 `shell-editor.html` 的正文区对比标题、元信息、正文版式。
- [ ] Step 5：提交 `refactor(web)!: 文章页改为打开即编辑`，正文写 `BREAKING CHANGE: 取消浏览/编辑模式，?mode=edit 只作为新建页面的聚焦意图`。

---

### Task 2：选区浮动工具条、插入菜单与查找替换

**Files:** Modify `editor/selection-toolbar.tsx`、`editor/format-toolbar.tsx`、`editor/document-editor.tsx`、`editor/find-replace-panel.tsx`、`editor/slash-items.ts`、`editor/slash-menu.tsx`、`editor/link-popover.tsx`、`editor/internal-link-menu.tsx`、`editor/use-command-menu-position.ts`（只在定位需要时）、`editor/editor.css`（删除工具栏相关规则）、`workspace/workspace-shell.tsx`（删除工具栏宿主区域、提供 `AskAgentContext`）、`documents/document-page.tsx`（删除 `showToolbar`）；Create `editor/selection-toolbar-more.tsx`、`editor/ask-agent-context.ts`；Test `tests/unit/features/editor/selection-toolbar.test.tsx`（新建或迁移）、`slash-menu` 相关单测、迁移 `tests/e2e/format-toolbar-layout.spec.ts`（改名为 `selection-toolbar-layout.spec.ts`）、`tests/e2e/writing-extensions-layout.spec.ts`、`tests/e2e/fixtures/ui-overlays.tsx`、`tests/e2e/fixtures/editor-controls.tsx`。

**操作去向映射（原常驻工具栏 → 新入口），每一项都必须有测试覆盖“新入口能执行”：**

| 原工具栏操作 | 新入口 |
| --- | --- |
| 撤销、重做 | ⌘Z / ⌘⇧Z（编辑器自带）；手机（<768px）在顶栏“更多”菜单中提供“撤销”“重做”（Task 3 接入，本任务在绑定中暴露） |
| 段落类型：正文、1–3 级标题、引用 | 选区工具条“段落类型”下拉 |
| 加粗、斜体、链接 | 选区工具条主按钮 |
| 下划线、删除线、行内代码、高亮、文字颜色、对齐（左/中/右）、清除文字格式 | 选区工具条“更多格式”菜单 |
| 无序/有序/待办列表 | 选区工具条“段落类型”下拉；`/` 菜单（已有） |
| 插入：Draw.io、分栏、折叠块、表格、图片、HTML、附件、代码块、提示块、分隔线 | `/` 菜单（已有） |
| 插入 Mermaid | `/` 菜单新增“Mermaid 图表”（`setCodeBlock({ language: 'mermaid' })`） |
| 表格操作 | 已有 `TableToolbar`（Task 4 换肤），不变 |
| 折叠块“取消折叠，保留内容” | 块操作菜单（`block-controls.tsx`）在当前块为 details 时显示该项 |
| 查找与替换 | ⌘F；顶栏“更多”菜单“查找与替换”（Task 3 接入） |
| 收起/展开编辑工具栏 | 删除 |

**行为要求:**

1. `SelectionToolbar`（`BubbleMenu`，保留现有 `selectionToolbarOptions` 的定位与 compact 逻辑，把其中 `.workspace-topbar` 改为新顶栏的选择器 `[data-shell-top-bar]`，并在 `TopBar` 根元素上加该属性）：
   - 外观：`kb-glass` 磨砂底、`border border-kb-line`、`rounded-xl`、浮层阴影、内边距 4px、按钮间距 2px；按钮高 28px、`rounded-[7px]`、12.5px 文字；激活态 `bg-kb-tint text-kb-tint-fg`。
   - 可编辑时依次为：段落类型下拉（显示当前类型名，如“正文”，lucide `ChevronDown`；选项：正文、一级标题、二级标题、三级标题、无序列表、有序列表、待办列表、引用、代码块，用 kit `DropdownMenu`）、加粗（`Bold`）、斜体（`Italic`）、链接（`Link`，打开 `LinkPopover`）、引用（`Quote`，切换 blockquote）、“更多格式”（`Ellipsis`，`selection-toolbar-more.tsx`）、分隔、问 Agent（`Sparkles` + 文字“问 Agent”，`bg-kb-tint text-kb-tint-fg`，仅 `AskAgentContext` 提供了 `askAgent` 时出现）。
   - 不可编辑时（历史预览等）保留现有“引用选区”行为与 `aria-label="引用选区"`，外观同上。
   - 每个按钮有 `aria-label` 与 Tooltip（含快捷键，如“加粗 ⌘B”）；`aria-pressed` 表示激活。
   - 输入法组合期间不显示；Escape 关闭工具条并把焦点留在编辑器。
2. `ask-agent-context.ts`：
   ```ts
   import { createContext } from 'react';
   export interface AskAgentAction { askAgent: (selection: { text: string; from: number; to: number }) => void }
   export const AskAgentContext = createContext<AskAgentAction | null>(null);
   ```
   `WorkspaceShell` 在 `personalAgentEnabled()` 为 true 且为文档页时提供它：`askAgent` 打开 Agent 面板：`layout.rightPanel !== 'agent'` 时 `dispatch({ type: 'togglePanel', panel: 'agent' })`，已打开则不动。选区内容暂不传给 Agent（子项目 5）。
3. `format-toolbar.tsx`：删除 `FormatToolbar`、`FormatToolbarView` 及只为它们服务的代码；保留 `EditorToolbarHost` 和 `ToolbarBinding`，`ToolbarBinding` 精简为外壳需要的：`{ editor: Editor; isComposing: () => boolean; openFind: () => void }`（`requestAsset`、`requestHtml` 若仍被 `/` 菜单以外的地方使用则保留，否则删除）。`WorkspaceShell` 中渲染 `FormatToolbarView` 的宿主区域删除。
4. 查找替换：`DocumentEditor` 自己持有 `findOpen` 状态，注册原有的 ⌘F 监听（条件不变），把 `FindReplacePanel` 渲染在内容面右上角（`absolute top-3 right-4`，`kb-glass`，`rounded-xl`，宽 320px，手机为顶部全宽）；`openFind` 通过绑定暴露。
5. `/` 菜单与 `[[` 菜单：kit 风格的浮层（`kb-glass`、14px 圆角、浮层阴影），每项左侧 lucide 图标、右侧可选说明；当前项 `bg-kb-tint`。新增“Mermaid 图表”项（图标 `Workflow`）。键盘上下、Enter、Escape、输入法保护不变。图标映射：正文 `Pilcrow`、标题 `Heading1/2/3`、无序 `List`、有序 `ListOrdered`、待办 `ListTodo`、引用 `Quote`、提示块 `MessageSquareExclamationPoint`、代码块 `Code`、双列 `Columns2`、三列 `Columns3`、折叠块 `ChevronsUpDown`、表格 `Table`、分隔线 `Minus`、Draw.io `PenTool`、HTML `FileCode`、图片 `Image`、附件 `Paperclip`。
6. `LinkPopover` 改用 kit `Popover`、`Input`、`Button`。

**测试要求:**

- 单测：选中文字后出现 `toolbar` “文字格式”，点击“加粗”后选区为粗体；段落类型选“二级标题”后当前块为 h2；“更多格式”中“删除线”“文字颜色”“居中对齐”“清除文字格式”可执行；提供 `AskAgentContext` 时出现“问 Agent”且点击调用 `askAgent`，不提供时不出现；`isComposing` 为 true 时工具条不显示。
- 单测：`/` 菜单输入“mer”出现“Mermaid 图表”，Enter 后插入 `language: 'mermaid'` 的代码块。
- 单测：编辑器聚焦时 ⌘F 打开 `region`/`dialog` “查找与替换”；绑定的 `openFind()` 也能打开。
- 单测：块为 details 时块操作菜单出现“取消折叠，保留内容”。
- E2E（fixture）：页面上不存在 `toolbar` “编辑工具栏”；选区工具条在 1280 与 375 宽度下不超出视口；`writing-extensions-layout.spec.ts` 迁移到新入口后通过。

- [ ] Step 1：先写/迁移测试，确认新增断言失败。
- [ ] Step 2：实现。
- [ ] Step 3：全量单测与 `check` 通过；本任务改过的 E2E 在 `E2E_LAYOUT_FIXTURE=true` 下通过。
- [ ] Step 4：登录截图：选中一段文字时的工具条、`/` 菜单、查找面板（1280 浅色、暗色，375 浅色），与 `shell-editor.html` 的 `.bubble` 对比。
- [ ] Step 5：提交 `feat(web)!: 以选区工具条取代常驻格式工具栏`，正文写 `BREAKING CHANGE: 删除常驻格式工具栏`，并附操作去向映射。

---

### Task 3：顶栏“更多”菜单与详情栏

**Files:** Create `workspace/document-page-more-menu.tsx`；Modify `workspace/workspace-shell.tsx`、`workspace/context-panel.tsx`、`workspace/document-outline-panel.tsx`、`documents/reference-list.tsx`、`documents/references-summary.tsx`（只在需要时）、`documents/tag-editor.tsx`、`exports/export-dialog.tsx`（新增 `initialDocumentIds` prop）、`workspace/sortable-page-tree.tsx`（只抽出移动目标计算与复制链接为可复用函数，行为不变）、`workspace/document-tree.ts`（放抽出的函数）；Test `tests/unit/features/workspace/document-page-more-menu.test.tsx`（新）、迁移 `workspace-shell.test.tsx`、`context-panel` 相关单测。

**行为要求:**

1. “更多页面操作”弹出内容（沿用 02-06 的 Popover 与 `PageActionSlotContext` 结构，发布与移入回收站仍由各自控制器通过 `PageActionTrigger` 渲染），从上到下：
   - 页面操作组：“发布”（现有）、“历史版本”（`History`，打开详情栏并切到“历史”标签）、“导出此页”（`Download`，打开 `ExportDialog` 且预选当前页）、“移动到…”（`FolderInput`，二级列表：“工作区顶层”与所有合法目标页，调用现有 `onMoveDocument`，规则与页面树相同）、“复制页面链接”（`Link`，URL 规则与页面树相同，成功/失败用 toast）。
   - 编辑组：“查找与替换”（`Search`，右侧 `Kbd` ⌘F，调用绑定的 `openFind`）；手机（<768px）额外显示“撤销”“重做”（`Undo2`/`Redo2`，按 `editor.can()` 禁用）。
   - 其他：“键盘快捷键”（现有）。
   - 分隔线后：“移入回收站”（现有，`text-kb-danger`）。
   - 所有条目统一为菜单项外观：高 32px、`rounded-[9px]`、左图标 16px、13px 文字、左对齐、悬停 `bg-kb-subtle`。**“发布”不再是带边框的居中按钮**：`publish-dialog.tsx` 的触发按钮在 `PageActionSlotContext` 内时渲染为同样的菜单项外观（`Globe` 图标）。
   - 文档加载中“更多”禁用（现状）。
2. `ExportDialog` 新增可选 `initialDocumentIds?: string[]`，打开时预选这些页；不传时行为不变。
3. 详情栏（`ContextPanel`）：头部 46px，`PanelRight` 图标 + “页面详情与关系”，右侧关闭 `X`（现有行为）；标签用 kit `Tabs`（pill），顺序目录、引用、反向链接、属性、历史；每个标签下方一行 12px 说明删除（规格：不显示解释性长句），空状态保留一句。目录：当前标题项 `text-kb-primary` 加字重，层级缩进 12px；引用/反向链接列表项：页面标题 + 片段两行，悬停 `bg-kb-subtle`；属性：标签编辑器改用 kit `Input`/`Badge`，其余属性用两列定义列表（12px 标签 `text-kb-fg-muted`）。
4. ≥1180px 并排、更窄为 Sheet 的规则不变（子项目 2 已实现）。

**测试要求:**

- 单测：打开“更多”能找到并执行“历史版本”（详情栏“历史”标签被选中）、“导出此页”（导出对话框预选当前页）、“移动到…”→“工作区顶层”（调用 `onMoveDocument(id, null)`）、“复制页面链接”（`navigator.clipboard.writeText` 被调用且出现提示）、“查找与替换”（`openFind` 被调用）；视口 375 时出现“撤销”“重做”，1280 时不出现；“发布”的触发元素与其他菜单项高度一致（检查类名含统一的菜单项类）。
- 现有详情栏行为单测（标签切换、受控 `activeTab`、点击元信息打开对应标签）迁移后通过。

- [ ] Step 1：测试先行，确认失败。
- [ ] Step 2：实现。
- [ ] Step 3：全量单测、`check` 通过。
- [ ] Step 4：登录截图：“更多”菜单展开、详情栏五个标签各一张（1280 浅色），详情栏暗色一张。
- [ ] Step 5：提交 `feat(web): 补齐文章更多菜单并重绘详情栏`。

---

### Task 4：编辑控件与文本类块换肤

**Files:** Modify `editor/block-controls.tsx`、`editor/block-options-menu.tsx`、`editor/table-toolbar.tsx`、`editor/toolbar-menu.tsx`（若仍被使用，否则删除）、`editor/code-block-node-view.tsx`、`editor/callout-node-view.tsx`、`editor/columns-node-view.tsx`、`editor/columns-node-view.css`、`editor/page-preview.tsx`、`editor/editor.css`、`editor/blocks-fidelity.css`、`editor/structure-fidelity.css`；Test 迁移对应单测与 `tests/e2e/editor-structure-fidelity.spec.ts`、`tests/e2e/fixtures/nodes-fidelity.tsx` 相关断言（只更新颜色/类名，行为不变）。

**行为要求:**

1. 块手柄（添加块 `Plus`、拖动/块操作 `GripVertical`）：24px 方形、`rounded-md`、`text-kb-fg-faint`，悬停 `bg-kb-subtle text-kb-fg`；只在块悬停或聚焦时显示（现状如此则保持）。块操作菜单改用 kit `DropdownMenu` 外观（`kb-glass`、14px 圆角），“转换为”分组标题 11.5px `text-kb-fg-muted`，删除项 `text-kb-danger`。Task 2 要求的“取消折叠，保留内容”在这里实现（若 Task 2 已完成则核对）。
2. 表格工具条：与选区工具条同一外观（磨砂、12px 圆角、28px 按钮），图标 lucide（`BetweenHorizontalStart`、`BetweenVerticalStart`、`TableCellsMerge`、`TableCellsSplit`、`Trash2` 等）。表格本身：边框 `--kb-line`，表头 `bg-kb-subtle` 字重 600，选中单元格 `bg-kb-tint`。
3. 代码块：`bg-kb-subtle`、`rounded-[10px]`、13px 等宽字体、内边距 14px 16px；头部右侧语言选择用 kit `Select`（小号）、复制按钮 `Copy`→`Check`；行号与高亮颜色在暗色下可读。
4. 提示块（callout）：`rounded-[10px]`、左侧 16px lucide 图标（note `Info`、tip `Lightbulb`、warning `TriangleExclamationPoint`、danger `OctagonExclamationPoint`），背景分别为 `--kb-tint`、对应浅色 tone；类型切换菜单用 kit `DropdownMenu`。
5. 分栏：栏间 24px，栏边框只在编辑悬停时以 `--kb-line` 虚线显示；调整宽度手柄 `--kb-primary`。
6. 折叠块（details）：摘要行左侧 `ChevronRight`（展开时旋转 90°，80ms），无边框，内容左缩进 22px 并带 `--kb-line` 左边线。
7. 引用（blockquote）：左边线 3px `--kb-primary`，文字 `text-kb-fg-muted`。分隔线：1px `--kb-line`，上下 24px。
8. 页面引用（`[[`）行内标记与悬停预览（`page-preview.tsx`）：行内为 `text-kb-primary` 下划线偏移 3px；预览卡用 kit 浮层外观。
9. 只读状态下所有编辑控件不出现（现状保持）。
10. 列表：无序列表符号 `--kb-fg-faint`，第一层实心圆点、第二层空心圆、第三层方块；有序列表编号 `--kb-fg-muted`、`font-variant-numeric: tabular-nums`；嵌套缩进 1.5em，列表项间距 4px，列表与段落间距与段落一致。
11. 待办列表：复选框 16px，外观与 kit `Checkbox` 一致（`rounded-[5px]`、1.5px 边框 `--kb-line` 加深一档、选中为 `--kb-primary` 底白色对勾），与首行文字垂直居中；已完成项文字 `text-kb-fg-muted` 加删除线（删除线颜色同文字）；点击复选框切换状态且不移动光标与选区，键盘操作与只读时不可切换的现有行为不变。
12. 行内样式：行内代码 `bg-kb-subtle rounded-[5px] px-1 py-0.5`、等宽字体、`0.88em`；链接 `text-kb-primary`、下划线偏移 3px、下划线颜色为 `--kb-primary` 的 40% 透明度，悬停时下划线不透明；高亮默认底色 `--kb-warning-tint`，已有的多色高亮映射到对应 tint（暗色下文字仍可读）；文字颜色保留现有色板，但每种颜色在暗色下都要达到 4.5:1 对比度（不达标的为暗色单独给值）；粗体字重 650，删除线与下划线颜色同文字。

**测试要求:** 新增单测：待办复选框点击后 `checked` 属性切换且 `editor.state.selection` 不变。现有块行为单测（插入、转换、删除、拖动、语言切换、复制、提示块类型切换、分栏宽度、折叠）迁移后全部通过；不新增像素断言，只为新增的 details 菜单项与 lucide 图标替换补充必要断言。

- [ ] Step 1：迁移测试选择器（角色/名称），确认通过基线。
- [ ] Step 2：换肤实现，删除被取代的 CSS。
- [ ] Step 3：全量单测、`check` 通过；`E2E_LAYOUT_FIXTURE=true` 下 `editor-structure-fidelity`、`nodes-fidelity` 相关 E2E 通过（只断言旧颜色的断言更新为 kb 值并在回复中列出）。
- [ ] Step 4：截图：一页同时包含标题、三层嵌套的有序与无序列表、待办（含已完成项）、行内代码、链接、高亮与文字颜色、引用、提示块（4 种）、代码块、表格（含选中单元格）、分栏、折叠块的正文，1280 浅色与暗色、375 浅色。可以用 fixture 页面。
- [ ] Step 5：提交 `style(web): 重绘编辑控件与文本类块`。

---

### Task 5：媒体与嵌入块换肤

**Files:** Modify `assets/asset-node-view.tsx`、`assets/image-controls.tsx`、`assets/image-controls.css`、`assets/media-block-actions.tsx`、`assets/media-resize-handle.tsx`、`assets/block-resize-corner.tsx`、`media/image-viewer.tsx`、`diagrams/diagram-node-view.tsx`、`diagrams/diagram.css`、`editor/mermaid-preview.tsx`、`html/html-node-view.tsx`、`html/html-dialog.tsx`、`html/html-page-dialog.tsx`、`html/html-preview.tsx`（只改外框）；Test 迁移对应单测与 `tests/e2e` 中 diagrams、html、html-runtime、image 相关 fixture 断言（只更新外观断言）。

**行为要求:**

1. 通用块外框：选中时 `outline: 2px solid var(--kb-primary)`、`outline-offset: 2px`、`rounded-[10px]`；悬停浮出的块操作条与表格工具条同一外观；占位/空状态为 `bg-kb-subtle`、`rounded-[10px]`、居中 lucide 图标 + 一句文字 + 主按钮（如“创建图表”）。
2. 图片：圆角 10px；尺寸手柄 10px 圆点 `--kb-primary` 白描边；图片设置浮层（宽度、对齐、替代文字）用 kit `Popover`、`Input`、`Segmented`；图片查看器（`image-viewer.tsx`）用 kit `Dialog` 外观：深色遮罩、顶部右侧关闭 `X`、缩放按钮 `ZoomIn`/`ZoomOut`/`RotateCcw`。
3. 附件：一行卡片（`FileText`/`FileArchive` 等按类型、文件名 13px、大小 12px `text-kb-fg-muted`、右侧 `Download`），`border-kb-line`、`rounded-[10px]`，上传中显示进度文字与可取消按钮（现有行为）。
4. Draw.io 与 Mermaid：预览区白底（暗色为 `--kb-surface`）、`border-kb-line`、`rounded-[10px]`；编辑入口按钮用 kit `Button` 小号 `variant="secondary"`；Mermaid 渲染错误用 `text-kb-danger` 并保留源码可编辑。
5. HTML 块与 HTML 对话框：外框同上；`html-dialog.tsx` 改用 kit `Dialog`（宽 1100px，手机全屏），内部代码区与预览区左右分栏（<768px 上下），标签切换用 kit `Tabs`；隔离预览与运行时逻辑（`html-runtime.ts`）不动。
6. 只读状态下编辑入口不出现（现状保持）。

**测试要求:** 现有上传、取消上传、尺寸调整、替代文字、图片查看器焦点与 Escape、Draw.io 打开/保存、Mermaid 渲染/错误、HTML 对话框保存/取消与离开保护单测迁移后全部通过。

- [ ] Step 1：迁移测试选择器，确认基线通过。
- [ ] Step 2：换肤实现，删除被取代的 CSS。
- [ ] Step 3：全量单测、`check` 通过；相关 E2E fixture 通过。
- [ ] Step 4：截图：含图片（选中态）、附件、Draw.io、Mermaid、HTML 块的正文页，HTML 对话框，图片查看器；1280 浅色与暗色、375 浅色。
- [ ] Step 5：提交 `style(web): 重绘媒体与嵌入块`。

---

### Task 6：历史与冲突审阅、编辑页 E2E 与文档

**Files:** Modify `documents/version-history.tsx`、`documents/version-comparison.tsx`、`documents/conflict-dialog.tsx`、`documents/recovery-comparison.tsx`、`documents/document-review.css`（被取代后删除）、`docs/design/design-system.md`（新增“编辑页”一节）、`docs/user-guide.md`（编辑方式说明）；Create `apps/web/tests/e2e/redesign/editor.spec.ts`；Test 迁移 `version-history`、`conflict-dialog`、`recovery` 相关单测与 `tests/e2e/fixtures/document-review.tsx` 相关 E2E。

**行为要求:**

1. 历史标签（详情栏内）：版本列表每项两行（时间 13px、来源标签 `Badge`：自动保存/手动版本/恢复前/已恢复/Agent 等现有类型），选中项 `bg-kb-tint`；顶部“保存当前版本”按钮（`Plus`）；底部“打开对比审阅”按钮进入宽对话框。
2. 历史审阅宽对话框（现有 `reviewOpen` 模式）改用 kit `Dialog`：宽 `min(1100px, 100vw-32px)`、高 `min(86dvh, 820px)`；左栏 260px 版本列表（同上），右栏顶部 kit `Segmented`“差异 / 全文”，下面为差异视图或只读正文；右上“恢复此版本”主按钮；恢复仍需二次确认对话框（文案不变）。手机：全屏，版本列表变为顶部下拉（kit `Select`）。
3. 差异视图（`version-comparison.tsx`）：删除为 `bg-kb-danger-tint` 加删除线，新增为 `bg-kb-tint`，与 `shell-editor.html` 中 `.prop .del`/`.add` 的配色一致；块级差异左侧 3px 色条。
4. 冲突对话框：kit `Dialog`，同宽版布局：顶部标题“保存冲突”与说明；主体左右两栏“本机草稿 / 服务器版本”（或现有 `comparison` 内容），可切换“差异 / 全文”；底部按钮顺序与文案不变（主按钮“将本机修改另存为新页面”）。保存状态中“冲突”点击仍打开它。
5. 草稿恢复对比（`recovery-comparison.tsx`）同一外观。
6. `editor.spec.ts`（登录真实后端，沿用 `shell.spec.ts` 的登录、种子文档与清理方式；`test.skip` 无密码时跳过；关闭 trace/截图/视频）：
   - 打开文档即可输入，输入后保存状态经过“保存中…”到“已保存”，刷新后内容仍在。
   - 不存在浏览/编辑切换与“编辑工具栏”。
   - 选中文字出现“文字格式”工具条，加粗生效。
   - 行首输入 `/` 出现插入菜单，选择“提示块”插入。
   - ⌘F 打开查找与替换。
   - “更多”中“历史版本”打开详情栏历史标签；“保存当前版本”后列表增加一项；打开对比审阅对话框，切换“全文”，Escape 关闭后焦点回到触发按钮。
   - 元信息行在有引用时可点开“引用”标签（种子文档中加一个指向第二个种子文档的页面引用）。
   - 截图：`editor-light.png`（1280，选区工具条可见）、`editor-dark.png`、`editor-mobile.png`（375）、`editor-more-menu.png`、`editor-history-review.png`、`editor-slash-menu.png`。
   - 清理：只把本套件创建的文档移入回收站。
7. 文档：`design-system.md` 新增“编辑页”一节（版式数值、选区工具条构成、操作去向映射表、块外框规则）；`user-guide.md` 写明“打开即编辑、选中文字出现格式工具条、行首 / 插入、⌘F 查找、发布与历史在“更多”中”。

**测试要求:** 现有历史与冲突行为单测（选择版本、保存当前版本、恢复需确认、恢复失败提示、冲突三个按钮、稍后处理保留草稿）迁移后全部通过；新增“差异/全文切换”单测。

- [ ] Step 1：测试先行（单测与 `editor.spec.ts`），确认新增断言失败。
- [ ] Step 2：实现。
- [ ] Step 3：全量单测、`check`、`build:bundle` 通过；`DONTSKB_TEST_PASSWORD` 下 `tests/e2e/redesign/editor.spec.ts` 与 `shell.spec.ts` 通过；`E2E_LAYOUT_FIXTURE=true` 全量 E2E 通过（已知既有 flaky：`page-creation-layout.spec.ts:78`、`empty-editor-hint-layout.spec.ts:54`，单独重跑通过即可，并在回复中写明）。
- [ ] Step 4：核对截图与 `shell-editor.html`，修正明显差异。
- [ ] Step 5：提交 `feat(web): 重做历史与冲突审阅并补齐编辑页端到端验证`。

---

## 子项目验收（由 Claude 执行）

1. 改动范围：不触及禁止路径；本子项目改过的文件中无 `@phosphor-icons/react`、无 kit 已覆盖的旧 `ui/*` 引用。
2. 重跑 Task 6 Step 3 的全部命令。
3. 亲自登录截图：文章（选区工具条）、`/` 菜单、更多菜单、详情栏、历史审阅、冲突对话框（用 fixture）、块组件页，1280 浅色/暗色与 375；对照 `shell-editor.html`。
4. 手动核对：打开即可编辑且自动保存；新建页面后标题获得焦点；外部写入进行中不可编辑；上传中离开被阻止；输入法组合中 `/` 菜单与工具条不弹出（自动化模拟 `isComposing`）。
5. 报告写入 `docs/superpowers/reports/2026-11-08-redesign-03-editor.md`。
