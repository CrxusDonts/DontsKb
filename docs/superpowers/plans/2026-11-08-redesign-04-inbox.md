# 重写子项目 4：收集箱 实施计划

> 合并后说明：本计划的 notes 草稿已在 03-07 归入[设计系统](../../design/design-system.md)与[用户指南](../../user-guide.md)，原草稿文件已删除。下文保留历史实施步骤与并行边界。

> **For agentic workers:** 本计划由 Codex CLI 按任务逐个执行，执行规则见 [docs/redesign/tasks/README.md](../../redesign/tasks/README.md)。**本子项目在并行工作树中执行**，路径、分支、端口见 README 的“并行工作树”一节。步骤使用复选框（`- [ ]`）跟踪。

**Goal:** 收集箱换成新设计：侧栏下半部分为整理状态（带计数）与种类、来源筛选；主区顶部常驻快速收集框，单列卡片列表，选中后底部浮出深色批量条，合并/追加/关联通过对话框预览后确认；详情在右侧 340px 面板（窄屏整页）。

**Architecture:** 数据层全部保留：`capture-api.ts`、`capture-workflow-api.ts`、`capture-document-api.ts`、`capture-store.ts`、`capture-cache.ts`、`use-capture-list-motion.ts`，以及 `CaptureInbox` 中的无限列表、后台探测、位置恢复逻辑。`CaptureWorkbench` 中“整理与归纳方案”侧栏的状态机（`command`、`preview`、`confirmUnknown`、`frozen`、`needsRefresh`）原样迁入新的批量对话框。外壳只做三处加法：`WorkspaceShell` 的 `sidebarContext` prop、`AppShell` 的 `rightPanelOpen` 覆盖、收集箱详情的面板插槽上下文。

**Tech Stack:** `@dontskb/ui/kit/*`、Tailwind `kb-` 名称、lucide-react、TanStack Query/Router、Vitest + Testing Library、Playwright。

## Global Constraints

- 规格：[前端界面重写设计](../specs/2026-11-08-frontend-redesign-design.md) 第 3、4、7 节；视觉基准：[inbox.html](../../redesign/mockups/inbox.html)；组件与 token 用法见 [设计系统说明](../../design/design-system.md)。可用的颜色类：`bg-kb-surface`、`bg-kb-subtle`、`bg-kb-tint`、`text-kb-tint-fg`、`bg-kb-primary`、`text-kb-on-primary`、`text-kb-fg`、`text-kb-fg-muted`、`text-kb-fg-faint`、`border-kb-line`、`text-kb-danger`、`bg-kb-danger-tint`、`text-kb-warning`、`bg-kb-warning-tint`；CSS 变量同名 `--kb-*`。
- **并行边界**：本子项目与子项目 3（编辑页）、子项目 6（设置）同时进行。只允许改动 `apps/web/src/features/captures/**`、`apps/web/src/app/app.tsx` 中收集箱路由相关的函数（`captureSearch`、`CapturesRoute`、`CaptureDetailRoute`）、本计划 Task 1 明确列出的外壳文件改动，以及 `apps/web/tests/**` 中收集箱相关测试。**不得**改 `features/editor/**`、`features/documents/**`、`features/settings/**`、`features/blog/**`、`features/trash/**`、`features/personal-agent/**`、`docs/design/design-system.md`、`docs/user-guide.md`（文档改动写进本子项目报告草稿 `docs/redesign/inbox-notes.md`，合并时由 Claude 并入）。
- 新代码只用 `@dontskb/ui/kit/*`；本子项目改到的文件里 `@phosphor-icons/react` 全部换成 `lucide-react`；kit 有对应物的旧 `ui/*` 组件（`button`、`input`、`checkbox`、`select`、`textarea`、`dialog`、`tabs`、`popover`、`menu`）换成 kit。没有对应物的（`confirm-action`、`page-picker`、`loading-placeholder`、`inline-notice`、`toast-notice`、`notifications`、`page-paths`）可以继续用。
- 图标映射：想法 `Lightbulb`、链接 `Link`、摘录 `Quote`、图片 `Image`、附件/添加文件 `Paperclip`、归档 `Archive`、恢复 `ArchiveRestore`、合并 `Combine`、追加 `ListPlus`、关联 `Link2`、Agent `Sparkles`、打开整页 `ArrowUpRight`、关闭 `X`、返回 `ArrowLeft`、搜索 `Search`、手机分享队列 `Inbox`。
- 必须保留的行为（逐条有测试）：合并/追加/关联的 `items[].baseRevision`、`targetBaseRevision`、`clientOperationId`、`digest` 语义；批量命令冻结后重试使用同一输入；确认结果未知时按钮变为“重试同一预览”并使用同一 digest；409 冲突清空预览并要求刷新；`frozen` 时所有控件禁用并阻止离开（路由、登出、桌面离开、`beforeunload`）；详情表单未保存修改的离开确认；单卡“整理成页面”的预览有效性条件；移入回收站与 5 秒撤销；快速收集的草稿持久化、`submission` 冻结与重试、登出清理；URL 预览轮询与重试；选择上限 50。
- 中文输入法：快速收集框、搜索框、详情标题/备注、对话框标题输入在组合期间（`event.isComposing` 或 `keyCode === 229`）不提交、不写 URL、不触发快捷操作。
- 只展示真实数据：来源筛选只有 API 支持的四种：Web（`web`）、CLI（`cli`）、浏览器扩展（`extension`）、Agent（`agent`）；视觉稿中的“手机分享”不实现。没有排序接口，视觉稿“按收集时间 ▾”不实现。
- 不改 Java 后端、`packages/api-client` 生成文件、`packages/editor`、`apps/blog`、`.env`。不改测试账号的账号级偏好（主题、阅读宽度、字体）。
- 删除只断言旧类名或旧像素的测试；行为测试迁移到角色与名称选择器。
- 工具插件页（`tool-plugin/tool-page.tsx`）以 `inlineNavigation` 使用 `CaptureWorkbench`，必须继续工作（它没有外壳侧栏，筛选需要在工作台内以紧凑形式提供，见 Task 1）。可以改 `tool-page.tsx` 中对 `CaptureWorkbench` 的调用，不改其他部分。

## 范围边界

| 本子项目做 | 留给后续 |
| --- | --- |
| 侧栏收集箱上下文、计数、筛选胶囊 | — |
| 快速收集框（内联）与完整收集对话框换肤 | — |
| 卡片、列表、批量条、整理对话框 | — |
| 详情面板与窄屏整页详情 | “交给 Agent”时把卡片作为上下文附进对话 → 子项目 5（本子项目只打开现有 `ContextAgentSidebar`，行为同现状“在 Agent 中处理”） |
| 收集回收站视图换肤 | — |
| 手机分享队列对话框（`mobile-share-inbox.tsx`）换肤 | — |

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `features/captures/inbox-sidebar.tsx`（新） | 侧栏上下文：状态列表与计数、种类胶囊、来源胶囊、收集回收站入口 |
| `features/captures/use-capture-counts.ts`（新） | 三个状态的计数（每个状态一次 `list({...}, limit 1).total`） |
| `features/captures/capture-filter-model.ts`（新） | 筛选对象与 URL search 的互转、`changeFilters` 共用逻辑 |
| `features/captures/quick-capture-bar.tsx`（新） | 内联快速收集框 |
| `features/captures/use-capture-submission.ts`（新） | 从 `capture-composer.tsx` 抽出的提交管线（草稿保存、冻结、提交、回执、清理） |
| `features/captures/capture-batch-bar.tsx`（新） | 底部深色批量条 |
| `features/captures/capture-batch-dialog.tsx`（新） | 合并/追加/关联对话框（迁入原侧栏状态机） |
| `features/captures/use-capture-batch.ts`（新） | 批量命令状态机 hook（从 `capture-workbench.tsx` 抽出，逻辑不变） |
| `features/captures/capture-detail-panel.tsx`（新） | 右侧面板中的详情外框（头部、操作行），内部复用 `CaptureDetail` |
| `features/shell/collection-panel-slot.tsx`（新） | 收集箱详情面板插槽上下文 |
| `features/captures/capture-workbench.tsx` | 重组为：顶栏搜索、快速收集框、列表、批量条、对话框、详情插槽 |
| `features/captures/capture-inbox.tsx`、`capture-card.tsx` | 列表与卡片新外观 |
| `features/captures/capture-detail.tsx`、`capture-url-preview.tsx`、`capture-document-dialog.tsx`、`capture-composer.tsx`、`capture-compose-surface.tsx`、`capture-undo.tsx`、`mobile-share-inbox.tsx`、`capture-filters.tsx` | 换肤；`capture-filters.tsx` 中未使用的 `CaptureFiltersPanel` 删除 |
| `features/captures/*.css` | 被取代后删除 |
| `features/workspace/workspace-shell.tsx` | 只加 `sidebarContext`、收集箱面板插槽（Task 1） |
| `features/shell/app-shell.tsx` | 只加 `rightPanelOpen` 覆盖（Task 1） |
| `tests/e2e/redesign/inbox.spec.ts`（新） | 收集箱 E2E 与截图 |

---

### Task 1：侧栏上下文、筛选模型、路由与外壳插槽

**Files:** Create `captures/inbox-sidebar.tsx`、`captures/use-capture-counts.ts`、`captures/capture-filter-model.ts`、`shell/collection-panel-slot.tsx`；Modify `app/app.tsx`（仅 `captureSearch`、`CapturesRoute`、`CaptureDetailRoute`）、`workspace/workspace-shell.tsx`（仅下面第 4 点）、`shell/app-shell.tsx`（仅下面第 5 点）、`captures/capture-workbench.tsx`（删除页内筛选条，改为读写筛选模型）、`tool-plugin/tool-page.tsx`（仅 `CaptureWorkbench` 调用）；Test `tests/unit/features/captures/inbox-sidebar.test.tsx`、`use-capture-counts.test.tsx`、`capture-filter-model.test.ts`（均新建），迁移 `tests/unit/app/app.test.tsx` 中收集箱部分、`workspace-shell.test.tsx` 中 collection 部分。

**行为要求:**

1. `capture-filter-model.ts`：
   ```ts
   export type CaptureState = 'pending' | 'organized' | 'archived';
   export type CaptureKind = 'note' | 'link' | 'quote' | 'image';
   export type CaptureSource = 'web' | 'cli' | 'extension' | 'agent';
   export interface CaptureFilterState { state: CaptureState; trashed: boolean; kind?: CaptureKind; source?: CaptureSource; query?: string }
   export function filtersFromSearch(search: Record<string, unknown>): CaptureFilterState;
   export function searchFromFilters(filters: CaptureFilterState): Record<string, string>;
   ```
   兼容现有 URL：`organizationState`、`kind`（旧别名 `type`）、`source`、`query`（旧别名 `q`）、`trashed`、`unorganized=true`（等同 `state: 'pending'`）。`source` 新增接受 `agent`。默认 `state: 'pending'`。`searchFromFilters` 只输出新参数名，默认值不输出。`captureSearch` 改为调用它。
2. `use-capture-counts.ts`：`useCaptureCounts(api)` 返回 `{ pending?: number; organized?: number; archived?: number }`，三个独立 `useQuery`，key `['captures','count',state]`，`staleTime: 30_000`，`refetchOnWindowFocus: true`；任何收集变更（`updateCaptureCaches`、创建事件、批量结果）后 invalidate `['captures','count']` 与外壳的 `['shell','capture-inbox-count']`。计数不随种类/来源筛选变化。
3. `InboxSidebar`（侧栏上下文，替代页内筛选条）：
   - 状态列表：未整理、已整理、已归档，每行 32px、右侧计数（11.5px、`text-kb-fg-muted`；未加载时不显示数字）；当前状态为浅白底加字重（与侧栏业务入口相同的高亮规则），`aria-current="page"`。
   - 分组标题“种类”，胶囊：全部、想法、链接、摘录、图片（单选，选中为 `bg-kb-primary text-kb-on-primary`，未选为 `bg-white/55`；`role="radiogroup"`/`radio`，名称“按种类筛选”）。
   - 分组标题“来源”，胶囊：全部、Web、CLI、浏览器扩展、Agent（同上，名称“按来源筛选”）。
   - 底部次要入口“收集回收站”（`Trash2`，`text-kb-fg-muted`），选中时为当前项。
   - 任何筛选变化先经过工作台的离开保护（现有 `changeFilters` 的 guard），被拒绝时不变；变化后清空选择。
4. `WorkspaceShell` 新增可选 prop `sidebarContext?: ReactNode`：`contentLayout === 'collection'` 且传入时作为 `Sidebar` 的 `context`；其他布局忽略。另外渲染 `CollectionPanelSlot` 提供者（见第 6 点），并在 `collection` 布局下把插槽面板交给 `AppShell` 的 `rightPanel`，`rightPanelLabel` 为插槽给出的标签，`onCloseRightPanel` 调用插槽的 `onClose`，`rightPanelOpen` 为插槽是否打开。**`workspace-shell.tsx` 的改动只能是这些新增代码**，不改其他行（子项目 3 正在改这个文件）。
5. `AppShell` 新增可选 prop `rightPanelOpen?: boolean`；传入时代替 `layout.rightPanel !== null` 决定面板是否打开；不传时行为不变。
6. `collection-panel-slot.tsx`：
   ```ts
   export interface CollectionPanelRequest { label: string; onClose: () => void }
   export const CollectionPanelSlotContext = createContext<{
     container: HTMLElement | null;
     open: (request: CollectionPanelRequest) => void;
     close: () => void;
   } | null>(null);
   export function CollectionPanelPortal({ request, children }: { request: CollectionPanelRequest | null; children: ReactNode }): ReactNode;
   ```
   `CollectionPanelPortal`：`request` 非空时调用 `open`，并把 children `createPortal` 进 `container`；为空或卸载时 `close`。无上下文时（工具插件页）返回 `null`，由调用方自行内联渲染。React 组件树留在工作台内，保证详情表单状态与离开保护注册不丢失。
7. `CapturesRoute`、`CaptureDetailRoute`：`documentTitle` 统一为“收集箱”；传 `sidebarContext={<InboxSidebar …/>}`。顶栏标题显示当前状态名（未整理/已整理/已归档/收集回收站）——由 `WorkspaceShell` 现有的 `documentTitle` 传入。
8. 工具插件页：`CaptureWorkbench` 新增 `compactFilters?: boolean`；为 true 时在工作台顶部渲染紧凑筛选行（状态 `Select` + 种类 `Select` + 来源 `Select`，kit 组件），工具插件页传 true。

**测试要求:**

- `filtersFromSearch`/`searchFromFilters` 往返；旧别名 `q`、`type`、`unorganized=true` 被识别；`source=agent` 被接受；非法值回落默认。
- 侧栏：显示三个状态与计数（模拟 `list` 返回 total 12/48/9）；点击“已整理”调用导航并带 `organizationState=organized`；离开保护返回 false 时不导航；种类与来源胶囊为单选，选中项 `aria-checked="true"`。
- `WorkspaceShell`：`contentLayout="collection"` 且传入 `sidebarContext` 时侧栏渲染它；文档布局时忽略它。
- `AppShell`：`rightPanelOpen` 为 true 时面板打开，即使 `layout.rightPanel` 为 null。

- [ ] Step 1：测试先行，确认失败。
- [ ] Step 2：实现。
- [ ] Step 3：`cd apps/web && corepack pnpm exec vitest run` 全量通过；`corepack pnpm --filter @dontskb/web check` 通过。
- [ ] Step 4：登录截图收集箱 1280×800 浅色（侧栏部分与 `inbox.html` 对比）。
- [ ] Step 5：提交 `feat(web): 收集箱侧栏改为整理状态与筛选`。

---

### Task 2：卡片列表与快速收集框

**Files:** Create `captures/quick-capture-bar.tsx`、`captures/use-capture-submission.ts`；Modify `captures/capture-composer.tsx`（改用 `useCaptureSubmission`，换肤）、`captures/capture-compose-surface.tsx`、`captures/capture-inbox.tsx`、`captures/capture-card.tsx`、`captures/capture-workbench.tsx`、`captures/capture-undo.tsx`、`captures/capture-workbench.css`（删除被取代的规则）；Test 新建 `quick-capture-bar.test.tsx`、`use-capture-submission.test.tsx`，迁移 `capture-composer.test.tsx`、`capture-inbox.test.tsx`、`capture-card.test.tsx`、`capture-mobile-workbench.test.tsx`。

**行为要求:**

1. `useCaptureSubmission`：把 `capture-composer.tsx` 中“保存草稿 → 冻结 `submission` → `createCaptureWriterApi().create` → `api.get` → `notifyCaptureCreated` → `clearIfUnchanged`”以及 `releaseRejected`、未知结果重试、登出（generation/session guard）处理整体抽出，**逻辑与顺序不变**。接口：
   ```ts
   export function useCaptureSubmission(options: { store: CaptureStore | null; api: CaptureApi }): {
     submit: (draft: CaptureDraft) => Promise<'created' | 'rejected' | 'unknown'>;
     retry: () => Promise<'created' | 'rejected' | 'unknown'>;
     status: 'idle' | 'submitting' | 'unknown' | 'rejected';
     error?: string;
   };
   ```
   `CaptureComposer` 改用它，现有 19 个 composer 单测全部通过（只允许改选择器）。
2. `QuickCaptureBar`（主区顶部常驻，`mx-[18px] mt-3.5 mb-1.5`，`border border-kb-line rounded-[14px] px-3.5 py-2.5`）：
   - 单行自动增高 `textarea`（最多 6 行），占位“记下一个想法，或粘贴链接…”，`aria-label="快速收集"`。
   - Enter 提交（Shift+Enter 换行；输入法组合中不提交）；右侧 `Paperclip` 按钮“添加图片或文件”打开完整 `CaptureComposer` 并带入当前文字；右侧提示 `Kbd` “⏎ 收集”。
   - 文字以 300ms 防抖写入同一个 `CaptureStore` 草稿（与完整对话框共用一份草稿：打开对话框时内容一致，对话框关闭后快速框显示对话框留下的正文）。
   - 提交中禁用；成功后清空并显示 2 秒“已收集”状态文字（`role="status"`）；结果未知时显示“结果未确认 · 重试”（调用 `retry`）；被拒绝时显示错误并保留文字。
   - 内容超过 20,000 字符时禁用提交并提示。
   - 收集回收站、已归档视图不显示快速收集框；手机布局显示（替代原 `CaptureMobileCollectButton` 的入口，若后者仅用于打开对话框则删除）。
3. 卡片（`capture-card.tsx`），单列，间距 8px：
   - 外框 `border border-kb-line rounded-[14px] px-3 py-2.5 flex gap-3`；悬停 `bg-kb-subtle/50`；选中 `border-kb-primary` 加 `ring-3 ring-kb-primary/12`。
   - 左侧复选框（kit `Checkbox`，16px）：悬停或聚焦卡片时出现；任一卡片被选中后所有卡片都显示；触控设备（`pointer: coarse`）始终显示。名称“选择：{标题}”。达到 50 张时未选卡片禁用并有说明。
   - 缩略图 54×54 `rounded-[10px] bg-kb-subtle`：图片卡显示图片（`CaptureImage`，现有安全加载），其他按种类显示 lucide 图标 18px `text-kb-fg-faint`。
   - 标题 13px 字重 600（单行省略）；摘要 12px `text-kb-fg-muted`（两行省略）；来源行 11.5px `text-kb-fg-faint`：`{hostname · }{来源名} · {相对时间}`。
   - 删除卡片底部的“整理”链接与状态标签（状态由侧栏表达；回收站视图在来源行末尾显示“已移入回收站”）。
   - 点击卡片打开详情（现有 `onInspect` 语义：普通左键在页内打开，修饰键/中键按链接打开）。当前打开详情的卡片 `aria-current="true"` 且有浅色底 `bg-kb-tint/50`。
4. 列表（`capture-inbox.tsx`）：工作台模式下删除旧的隐藏工具栏/筛选弹层/筛选胶囊代码（独立模式若已无使用者也删除；先 `grep` 确认）；“有新内容”按钮改为列表顶部居中的胶囊（kit `Button` 小号 `variant="secondary"`）；空状态改为居中 lucide 图标 + 一句文字 + 可选按钮，文案保留现有按筛选区分的版本；“加载更多”为列表底部的次要按钮；撤销提示改用 kit `toaster`（若 `toast-notice` 的行为与 kit toaster 不等价，保留 `toast-notice` 并只换外观）。
5. 顶栏：右侧搜索框（kit `Input`，`Search` 图标，宽 220px，`aria-label="搜索收集"`，手机为顶栏下方整行）；输入法组合中不写 URL，组合结束后写一次；其余输入 250ms 防抖写 URL。“选择已加载卡片”移到批量条（Task 3），从顶栏删除。手机分享队列按钮（`Inbox` 图标，名称“手机分享队列”）仅在手机原生环境显示，位于顶栏右侧。

**测试要求:**

- `useCaptureSubmission`：成功路径调用顺序；`submission` 冻结后重试发送完全相同的请求体；被拒绝后 `clientOperationId` 更换；登出时草稿保留、表单清空。
- 快速收集：Enter 提交、Shift+Enter 换行、`isComposing` 时 Enter 不提交；提交成功后清空并出现“已收集”；结果未知时出现“重试”，点击后用同一请求体重试；文字写入草稿后打开完整对话框内容一致；归档视图不显示。
- 卡片：复选框在无选中时默认不可见（`opacity-0` 或 `sr-only` 以外的可聚焦方式，断言在悬停/聚焦后可见），选中一张后全部可见；50 张上限；图片卡显示缩略图，链接卡显示 hostname。
- 搜索：组合期间输入不调用 `onFiltersChange`，`compositionend` 后调用一次。

- [ ] Step 1：测试先行，确认失败。
- [ ] Step 2：实现。
- [ ] Step 3：全量单测、`check` 通过。
- [ ] Step 4：登录截图：收集箱列表（含快速收集框，1280 浅色、暗色，375 浅色）；在测试账号下用快速收集框新建 2 张卡片（文字以 `收集箱验证 ` 加时间戳开头）用于截图，任务结束前把它们移入收集回收站。
- [ ] Step 5：提交 `feat(web): 重做收集卡片列表并新增内联快速收集`。

---

### Task 3：批量条与整理对话框

**Files:** Create `captures/capture-batch-bar.tsx`、`captures/capture-batch-dialog.tsx`、`captures/use-capture-batch.ts`；Modify `captures/capture-workbench.tsx`（删除“整理与归纳方案”侧栏与合并材料列表）、`captures/capture-document-dialog.tsx`（换肤）、`captures/capture-workbench.css`；Test 新建 `capture-batch-bar.test.tsx`、`capture-batch-dialog.test.tsx`、`use-capture-batch.test.tsx`，迁移 `capture-java-workflow.test.ts`（若依赖工作台 DOM）、`capture-document-dialog.test.tsx`。

**行为要求:**

1. `useCaptureBatch`：把 `capture-workbench.tsx` 中 `command`、`preview`、`result`、`confirmUnknown`、`needsRefresh`、`busy`、`frozen`、`batch()`、`prepare()`、`confirm()`、`refresh()`、`fail()` 及离开保护注册整体移入，**逻辑不变**。返回这些状态与动作，供批量条、对话框与工作台使用。
2. `CaptureBatchBar`：有选中卡片时出现，固定在内容面底部居中（`absolute bottom-4 left-1/2 -translate-x-1/2`），深色胶囊 `bg-kb-fg text-kb-surface rounded-full pl-4 pr-2 py-1.5 shadow-[0_12px_30px_rgba(0,0,0,.25)]`，出现动画为 140ms 淡入上移（减少动态效果时无动画）。内容：
   - “已选 N 张”（上限时为“已选 50 张（上限）”）；“全选已加载”文字按钮（原“选择已加载卡片”）。
   - 未归档选择：主按钮“合并成新文章”（`bg-[#7cc4a0] text-[#10251b]`，对应暗色 token `--kb-primary` 的暗色值；若 theme.css 有可用变量则用变量）、“追加到文章…”（仅 `api.appendPreview` 存在时）、“关联页面”、“归档”。按钮为 `bg-white/12 rounded-full px-3 py-1 text-xs`。
   - 选择中含已归档卡片：只有“恢复选中”。
   - 末尾 `X` “取消选择”。
   - `frozen` 时全部禁用；手机宽度下按钮只显示图标（带 `aria-label` 与 Tooltip），整条宽度不超过视口减 16px。
   - Escape（非组合中、焦点在列表或批量条内）取消选择。
3. `CaptureBatchDialog`（kit `Dialog`，宽 720px，手机全屏），`mode` 为 `merge`、`append`、`link`：
   - **合并**：第一步“整理材料”：选中卡片的有序列表（上移/下移/移除，沿用原逻辑；移除到 0 张时关闭对话框并清空选择）、新页面标题 `Input`、父页面 `PagePicker`；底部“生成预览”（调用 `prepare`）。第二步“确认整理页”：`CaptureDocumentContent` 预览（只读，内容面实色），底部主按钮“确认生成页面”（结果未知时为“重试同一预览”）、次按钮“返回调整”。第三步结果：“整理完成”与“打开页面”链接，关闭后清空选择。
   - **追加**：第一步目标页 `PagePicker`，“生成预览”；第二步预览与“确认追加到页面”；第三步同上。
   - **关联**：`PagePicker` 选择页面，主按钮“关联”（调用 `batch('link')`）；成功后关闭并提示。
   - 错误：冲突（`needsRefresh`）显示说明与“刷新并重新选择”；可重试错误显示“重试同一操作”；均在对话框内，不关闭对话框。
   - 对话框关闭条件：`frozen` 时不可关闭（Escape、遮罩、关闭按钮都被拦截并提示“正在处理，请稍候”）；有未提交的标题/目标修改时关闭前确认（沿用 `confirm-action`）。
   - 输入法：标题输入组合中 Enter 不提交。
4. “归档”“恢复选中”不开对话框，直接调用 `batch`，结果用 toast（失败时 toast 带“重试”，使用同一冻结输入）。
5. 单卡“整理成页面”“关联已有页面”（`capture-document-dialog.tsx`）改用 kit `Dialog`/`Input`/`Checkbox`/`Button`，结构与批量对话框一致，行为不变。

**测试要求:**

- 迁移原工作台侧栏的全部行为断言到新对话框：合并请求的 `items` 顺序与 `baseRevision`；追加先读目标页并带 `targetBaseRevision`；确认只发送 `digest`；确认失败后按钮为“重试同一预览”且再次请求使用同一 id 与 digest；409 显示“刷新并重新选择”且清空预览；批量重试复用同一 `clientOperationId`；`frozen` 时对话框不可关闭、批量条按钮禁用、路由离开被阻止。
- 批量条：选中 2 张出现“已选 2 张”；含已归档卡片时只有“恢复选中”；Escape 取消选择；手机宽度只显示图标且有可访问名称。

- [ ] Step 1：测试先行，确认失败。
- [ ] Step 2：实现。
- [ ] Step 3：全量单测、`check` 通过。
- [ ] Step 4：截图：选中 2 张时的批量条（1280 浅色、375）；合并对话框两步（材料、预览）。可以用单测之外的 fixture 页面或测试账号中 Task 2 创建的卡片；**不要在测试账号里真正确认合并或追加**（预览可以生成）。
- [ ] Step 5：提交 `feat(web): 收集箱改为批量条与整理对话框`。

---

### Task 4：详情面板、窄屏整页、回收站视图、E2E 与清理

**Files:** Create `captures/capture-detail-panel.tsx`、`tests/e2e/redesign/inbox.spec.ts`、`docs/redesign/inbox-notes.md`；Modify `captures/capture-detail.tsx`、`captures/capture-url-preview.tsx`、`captures/capture-workbench.tsx`、`captures/mobile-share-inbox.tsx`、`captures/capture-filters.tsx`、`captures/*.css`（删除全部被取代的 CSS 文件；`workspace/mobile-workspace.css` 与 `tool-plugin/tool-plugin.css` 中的收集箱规则同样删除或改写，这两个文件只允许改这些规则）；Test 迁移 `capture-detail.test.tsx`、`capture-url-preview.test.tsx`、`capture-mobile-workbench.test.tsx`，新建 `capture-detail-panel.test.tsx`。

**行为要求:**

1. 宽度 ≥768px：点击卡片后通过 `CollectionPanelPortal` 在右侧面板打开详情（≥1180 并排，768–1179 为模态 Sheet，由 `AppShell` 处理）；列表保持原位置与焦点；关闭（`X`、Escape、Sheet 遮罩）后焦点回到该卡片。直接访问 `/captures/$captureId` 时同样在面板中打开。
2. 宽度 <768px：详情为整页（替换列表），顶部 `ArrowLeft` “返回收集箱”；返回后恢复列表滚动位置与焦点（沿用现有位置缓存）。
3. `CaptureDetailPanel` 外框：头部 46px：种类名（字重 600）+ `· {状态}`（12px `text-kb-fg-faint`），右侧 `ArrowUpRight`“在新页面打开”（链接到 `/captures/$id`，宽屏下在新标签打开由浏览器默认行为决定）与 `X`“关闭详情”。主体 `p-3.5 flex flex-col gap-3 text-[12.8px]`：
   - 预览卡（`border-kb-line rounded-xl overflow-hidden`）：链接卡为 URL 预览（`CaptureUrlPreviewPanel`），图片卡为图片，其余为正文摘要。预览失败只在这里显示“预览不可用 · 重试”（`text-kb-fg-muted`，“重试”为文字按钮调用现有重试），**卡片列表中不显示任何红色错误**。
   - “原始内容”（标签 11.5px `text-kb-fg-muted`）：链接、正文或文件信息。
   - “备注”：`bg-kb-subtle rounded-[10px] px-2.5 py-2`；点击进入编辑（现有标题/备注表单，保存/取消、冲突重载、“复制本地内容”行为不变）。
   - “关联页面”：页面胶囊（`FileText` + 标题，`bg-kb-tint text-kb-tint-fg rounded-full`），点击打开页面，悬停出现取消关联 `X`（现有 unlink）。
   - 操作行（胶囊按钮）：未整理/已整理：主按钮“整理成文章”（单卡创建对话框）、“追加到…”（打开 `CaptureBatchDialog` 的 append 模式，只含这一张）、“交给 Agent”（仅 `personalAgentEnabled()`，行为同现状“在 Agent 中处理”）、“归档”；已归档：“恢复”；回收站：“恢复到收集箱”。更多菜单（`Ellipsis`）：“移入回收站”（现有，含撤销）。
4. 收集回收站视图：卡片外观相同、来源行末尾“已移入回收站”；批量条不提供合并/追加/关联，只有“恢复选中”；顶栏标题“收集回收站”。
5. 手机分享队列对话框换成 kit `Dialog`（手机全屏），行为不变。
6. 删除不再使用的 CSS 文件与类名；`grep -rn "capture-workbench-\|capture-organize" apps/web/src` 只允许剩下仍被测试或逻辑使用的 `data-*` 属性。
7. `inbox.spec.ts`（登录真实后端，沿用 `tests/e2e/redesign/shell.spec.ts` 的登录、`restoreAuth` 与清理方式；无 `DONTSKB_TEST_PASSWORD` 时跳过；关闭 trace/截图/视频；开发服务器 `E2E_BASE_URL` 由环境变量给出）：
   - `beforeAll` 通过 `authenticatedFetch` 创建 3 张收集卡片（文字/链接/摘录，标题含 `收集箱验证 {时间戳}`），`afterAll` 把它们移入收集回收站（只处理本套件创建的卡片）。
   - 侧栏显示“未整理/已整理/已归档”与计数；点击“已归档”后 URL 含 `organizationState=archived`。
   - 快速收集框输入并 Enter 后新卡片出现在列表顶部（同样在 `afterAll` 清理）。
   - 选中两张出现批量条；打开“合并成新文章”对话框并生成预览，然后“返回调整”并关闭（不确认）。
   - 点击卡片在右侧打开详情，Escape 关闭后焦点回到卡片。
   - 375px：点击卡片进入整页详情，“返回收集箱”后列表滚动位置恢复。
   - 截图：`inbox-light.png`（1280，选中 2 张、详情打开）、`inbox-dark.png`、`inbox-mobile.png`（375 列表）、`inbox-mobile-detail.png`、`inbox-merge-dialog.png`。
8. `docs/redesign/inbox-notes.md`：列出需要并入 `docs/design/design-system.md`（收集箱一节：卡片、批量条、详情面板规则）与 `docs/user-guide.md`（收集箱用法）的文字草稿，由 Claude 合并时处理。

**测试要求:** 现有详情行为单测（编辑保存、冲突、未保存离开确认、移入回收站与撤销、关联/取消关联、单卡整理）迁移后全部通过；新增：宽屏点击卡片后 `complementary` 名为“收集详情”出现且列表仍在；Escape 关闭后焦点回到卡片；窄屏为整页且返回后列表 `scrollTop` 恢复（模拟）；预览失败时列表中没有 `role="alert"`。

- [ ] Step 1：测试先行（单测与 `inbox.spec.ts`），确认失败。
- [ ] Step 2：实现，删除旧 CSS。
- [ ] Step 3：全量单测、`check`、`build:bundle` 通过；`DONTSKB_TEST_PASSWORD` 下 `tests/e2e/redesign/inbox.spec.ts` 与 `shell.spec.ts` 通过；`E2E_LAYOUT_FIXTURE=true` 全量 E2E 通过（既有 flaky：`page-creation-layout.spec.ts:78`、`empty-editor-hint-layout.spec.ts:54`，单独重跑通过即可，在回复中写明）。
- [ ] Step 4：核对截图与 `inbox.html`，修正明显差异。
- [ ] Step 5：提交 `feat(web): 收集详情改为右侧面板并补齐收集箱端到端验证`。

---

## 子项目验收（由 Claude 执行）

1. 改动范围：只在并行边界允许的路径内；`workspace-shell.tsx`、`app-shell.tsx`、`mobile-workspace.css`、`tool-plugin.css`、`tool-page.tsx` 的差异只包含允许的部分；本子项目改过的文件中无 `@phosphor-icons/react`。
2. 重跑 Task 4 Step 3 的全部命令。
3. 亲自登录截图：列表、选中与批量条、合并对话框、详情面板、整页详情、回收站视图，1280 浅色/暗色与 375；对照 `inbox.html`。
4. 手动核对：快速收集框输入法组合中 Enter 不提交（模拟 `isComposing`）；批量处理中离开被阻止；预览失败只在详情中提示。
5. 合并：把 `redesign-inbox` 合入 `redesign`（解决与子项目 3 在 `workspace-shell.tsx` 的冲突），并入 `inbox-notes.md` 的文档草稿后删除该文件。
6. 报告写入 `docs/superpowers/reports/2026-11-08-redesign-04-inbox.md`。
