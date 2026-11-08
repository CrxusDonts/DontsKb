# 重写子项目 2：外壳与导航 实施计划

> **For agentic workers:** 本计划由 Codex CLI 按任务逐个执行，执行规则见 [docs/redesign/tasks/README.md](../../redesign/tasks/README.md)。步骤使用复选框（`- [ ]`）跟踪。

**Goal:** 所有业务页面（首页、文章、收集箱、Agent、设置）换到新的 Arc 式外壳：渐变底、232px 纵向入口侧栏、浮起的内容面、右侧单一面板位、⌘K 命令面板、新首页和手机导航。

**Architecture:** 新外壳放在 `apps/web/src/features/shell/`，只负责布局、导航和全局快捷键，不含业务逻辑。现有 `WorkspaceShell` 保留所有数据与保存逻辑，只把渲染改为挂进新外壳的插槽（侧栏上下文、顶栏、内容、右侧面板）。`WorkspaceAppFrame` 改为新外壳的薄包装，供设置页和 Agent 页继续使用。旧的搜索浮层由命令面板取代，搜索数据仍用 `useDocumentSearch`。

**Tech Stack:** 子项目 1 的 `@dontskb/ui/kit/*`、Tailwind `kb-` 名称、lucide-react、motion；TanStack Router；Vitest + Testing Library；Playwright。

## Global Constraints

- 规格：[前端界面重写设计](../specs/2026-11-08-frontend-redesign-design.md) 第 4、6 节；视觉基准：[shell-layout.html](../../redesign/mockups/shell-layout.html)、[shell-editor.html](../../redesign/mockups/shell-editor.html)；组件与 token 用法见 [设计系统说明](../../design/design-system.md)。
- 新代码只用 `@dontskb/ui/kit/*` 组件和 `kb-` 名称；不新增对旧 `@dontskb/ui/*`、`apps/web/src/ui/*` 组件的引用；图标用 `lucide-react`，新代码不引用 `@phosphor-icons/react`。
- 视觉稿中的 emoji 是图标占位，用 lucide 替换：知识库 `BookOpen`、收集箱 `Inbox`、Agent `Sparkles`、首页 `House`、页面 `FileText`、文件夹 `Folder`/`FolderOpen`、收藏 `Star`、设置 `Settings`、搜索 `Search`、折叠侧栏 `PanelLeft`、详情 `Info`、更多 `Ellipsis`、新建 `Plus`。
- 快捷键：⌘/Ctrl+K 命令面板；⌘/Ctrl+J Agent 面板；⌘/Ctrl+Shift+I 详情栏（⌘I 已是编辑器“斜体”，不得占用）；⌘/Ctrl+\ 折叠侧栏；⌘/Ctrl+/ 快捷键帮助。中文输入法组合输入期间（`event.isComposing` 或 `keyCode === 229`）不触发任何全局快捷键。
- 必须保留的行为：离开前的草稿/保存保护（`beforeWorkspaceNavigation`）在所有新导航入口上生效；页面树的键盘操作、拖放排序、重命名、新建子页、移到回收站；收藏与撤销提示；搜索 URL 参数 `q`；抽屉打开时背景 `inert`、焦点限制在抽屉内、Escape 关闭并把焦点还给触发按钮；`personalAgentEnabled()` 为 false 时不出现任何 Agent 入口或 ⌘J 行为。
- 断点：≥1180px 右侧面板与内容并排；768–1179px 右侧面板覆盖内容并带遮罩；<768px 为手机布局（侧栏变左抽屉、底部导航）。
- 本地偏好：侧栏折叠状态存 `localStorage` 键 `dontskb:shell-sidebar-collapsed`；右侧面板最后打开的类型存 `dontskb:shell-right-panel`（只存 `details`，Agent 面板不自动恢复）。旧键 `dontskb:page-tree-collapsed` 与 `dontskb:context-panel-collapsed` 不再读取。
- 不改 Java 后端、`packages/api-client` 生成文件、`packages/editor`、`apps/blog`、`.env`；不改文档编辑器内部（格式工具栏、块组件）——那是子项目 3。
- 删除只断言旧外壳像素、旧类名的测试；行为测试迁移到新结构的角色与名称选择器，不能删除。
- 界面文案中文；代码注释简短，只写不显然的原因。

## 范围边界

| 本子项目做 | 留给后续 |
| --- | --- |
| 侧栏：品牌、搜索入口、业务入口（带收集箱未整理数）、知识库上下文（首页、收藏、页面树）、账户菜单 | 收集箱侧栏上下文（状态与筛选）→ 子项目 4；Agent 会话列表 → 子项目 5 |
| 顶栏框架；文档页现有操作原样搬入顶栏并换成 kit 组件 | 去掉浏览/编辑切换、常驻格式工具栏、正文版式 → 子项目 3 |
| 右侧面板位与“同时只开一个”规则；现有详情栏与 Agent 情境侧栏挂进去 | 详情栏内容重做 → 子项目 3；Agent 面板内容重做 → 子项目 5 |
| ⌘K 命令面板取代旧搜索浮层 | — |
| 新首页 | — |
| 手机：单行顶栏、左抽屉、底部导航 | — |

收集箱和 Agent 页在本子项目中侧栏下半部分为空，主区内容保持原样（只是放进新外壳）。

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `apps/web/src/features/shell/app-shell.tsx` | `AppShell` 布局：渐变底、侧栏、内容面、右侧面板位、手机顶栏/底部导航、抽屉 |
| `apps/web/src/features/shell/shell-layout-state.ts` | 侧栏折叠与右侧面板状态（纯函数 reducer + `useShellLayout` hook + 本地存储） |
| `apps/web/src/features/shell/use-shell-shortcuts.ts` | 全局快捷键注册（含输入法保护） |
| `apps/web/src/features/shell/sidebar.tsx` | `Sidebar`：品牌行、搜索入口、业务入口、分隔线、上下文插槽、账户行 |
| `apps/web/src/features/shell/area-nav.tsx` | 业务入口列表与收集箱计数 |
| `apps/web/src/features/shell/use-capture-inbox-count.ts` | 未整理收集数（`captureApi.list({ unorganized: true, limit: 1 }).total`） |
| `apps/web/src/features/shell/account-menu.tsx` | 账户菜单：设置、回收站、键盘快捷键、退出登录 |
| `apps/web/src/features/shell/top-bar.tsx` | `TopBar`：左侧标题/面包屑插槽、状态插槽、右侧操作插槽 |
| `apps/web/src/features/shell/mobile-nav.tsx` | 底部导航（知识库、收集箱、Agent、搜索） |
| `apps/web/src/features/shell/command-palette.tsx` | ⌘K 命令面板 |
| `apps/web/src/features/shell/knowledge-sidebar.tsx` | 知识库上下文：首页、收藏、页面树（包装现有树组件） |
| `apps/web/src/features/workspace/workspace-shell.tsx` | 改为渲染 `AppShell` 并填充插槽；删除旧布局、旧快捷键与旧搜索浮层挂载 |
| `apps/web/src/features/workspace/workspace-app-frame.tsx` | 改为 `AppShell` 的薄包装（保持 `active`、`onNavigate`、`embedded`、`navigationDisabled` props） |
| `apps/web/src/features/workspace/workspace-home.tsx` | 新首页 |
| `apps/web/src/features/workspace/page-tree.tsx`、`sortable-page-tree.tsx` | 只换外观（类名与图标），行为不变 |
| `apps/web/src/features/auth/logout-button.tsx` | 菜单部分移入 `account-menu.tsx`；保留登出逻辑并导出供复用 |
| 删除 | `workspace-app-frame.css`、`workspace-redesign.css`、`mobile-workspace.css`、`navigation-fidelity.css` 中只服务旧外壳的规则（文件整体不再需要则删除）；`features/search/search-dialog.tsx`、`search-dialog.css`（功能并入命令面板后） |
| `apps/web/tests/unit/features/shell/*.test.ts(x)` | 新单测 |
| `apps/web/tests/e2e/redesign/shell.spec.ts` | 外壳 E2E 与截图 |

---

### Task 1：外壳布局、布局状态与全局快捷键

**Files:** Create `shell-layout-state.ts`、`use-shell-shortcuts.ts`、`app-shell.tsx`、`top-bar.tsx`；Test `tests/unit/features/shell/shell-layout-state.test.ts`、`tests/unit/features/shell/app-shell.test.tsx`。

**Interfaces（Produces）:**

```ts
// shell-layout-state.ts
export type RightPanel = 'details' | 'agent' | null;
export interface ShellLayout { sidebarCollapsed: boolean; rightPanel: RightPanel; mobileDrawerOpen: boolean }
export type ShellLayoutAction =
  | { type: 'toggleSidebar' }
  | { type: 'togglePanel'; panel: Exclude<RightPanel, null> }
  | { type: 'closePanel' }
  | { type: 'setDrawer'; open: boolean };
export function shellLayoutReducer(state: ShellLayout, action: ShellLayoutAction): ShellLayout;
export function readInitialShellLayout(storage?: Pick<Storage, 'getItem'>): ShellLayout;
export function useShellLayout(): [ShellLayout, (action: ShellLayoutAction) => void]; // 变化时写回 localStorage

// use-shell-shortcuts.ts
export interface ShellShortcutHandlers {
  onCommandPalette?: () => void; onAgent?: () => void; onDetails?: () => void;
  onToggleSidebar?: () => void; onShortcutHelp?: () => void;
}
export function useShellShortcuts(handlers: ShellShortcutHandlers): void;

// app-shell.tsx
export interface AppShellProps {
  sidebar: ReactNode;               // 通常是 <Sidebar …/>
  topBar?: ReactNode;               // 通常是 <TopBar …/>
  children: ReactNode;              // 内容面内的主区
  rightPanel?: ReactNode;           // 当前要显示的右侧面板内容；null 表示关闭
  rightPanelLabel?: string;         // 右侧面板的可访问名称，例如“页面详情”“Agent”
  onCloseRightPanel?: () => void;
  layout: ShellLayout;
  dispatch: (action: ShellLayoutAction) => void;
  mobileNav?: ReactNode;            // <768px 时显示在底部
  navigationDisabled?: boolean;     // 为 true 时侧栏与底部导航 inert
}
export function AppShell(props: AppShellProps): JSX.Element;

// top-bar.tsx
export function TopBar(props: { title: ReactNode; status?: ReactNode; actions?: ReactNode; leading?: ReactNode }): JSX.Element;
```

**行为要求:**

1. `shellLayoutReducer`：`togglePanel` 打开一个面板时关闭另一个（同时只开一个）；对已打开的同一面板再次 `togglePanel` 则关闭；`setDrawer` 只影响 `mobileDrawerOpen`。
2. `readInitialShellLayout` 从 `dontskb:shell-sidebar-collapsed`（`'true'`/`'false'`）和 `dontskb:shell-right-panel`（只接受 `'details'`）恢复；存储不可用或值非法时用默认值（侧栏展开、无面板、抽屉关闭）。
3. `useShellShortcuts`：在 `window` 上监听 `keydown`；`metaKey || ctrlKey` 才处理；`event.isComposing || event.keyCode === 229` 时直接返回；匹配到快捷键时 `preventDefault()`；没有提供对应 handler 的快捷键不拦截（让浏览器/编辑器默认行为继续）。⌘K、⌘J、⌘\、⌘/ 无 Shift；详情栏为 ⌘⇧I（`event.shiftKey && event.key.toLowerCase() === 'i'`）。
4. `AppShell` 桌面布局（≥768px）：根节点 `bg-kb-shell p-2 gap-2 flex h-dvh`；侧栏 232px（折叠时宽 0 并 `inert`，内容面左侧出现展开按钮 `PanelLeft`，`aria-label="展开侧栏"`）；内容面 `bg-kb-surface rounded-kb-surface shadow-kb-surface flex-1 min-w-0 flex flex-col`，顶栏在内容面内部顶端；右侧面板 340px 同样是浮起白卡，带 `role="complementary"` 与 `aria-label={rightPanelLabel}`。
5. 768–1179px：右侧面板改为 `Sheet side="right"`（模态、带遮罩、Escape 关闭并调用 `onCloseRightPanel`）。≥1180px 并排时不是模态。
6. <768px：侧栏不占位，放进 `Sheet side="left"`（由 `layout.mobileDrawerOpen` 控制），打开时主区 `inert`；内容面去掉外边距和圆角铺满；`mobileNav` 固定在底部，高 58px，带 `env(safe-area-inset-bottom)`；右侧面板同 5 用 Sheet。
7. 断点判断用 `matchMedia`，组件内只订阅一次；测试环境中 `matchMedia` 不存在时按桌面宽屏处理。
8. 侧栏宽度、面板开合有 220ms 过渡；`prefers-reduced-motion: reduce` 时无过渡。
9. `TopBar`：高 46px、底部 1px `border-kb-line`、左右内边距 16px；`title` 区 `min-w-0 truncate`；`status` 紧跟标题，`text-[12px] text-kb-fg-faint`；`actions` 靠右，按钮间距 4px。

**测试要求（先写、先失败）:**

- `shell-layout-state.test.ts`：互斥面板、同面板二次切换关闭、抽屉不影响面板、初始值恢复与非法值回退、Agent 不被恢复。
- `app-shell.test.tsx`：
  - 渲染侧栏、内容与右侧面板；右侧面板有 `role="complementary"` 且名称正确。
  - ⌘J/⌘⇧I/⌘K/⌘\ 调用对应 handler；`isComposing: true` 时不调用；没有 handler 时不 `preventDefault`（用 `fireEvent.keyDown` 检查 `defaultPrevented`）；⌘I（无 Shift）不触发详情。
  - 折叠侧栏后出现“展开侧栏”按钮，点击后恢复。

- [ ] Step 1：写两个测试文件，运行 `cd apps/web && corepack pnpm exec vitest run tests/unit/features/shell`，确认失败。
- [ ] Step 2：实现四个文件。
- [ ] Step 3：重跑测试通过；`corepack pnpm --filter @dontskb/web check` 通过。
- [ ] Step 4：提交 `feat(web): 新增应用外壳布局与全局快捷键`。

---

### Task 2：侧栏、业务入口、账户菜单与知识库上下文

**Files:** Create `sidebar.tsx`、`area-nav.tsx`、`use-capture-inbox-count.ts`、`account-menu.tsx`、`knowledge-sidebar.tsx`；Modify `page-tree.tsx`、`sortable-page-tree.tsx`（外观）、`features/auth/logout-button.tsx`、`features/navigation/favorite-pages.tsx`（外观）；Test `tests/unit/features/shell/sidebar.test.tsx`、`tests/unit/features/shell/use-capture-inbox-count.test.tsx`。

**Interfaces（Produces）:**

```ts
// sidebar.tsx
export type ShellArea = 'knowledge' | 'captures' | 'agent' | 'settings';
export interface SidebarProps {
  active: ShellArea;
  onNavigate: (href: string) => void;     // 已经过离开保护的导航函数
  onOpenCommandPalette: () => void;
  onToggleCollapsed?: () => void;         // 桌面折叠；手机抽屉中不显示该按钮
  context?: ReactNode;                    // 分隔线以下的业务上下文
  account: ReactNode;                     // <AccountMenu …/>
}
export function Sidebar(props: SidebarProps): JSX.Element;

// area-nav.tsx
export function AreaNav(props: { active: ShellArea; onNavigate: (href: string) => void; inboxCount?: number }): JSX.Element;

// use-capture-inbox-count.ts
export function useCaptureInboxCount(api: CaptureApi | undefined): number | undefined; // 失败或加载中返回 undefined

// account-menu.tsx
export function AccountMenu(props: {
  displayName: string;
  onSettings: () => void; onOpenTrash: () => void; onOpenShortcuts: () => void;
}): JSX.Element; // 退出登录项内部复用 logout-button.tsx 导出的登出逻辑

// knowledge-sidebar.tsx —— 包装现有的 FavoritePages 与 PageTree/SortablePageTree，props 透传自 WorkspaceShell
export function KnowledgeSidebar(props: KnowledgeSidebarProps): JSX.Element;
```

`KnowledgeSidebarProps` 由 Codex 按 `WorkspaceShell` 当前传给页面树和收藏组件的 props 汇总定义（包含 `currentDocumentId`、`onOpenDocument`、`onCreatePage`、`createPageBusy`、`createPageError`、`onMoveDocument`、`api`、`workspaceId` 以及首页是否为当前页），不新增业务逻辑。

**行为要求:**

1. 侧栏自上而下（对照 `shell-editor.html` 左侧）：品牌行（“DontsKb” 700 字重 + 右侧 `PanelLeft` 折叠按钮 `aria-label="折叠侧栏"`）；搜索入口按钮（外观像输入框，`bg-white/60 rounded-kb-control`，文字“搜索或执行命令”，右侧 `Kbd` ⌘K；`aria-label="搜索或执行命令"`）；业务入口；1px 分隔线；`context`（可滚动区域，`overflow-y-auto`，独立滚动）；底部 `account`。
2. 业务入口：知识库 `/`、收集箱 `/captures`、Agent `/agent`（仅 `personalAgentEnabled()`）。每项 `h-8 px-2.5 rounded-[9px] gap-2 text-[13px]`，图标 16px；当前项 `bg-white/85 font-semibold shadow-[0_1px_2px_rgb(30_60_40/0.06)]` 并带 `aria-current="page"`；非当前项悬停 `bg-white/45`。收集箱计数显示在右侧 `text-[11.5px] text-kb-fg-muted`，`undefined` 或 0 时不显示；计数不超过 999，超过显示 `999+`。设置不再是业务入口。
3. 左键无修饰键点击时 `preventDefault` 并调用 `onNavigate`；带修饰键（新标签页）时保留浏览器默认行为。
4. `useCaptureInboxCount` 用 TanStack Query，key `['shell', 'capture-inbox-count']`，`staleTime` 30 秒，窗口重新获得焦点时刷新；收集箱页面创建/整理卡片后由子项目 4 负责失效该 key（本任务在 `capture-cache.ts` 已有的失效函数里顺带失效它即可，如果有这样的集中函数）。
5. 账户行：头像圆（`size-[22px] rounded-full bg-kb-primary text-kb-on-primary`，取名字首字）、名称、右侧 `Settings` 图标；整行是一个 `DropdownMenu` 触发器，`aria-label="账户与设置"`。菜单项：设置、回收站、键盘快捷键（显示 `⌘/`）、分隔线、退出登录（`tone="danger"`）。登出的确认、失败提示与当前 `logout-button.tsx` 行为一致。
6. 知识库上下文：顶部“首页”行（`House` 图标，`/` 为当前页时高亮）；“收藏”分组（标题 11.5px 次级色，无收藏时整组不显示；加载失败时显示灰色“收藏暂时无法加载 · 重试”，不用红色）；“页面”分组（标题右侧 `Plus` 按钮 `aria-label="新建页面"`）；页面树。
7. 页面树外观：行高 32px（触屏 44px）、每级缩进 18px、`rounded-[9px]`；父节点显示 `ChevronRight`（展开时旋转 90°）+ `Folder`/`FolderOpen`，叶子 `FileText`；当前页面只有一种高亮 `bg-white/85 font-semibold`，**去掉描边**；悬停 `bg-white/45`；行尾“更多”按钮只在悬停/聚焦/当前行时显示。拖放指示线用 `bg-kb-primary`。键盘、拖放、重命名、菜单功能与现在完全一致。
8. 全部颜色用 `kb-` 名称；暗色下侧栏文字 `text-kb-fg`，高亮 `bg-white/10`（暗色用 `[data-theme=dark]` 变体处理白色叠加）。

**测试要求:**

- `sidebar.test.tsx`：业务入口顺序与 `aria-current`；`personalAgentEnabled` 为 false 时没有 Agent（用 `vi.mock('../../../../src/app/capabilities')`）；收集箱计数显示/隐藏/`999+`；普通点击调用 `onNavigate`、⌘点击不调用；搜索入口调用 `onOpenCommandPalette`；账户菜单含四项且“退出登录”为危险样式；不存在名为“设置”的业务入口链接。
- `use-capture-inbox-count.test.tsx`：调用参数为 `{ unorganized: true, limit: 1 }`，返回 `total`；接口报错时返回 `undefined`。
- 现有页面树、收藏相关单测必须继续通过；若它们断言旧类名（如 `.page-tree-row-current` 的描边），改为断言 `aria-current` 或 `aria-selected`。

- [ ] Step 1：写测试并确认失败。
- [ ] Step 2：实现；把 `logout-button.tsx` 的登出流程提取为可复用的 hook 或函数（例如 `useLogout()`），旧组件改为调用它，直到 Task 3 移除旧组件。
- [ ] Step 3：`cd apps/web && corepack pnpm exec vitest run tests/unit/features/shell tests/unit/features/workspace tests/unit/features/navigation tests/unit/features/auth` 通过；`check` 通过。
- [ ] Step 4：提交 `feat(web): 新增纵向业务入口侧栏与账户菜单`。

---

### Task 3：把 WorkspaceShell 与 WorkspaceAppFrame 接入新外壳

**Files:** Modify `workspace-shell.tsx`、`workspace-app-frame.tsx`、`context-panel.tsx`（只改容器外观与关闭按钮）、`features/personal-agent/agent-center.tsx`（只改它对 `WorkspaceAppFrame` 的用法，若 props 变化）、`features/settings/settings-page.tsx`（同上）、`apps/web/src/main.tsx`（若需要调整样式入口）；Delete 旧外壳 CSS（见文件结构）；Test 迁移 `tests/unit/features/workspace/workspace-shell.test.tsx`、`workspace-primary-navigation.test.tsx`、`workspace-content.test.tsx`、`review-navigation.test.tsx`。

**行为要求:**

1. `WorkspaceShell` 渲染 `AppShell`：
   - `sidebar` = `Sidebar`（`active` 由 `contentLayout` 推出：`collection` → `captures`，`settings` → `settings`，其余 → `knowledge`），`context` 在知识库页面（home/document）为 `KnowledgeSidebar`，收集箱页为 `null`。
   - `onNavigate` 必须先 `await beforeWorkspaceNavigation?.()`，返回 false 时不导航——与现在的一级导航一致。
   - `topBar`：首页标题“首页”；收集箱标题“收集箱”（不再区分“整理工作台”）；文档页 `title` 为现有 `DocumentBreadcrumbs`（换成 kit 样式：父级 `text-kb-fg-muted`，当前页 `text-kb-fg font-medium`，分隔 `/`），`status` 为保存状态文字，`actions` 为现有的浏览/编辑切换（改用 `Segmented`，选项“浏览”“编辑”）、收藏、Agent（`IconButton` + `Tooltip` “Agent ⌘J”，仅启用时）、详情（`Info`，Tooltip “详情 ⌘⇧I”）、发布/页面操作（`WorkspacePageAction` 原样）、更多菜单（`DropdownMenu`，内容沿用现有更多菜单的项）。
   - 保存状态文字：已保存 → 灰色“已保存”；保存中 → 灰色“保存中…”；尚未同步 → 琥珀色 `Badge tone="warning"` “尚未同步”；冲突 → 琥珀色 Badge “冲突”且可点击（调用 `onSaveStatusClick`）；本地保存失败 → 红色 Badge “保存失败”并带“重试”文字按钮（调用 `onSaveStatusClick`）。`saveStatusDescription` 作为 Tooltip 内容。
   - 文档页的格式工具栏宿主（`editor-toolbar-host`）暂时放在顶栏下方、内容区顶部，外观只做最少调整（白底、下边框 `border-kb-line`），子项目 3 再处理。
   - `rightPanel`：`layout.rightPanel === 'details'` 时为现有 `ContextPanel`；`'agent'` 时为现有 `ContextAgentSidebar`（仅启用时）。原先控制它们开合的本地状态与 `workspace-panel-state.ts` 改用 `useShellLayout`；`activeContextTab` 等受控 props 继续工作。点击正文元信息里的“引用 / 反向链接”仍打开详情并切到对应标签。
   - `mobileNav` = Task 4 的 `MobileNav`（本任务先传 `undefined`，Task 4 接上）。
   - ⌘K 打开命令面板（本任务暂时打开现有 `SearchDialog`，Task 4 替换）；⌘/ 打开现有 `KeyboardShortcutsDialog`；⌘J、⌘⇧I 切换对应面板；⌘\ 折叠侧栏。删除 `workspace-shell.tsx` 中被这些替代的旧 `keydown` 监听（`openSearch`、`cycleRegions` 等）；如果旧的区域循环快捷键（F6 类）有测试覆盖，保留其行为并改为在 `AppShell` 的区域间循环。
   - 回收站对话框、撤销提示、快捷键对话框等仍由 `WorkspaceShell` 挂载。
2. `WorkspaceAppFrame` 改为：`embedded` 为 true 时原样返回 children；否则自己持有 `useShellLayout`，渲染 `AppShell`（`sidebar` = `Sidebar active={active} context={null}`，无 `topBar`，children 放进内容面）。设置页与 Agent 页的导航、`navigationDisabled` 行为不变。设置不再是业务入口，因此设置页 `active="settings"` 时业务入口都不高亮。
3. 删除旧外壳 CSS 后，检查编辑器、详情栏、收集箱、设置、Agent 页面在新外壳中没有错位或不可读（截图检查）；只服务旧外壳的类名同时从 TSX 中移除。
4. 文案“知识节点树”“工作台”“所有文章”“工作区首页”不再出现在外壳中。

**测试要求:**

- 迁移现有外壳单测：把基于旧类名（`.workspace-global-*`、`.page-tree` 抽屉等）的查询改为角色/名称（`navigation` “主导航”、`link` “收集箱”、`button` “搜索或执行命令”、`complementary` “页面详情”等）。原有断言的**行为**（离开保护阻止导航、抽屉焦点、详情标签切换、搜索参数）必须保留。
- 新增：文档页按 ⌘⇧I 打开详情、再按 ⌘J（启用 Agent 时）切换为 Agent 面板，详情关闭；`beforeWorkspaceNavigation` 返回 false 时点击“收集箱”不导航。

- [ ] Step 1：先迁移/新增测试，确认新增断言失败。
- [ ] Step 2：实现接入与删除旧 CSS。
- [ ] Step 3：`cd apps/web && corepack pnpm exec vitest run` 全量通过；`corepack pnpm --filter @dontskb/web check` 通过。
- [ ] Step 4：登录后截图首页、文章页（详情栏打开）、收集箱、设置，1280×800 浅色与暗色；对照 `shell-editor.html`，修正明显差异。
- [ ] Step 5：提交 `refactor(web)!: 工作区页面接入新外壳`，正文说明删除了哪些旧样式文件、迁移了哪些测试。

---

### Task 4：⌘K 命令面板与手机导航

**Files:** Create `command-palette.tsx`、`mobile-nav.tsx`；Modify `workspace-shell.tsx`、`workspace-app-frame.tsx`（接入）；Delete `features/search/search-dialog.tsx`、`search-dialog.css`（及只被它使用的辅助代码；`search-snippet.tsx` 若可复用则保留）；Test `tests/unit/features/shell/command-palette.test.tsx`、`tests/unit/features/shell/mobile-nav.test.tsx`；迁移原 `SearchDialog` 的单测到命令面板。

**Interfaces（Produces）:**

```ts
export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;                       // 受控；与 URL 参数 q 同步由调用方负责
  onQueryChange: (query: string) => void;
  workspaceId?: string;
  searchApi?: DocumentSearchApi; tagsApi?: DocumentTagsApi; documentApi?: DocumentApi;
  onOpenDocument: (documentId: string, blockId?: string) => void | Promise<void>;
  onOpenCapture?: (captureId: string) => void | Promise<void>;
  commands: ReadonlyArray<PaletteCommand>;
}
export interface PaletteCommand { id: string; label: string; group: '创建' | '前往' | '外观' | '帮助'; shortcut?: string; keywords?: string[]; run: () => void }
export function CommandPalette(props: CommandPaletteProps): JSX.Element;

export function MobileNav(props: { active: ShellArea | 'search'; onNavigate: (href: string) => void; onSearch: () => void }): JSX.Element;
```

**行为要求:**

1. 基于 kit `CommandDialog`（680px、距顶 12vh、磨砂）。输入框占位“搜索页面、卡片或命令”。输入框下方一行范围胶囊：全部 / 页面 / 卡片（`Segmented size="sm"`）；页面范围时右侧出现“筛选”按钮，打开 `Popover`，内含标签选择、页面范围（`PagePicker` 现有组件可暂用）、更新时间（不限 / 7 天内 / 30 天内）。**不显示**解释性长句（如“标签和页面范围仅筛选页面…”）。有生效筛选时按钮显示数量 Badge。
2. 结果分组：
   - 查询为空：“最近访问”（复用 `useDocumentNavigation` 的最近列表，最多 6 项）+ 命令组。
   - 查询非空：“页面”“卡片”（按范围）+ 匹配的命令。页面项显示路径（`hint`，在标题上方）、标题、命中片段（复用 `search-snippet.tsx` 的高亮，高亮色 `bg-kb-tint text-kb-tint-fg`），右侧小字说明命中位置（标题 / 正文 / 标签），不再显示“正文命中”这类字样以外的长说明。
   - 支持加载更多：列表底部出现“加载更多结果”项，选中即加载下一页（沿用现有分页逻辑）。
   - 搜索失败：列表中显示“搜索失败 · 重试”项；无结果：“没有找到相关内容”。
3. 命令（由 `WorkspaceShell` 提供）：创建 · 新建页面（⌘N 不注册，只显示无快捷键）、导入 Markdown；前往 · 首页、收集箱、Agent（启用时）、设置、回收站；外观 · 浅色、暗色、跟随系统（调用现有主题偏好写入，当前项后显示 `Check`）；帮助 · 键盘快捷键（⌘/）。所有“前往”命令走 `onNavigate`（含离开保护）。
4. 底部栏：“↑↓ 选择 · Enter 打开 · Esc 关闭”。关闭后焦点回到打开前的元素。
5. 中文输入法：组合输入期间按 Enter 不选择结果（cmdk 默认会选择，需在 `onKeyDown` 中拦截 `isComposing`）。
6. `MobileNav`：四项 知识库 / 收集箱 / Agent（启用时，否则三项）/ 搜索；图标 20px + 10.5px 文字；当前项 `text-kb-primary font-semibold`；搜索项打开命令面板；每项最小 44px；带 `aria-label="主导航"` 的 `nav`（桌面侧栏的业务入口也在 `nav aria-label="主导航"` 内，二者不会同时可见）。
7. 手机顶栏：`TopBar` 的 `leading` 为 `Menu` 图标按钮（`aria-label="打开侧栏"`，打开左抽屉）；文档页 actions 只保留保存状态、Agent（启用时）与“更多”，其余操作移入“更多”。

**测试要求:**

- `command-palette.test.tsx`：空查询显示最近访问与命令；输入后调用搜索 API 并分组展示；Enter 打开页面调用 `onOpenDocument`；组合输入时 Enter 不触发；切到“卡片”范围后选择调用 `onOpenCapture`；主题命令调用偏好写入；“前往收集箱”经过离开保护（通过传入的 `run` 断言）；无结果与失败状态文案；Esc 关闭后焦点回到触发元素。
- `mobile-nav.test.tsx`：Agent 关闭时三项；搜索项调用 `onSearch`；当前项 `aria-current`。
- 原 `SearchDialog` 单测中的行为（分页、筛选组合、最近访问、打开卡片）迁移到 `command-palette.test.tsx`，不能丢。

- [ ] Step 1：写/迁移测试并确认失败。
- [ ] Step 2：实现并接入；删除旧搜索浮层。
- [ ] Step 3：全量单测与 `check` 通过。
- [ ] Step 4：提交 `feat(web): 新增 ⌘K 命令面板与手机底部导航`。

---

### Task 5：新首页、E2E、旧测试清理与文档

**Files:** Modify `workspace-home.tsx`（重写）；Create `tests/e2e/redesign/shell.spec.ts`；Modify/Delete 旧 E2E（见下）；Modify `docs/user-guide.md`、`docs/architecture.md`（外壳与导航相关段落）、`docs/product.md`（导航一段）、规格第 4 节快捷键（已由 Claude 修订，核对即可）。

**首页行为要求（对照规格第 6 节）:**

1. 内容区最大宽 720px 居中，上边距 48px。
2. 问候标题：按本地时间“早上好 / 下午好 / 晚上好”，28px/650；下方一行次级文字为今天日期（如“11 月 8 日 星期日”）。
3. 操作行：`Button variant="primary"` “新建页面”（`Plus`）、`Button` “导入 Markdown”（`Upload`）。新建沿用 `onCreatePage(null)`、忙碌态与错误提示；导入沿用现有导入对话框。
4. 收集箱提示：未整理数 > 0 时显示一张 `rounded-kb-card border border-kb-line` 卡片：“收集箱里有 N 条待整理”+ 右侧“去整理”文字按钮（导航到 `/captures`）；为 0 或未知时不显示。
5. “继续写”：最近访问页面（沿用现有 `navigation.recent` 过滤，最多 8 项），单列列表，每行：`FileText` 图标、标题（13.5px/500）、路径（12px 次级色，在标题右侧或下方）、右侧相对更新时间（“3 分钟前”“昨天”“11 月 2 日”）。整行可点击打开页面。没有最近访问时显示空状态：“还没有页面”+ 新建按钮。
6. 删除：欢迎大卡、英文装饰标题、首页右上角新建图标、“工作区页面”重复列表（如果它只是页面树的重复）。
7. 加载中用 3 行骨架（`bg-kb-subtle rounded`），不显示“0”。

**E2E `shell.spec.ts`（登录后运行，凭据读 `DONTSKB_TEST_PASSWORD`；没有该变量时 `test.skip`）:**

1. 1280×800 首页：侧栏宽 232±1px；业务入口“知识库”`aria-current="page"`；没有“设置”业务入口；截图 `shell-home-light.png`、切暗色截图 `shell-home-dark.png`。
2. 打开一篇文章：⌘⇧I 打开“页面详情”面板（`complementary`，宽 340±1px），⌘J（Agent 启用时）切换；Escape 不影响并排面板；截图 `shell-document-details.png`。
3. ⌘K 打开命令面板，输入页面标题的前两个字，Enter 打开该页面；再次 ⌘K，输入“设置”，Enter 进入设置页；截图 `shell-command.png`。
4. ⌘\ 折叠侧栏，内容面左侧出现“展开侧栏”，点击恢复。
5. 1000×800：⌘⇧I 打开详情为模态覆盖，Escape 关闭且焦点回到详情按钮。
6. 375×812：底部导航可见；“打开侧栏”打开抽屉，主区 `inert`，Tab 循环不离开抽屉，Escape 关闭并把焦点还给“打开侧栏”；页面无横向滚动；截图 `shell-mobile-home.png`、`shell-mobile-drawer.png`。
7. 减少动态效果：侧栏折叠无过渡（`transition-duration` 为 `0s`）。

截图保存在 `REDESIGN_SHOTS_DIR`（默认 `test-results/redesign`）。

**旧 E2E 处理:**

逐个检查以下文件：`sidebar-layout.spec.ts`、`navigation-fidelity.spec.ts`、`soft-glass-surfaces.spec.ts`、`workspace-motion.spec.ts`、`workspace-drawer-focus.spec.ts`、`outline-layout.spec.ts`、`editor-controls-layout.spec.ts`、`departure-fixture.spec.ts`、`document-review-fidelity.spec.ts`、`editor-structure-fidelity.spec.ts`、`image-settings-boundary.spec.ts`、`header-syntax-layout.spec.ts`，以及它们使用的 `tests/e2e/fixtures/*`。

- 只断言旧外壳尺寸、旧类名、旧磨砂样式的用例：删除（整个文件都是这类时删除文件）。
- 行为用例（抽屉焦点与 inert、离开保护、搜索嵌套抽屉、44px 触控、200% 文字下菜单不出界、大纲定位等）：改用新选择器继续保留。
- 夹具页面若渲染旧外壳，更新为渲染新外壳；夹具不连接日常数据库。
- 在提交说明里列出删除的文件和用例名、迁移的用例名。

运行：`cd apps/web && E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://localhost:5174 corepack pnpm exec playwright test` 全部通过（无法在本环境运行的用例保持原有 skip 条件）。

- [ ] Step 1：写首页单测（问候、收集箱提示显隐、继续写列表与空状态、加载骨架）并确认失败；实现首页。
- [ ] Step 2：写 `shell.spec.ts` 并运行通过。
- [ ] Step 3：处理旧 E2E 与夹具，全量 E2E 通过。
- [ ] Step 4：更新文档（用户指南中的导航描述、快捷键表；架构文档的外壳模块说明；产品共识中的导航一段与新结构一致）。
- [ ] Step 5：全量验证：`corepack pnpm --filter @dontskb/web check`、`corepack pnpm --filter @dontskb/web test`、`corepack pnpm --filter @dontskb/web build:bundle`、`git diff --check`。
- [ ] Step 6：提交 `feat(web): 重写首页并完成外壳端到端验证`。

---

## 子项目验收（由 Claude 执行）

1. 改动范围检查：不触及禁止路径；新代码无 `@phosphor-icons/react`、无旧 `@dontskb/ui/*` 非 kit 引用（`grep` 新增文件）。
2. 重跑 Task 5 Step 5 的命令与全部 E2E。
3. 亲自登录截图：首页、文章（详情打开）、命令面板、收集箱、设置，1280 浅色/暗色、375；与 `shell-layout.html`、`shell-editor.html` 对比。
4. 手动核对：在文章中输入未保存内容后点击“收集箱”，离开保护生效；中文输入法组合中按 ⌘K 不打开面板（自动化模拟 `isComposing`）。
5. 报告写入 `docs/superpowers/reports/2026-11-08-redesign-02-shell.md`。
