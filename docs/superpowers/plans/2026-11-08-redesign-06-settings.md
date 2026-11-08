# 重写子项目 6：设置与博客管理 实施计划

> 合并后说明：本计划的 notes 草稿已在 03-07 归入[设计系统](../../design/design-system.md)与[用户指南](../../user-guide.md)，原草稿文件已删除。下文保留历史实施步骤与并行边界。

> **For agentic workers:** 本计划由 Codex CLI 按任务逐个执行，执行规则见 [docs/redesign/tasks/README.md](../../redesign/tasks/README.md)。**本子项目在并行工作树中执行**，路径、分支、端口见 README 的“并行工作树”一节。步骤使用复选框（`- [ ]`）跟踪。

**Goal:** 设置页改为覆盖整个内容区的分类页：左侧 190px 分类（通用、Agent、数据管理、连接与授权、博客、设备与会话、回收站、快捷键），右侧最大 640px 的分组卡片；回收站与快捷键成为设置分类；博客管理换成新设计系统。

**Architecture:** 数据与保存逻辑全部保留：`account-preferences.ts` 与三个偏好 hook、`device-sessions.tsx` 的查询与撤销、Agent 设置三个面板的写入与意图持久化、`blog-api.ts`/`publish-flow.ts`/`publication-storage.ts`/`preview-frame.tsx`、`trash-api.ts`。新增通用的 `SettingsGroup`/`SettingsRow` 布局组件。回收站对话框与快捷键对话框抽出可复用的内容组件，对话框本身暂时保留（文档页外壳仍在使用，合并后由 Claude 的接线任务替换为跳转）。

**Tech Stack:** `@dontskb/ui/kit/*`、Tailwind `kb-` 名称、lucide-react、TanStack Router/Query、Vitest + Testing Library、Playwright。

## Global Constraints

- 规格：[前端界面重写设计](../specs/2026-11-08-frontend-redesign-design.md) 第 3、9 节；视觉基准：[agent-settings.html](../../redesign/mockups/agent-settings.html)（下半部分“设置”）、[design-system.html](../../redesign/mockups/design-system.html)；组件与 token 用法见 [设计系统说明](../../design/design-system.md)。可用的颜色类：`bg-kb-surface`、`bg-kb-subtle`、`bg-kb-tint`、`text-kb-tint-fg`、`bg-kb-primary`、`text-kb-on-primary`、`text-kb-fg`、`text-kb-fg-muted`、`text-kb-fg-faint`、`border-kb-line`、`text-kb-danger`、`bg-kb-danger-tint`、`text-kb-warning`、`bg-kb-warning-tint`、`text-kb-success`、`bg-kb-success-tint`；CSS 变量同名 `--kb-*`。
- **并行边界**：本子项目与子项目 3（编辑页）、子项目 4（收集箱）同时进行。只允许改动 `apps/web/src/features/settings/**`、`features/blog/**` 中**除** `publish-dialog.tsx`、`publish-dialog.css`、`publication-result.tsx`、`publication-summary.tsx`、`blog-metadata.ts` 以外的文件、`features/trash/trash-dialog.tsx`、`trash-dialog.css`（只做抽取，见 Task 3）、`features/trash/trash-browser.tsx`（新）、`features/imports/import-dialog.tsx`、`features/personal-agent/agent-settings-page.tsx`、`agent-settings-surface.tsx`、`memory-settings.tsx`、`connection-settings.tsx`、`capture-permissions.tsx`、`apps/web/src/ui/keyboard-shortcuts.tsx`、`features/workspace/workspace-app-frame.tsx`、`apps/web/src/app/app.tsx` 中 `/settings` 路由相关代码，以及 `apps/web/tests/**` 中对应测试。**不得**改 `features/workspace/workspace-shell.tsx`、`features/shell/**`、`features/editor/**`、`features/documents/**`、`features/captures/**`、`features/exports/**`、`features/trash/current-document-trash-action.tsx`、`docs/design/design-system.md`、`docs/user-guide.md`（文档改动写进 `docs/redesign/settings-notes.md`，合并时由 Claude 并入）。
- 新代码只用 `@dontskb/ui/kit/*`；本子项目改到的文件里 `@phosphor-icons/react` 全部换成 `lucide-react`；kit 有对应物的旧组件（`apps/web/src/ui/` 的 `button`、`input`、`checkbox`、`select`、`textarea`、`dialog`、`tabs`、`popover`、`menu`、`segmented-control`，以及 `@dontskb/ui/{button,input,select,textarea,dialog}` 非 kit 入口）换成 kit。没有对应物的（`confirm-action`、`empty-state`、`loading-placeholder`、`inline-notice`、`field`、`notifications`、`toast-notice`）可以继续用。
- 图标映射：通用 `SlidersHorizontal`、Agent `Sparkles`、数据管理 `Database`、连接与授权 `Plug`、博客 `Globe`、设备与会话 `MonitorSmartphone`、回收站 `Trash2`、快捷键 `Keyboard`、返回 `X`、浅色 `Sun`、暗色 `Moon`、跟随系统 `Monitor`、导入 `Upload`、导出 `Download`、撤销设备 `LogOut`。
- 必须保留的行为（逐条有测试）：外观偏好即时保存、保存状态与重试、账号偏好未就绪时禁用；博客站点草稿的 `useBlocker` 未保存保护（含切换设置分类时）、重新读取前确认、发布结果未知的恢复、撤回确认；博客设置首次访问后保持挂载（离开博客分类后保护仍生效）；Agent 记忆与连接的写入意图持久化；设备撤销确认；回收站恢复（页面与收集两类）与焦点处理；快捷键对话框的焦点返回与输入法安全的 Escape；设置路由的 `returnTo` 校验。
- 中文输入法：分类下拉、所有输入框与对话框在组合期间不响应 Escape/Enter 快捷动作。
- 只展示真实能力：没有后端支持的条目不实现（如“打开应用时回到上次的页面”、AI 模型/服务商配置、网页会话列表）。
- 不改 Java 后端、`packages/api-client` 生成文件、`packages/editor`、`apps/blog`、`.env`。**不改测试账号的账号级偏好**（主题、阅读宽度、字体）：截图前后若需切换，测试结束时恢复原值；E2E 不点击偏好按钮写入账号，偏好行为用单测覆盖。
- 删除只断言旧类名或旧像素的测试；行为测试迁移到角色与名称选择器。

## 范围边界

| 本子项目做 | 留给后续（合并后由 Claude 的接线任务完成） |
| --- | --- |
| 8 个设置分类与新布局 | 文档页外壳（`workspace-shell.tsx`）里账户菜单的“回收站”“键盘快捷键”与 ⌘/ 改为跳转设置分类，删除外壳中的对话框挂载 |
| `WorkspaceAppFrame` 中回收站、快捷键入口改为跳转设置分类 | `TrashDialog`、`KeyboardShortcutsDialog` 删除（接线完成后） |
| 导入对话框换肤 | 导出对话框换肤（子项目 3 正在改 `export-dialog.tsx`） |
| 博客管理（站点资料、文章管理、标签管理）换肤 | 发布对话框（属于编辑页） |
| Agent 设置面板换肤与分类调整 | — |

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `features/settings/settings-layout.tsx`（新） | `SettingsGroup`、`SettingsRow`、`SettingsSectionHeader` 布局组件 |
| `features/settings/settings-categories.ts`（新） | 分类定义（slug、标题、说明、图标、可见条件）与旧链接映射 |
| `features/settings/settings-page.tsx` | 新布局：顶栏、分类导航、内容区 |
| `features/settings/settings-navigation.tsx` | 190px 分类导航与 ≤840px 顶部下拉 |
| `features/settings/settings-search.ts` | 新 slug 与旧链接兼容 |
| `features/settings/settings-preferences.tsx`、`mobile-update.tsx` | 通用分类 |
| `features/settings/data-settings.tsx`（新） | 数据管理分类（导入、导出入口） |
| `features/settings/device-sessions.tsx` | 设备与会话分类 |
| `features/settings/connections-settings.tsx`（新） | 连接与授权分类（服务连接 + 收集授权） |
| `features/settings/trash-settings.tsx`（新）、`features/trash/trash-browser.tsx`（新） | 回收站分类；从 `trash-dialog.tsx` 抽出的内容组件 |
| `features/settings/shortcuts-settings.tsx`（新） | 快捷键分类；`ui/keyboard-shortcuts.tsx` 导出 `shortcutGroups` |
| `features/personal-agent/agent-settings-page.tsx` 等 | Agent 分类只含长期记忆；面板换肤 |
| `features/blog/blog-settings.tsx`、`blog-settings-posts.tsx`、`blog-site-fields.tsx`、`blog-tag-manager.tsx` | 博客分类换肤 |
| `features/settings/settings-page.css`、`features/blog/blog-management.css` | 被取代后删除 |
| `tests/e2e/redesign/settings.spec.ts`（新） | 设置 E2E 与截图 |

---

### Task 1：设置框架与通用分类

**Files:** Create `settings/settings-layout.tsx`、`settings/settings-categories.ts`；Modify `settings/settings-page.tsx`、`settings/settings-navigation.tsx`、`settings/settings-search.ts`、`settings/settings-preferences.tsx`、`settings/mobile-update.tsx`、`app/app.tsx`（`/settings` 路由）、`features/personal-agent/agent-center.tsx` **只在** `agentSettingsHref` 签名变化时改调用（优先保持签名不变）；Test 迁移 `settings-agent-integration.test.tsx`、`settings-search.test.ts`、`mobile-update.test.tsx`，新建 `settings-layout.test.tsx`、`settings-categories.test.ts`、`settings-preferences.test.tsx`（若不存在）。

**行为要求:**

1. `settings-categories.ts`：
   ```ts
   export type SettingsSlug = 'general' | 'agent' | 'data' | 'connections' | 'blog' | 'devices' | 'trash' | 'shortcuts';
   export interface SettingsCategory { slug: SettingsSlug; label: string; description: string; icon: LucideIcon; visible: () => boolean }
   export const settingsCategories: readonly SettingsCategory[];
   ```
   顺序与标签：通用、Agent、数据管理、连接与授权、博客、设备与会话、回收站、快捷键。说明（一句，显示在分类标题下）：通用“外观偏好会自动保存，并在你的其他设备上恢复。”；Agent“管理 Agent 的长期记忆。”；数据管理“导入或导出 Markdown 与附件。导出不包含服务器完整备份。”；连接与授权“管理 Agent 可以使用的服务连接，以及哪些对话可以写入收集箱。”；博客“编辑公开站点资料，管理已发布的文章与标签。”；设备与会话“查看并撤销已登录的 CLI 与浏览器扩展。”；回收站“恢复移入回收站的页面与收集卡片。”；快捷键“常用的键盘操作。”。Agent 与连接与授权在 `personalAgentEnabled()` 为 false 时不可见。
2. `settings-search.ts`：`section` 接受上述 8 个 slug；旧链接兼容：`section=agent&tab=connections` → `connections`，`section=agent&tab=permissions` → `connections`（并定位到收集授权分组），`section=agent&tab=memory` → `agent`；**旧的 `section=devices` 原本指“连接与授权”（设备列表），现在 `devices` 就是“设备与会话”，内容相同，无需映射**。不可见分类回落到 `general`。`agentSettingsHref` 保持签名，输出新 slug。`returnTo` 校验不变。
3. 页面布局（`settings-page.tsx`，放在 `WorkspaceAppFrame active="settings"` 内，占满内容面）：
   - 顶栏 46px：左“设置”（字重 600），右 `X`“返回”（链接到 `returnTo`，缺省 `/`；Escape 不触发返回）。删除旧的面包屑与品牌文字。
   - 下方左右两栏：左侧分类导航 190px（`border-r border-kb-line px-2.5 py-4.5`，项 32px、`rounded-[9px]`、左图标 16px；当前项 `bg-kb-tint text-kb-tint-fg font-medium`，`aria-current="page"`）；右侧内容区 `px-8 py-5.5`，最大宽度 640px，独立滚动。
   - 内容区顶部：分类标题 18px/600 + 说明 12.5px `text-kb-fg-muted`，下边距 16px。
   - ≤840px：分类导航改为内容区顶部的 kit `Select`（名称“设置分类”），选项含图标；输入法组合中不响应 Escape。
   - 切换分类仍通过路由导航（`onSectionChange`），沿用现有“路由确认后才切换”的行为。
4. `settings-layout.tsx`：
   ```tsx
   export function SettingsGroup(props: { title?: string; children: ReactNode }): JSX.Element; // border border-kb-line rounded-[14px] mb-3.5；title 为 12px text-kb-fg-muted 的组标题（在卡片上方）
   export function SettingsRow(props: { label: string; description?: string; control?: ReactNode; children?: ReactNode; htmlFor?: string }): JSX.Element; // flex items-center justify-between px-3.5 py-2.75 border-b border-kb-line last:border-b-0；label 13px，description 11.5px text-kb-fg-faint；children 在行下方展开（用于表单）
   ```
5. 通用分类（`settings-preferences.tsx`）：一个分组三行：主题（kit `Segmented`：浅色/暗色/跟随系统，带图标）、正文字体（无衬线/衬线）、正文宽度（标准/宽，仅现有两档；不新增“窄”）。删除旧的预览卡。保存状态显示在分组下方一行 12px：保存中…/已保存/保存失败 · 重试（现有逻辑）。账号偏好未就绪时三个控件禁用并显示“正在读取账号偏好…”。手机原生环境下额外一个分组“应用更新”（`mobile-update.tsx` 换肤为 `SettingsRow`）。

**测试要求:**

- 分类：8 个分类按顺序出现（Agent 启用时）；Agent 关闭时 Agent 与连接与授权不出现，访问 `?section=agent` 回落到通用。
- 旧链接映射：`section=agent&tab=connections` 显示连接与授权；`tab=memory` 显示 Agent。
- 布局：当前分类 `aria-current="page"`；840px 以下出现 `combobox` “设置分类”，选择后调用 `onSectionChange`；路由未确认前不切换内容（迁移原断言）。
- 通用：点击“暗色”调用 `account.update({ theme: 'dark' })`（模拟 store，不触网）；保存失败显示“重试”且点击重试；未就绪时禁用。

- [ ] Step 1：测试先行，确认失败。
- [ ] Step 2：实现。
- [ ] Step 3：`cd apps/web && corepack pnpm exec vitest run` 全量通过；`corepack pnpm --filter @dontskb/web check` 通过。
- [ ] Step 4：登录截图通用分类 1280×800 浅色、暗色（暗色用 `document.documentElement.dataset.theme = 'dark'` 临时切换，不写账号），375 浅色；与 `agent-settings.html` 设置部分对比。
- [ ] Step 5：提交 `feat(web)!: 设置页改为八个分类的新布局`，正文写 `BREAKING CHANGE: 设置分类 slug 调整，旧链接自动映射`。

---

### Task 2：Agent、连接与授权、设备与会话

**Files:** Create `settings/connections-settings.tsx`；Modify `personal-agent/agent-settings-page.tsx`、`agent-settings-surface.tsx`、`memory-settings.tsx`、`connection-settings.tsx`、`capture-permissions.tsx`、`settings/device-sessions.tsx`、`settings/settings-page.tsx`；Test 迁移 `personal-settings.test.tsx`、`agent-shell-consistency.test.tsx`（只在选择器受影响时）、`device-sessions.test.tsx`、`settings-agent-integration.test.tsx`。

**行为要求:**

1. Agent 分类只含“长期记忆”：`memory-settings.tsx` 用 `SettingsGroup`/`SettingsRow`：第一行“长期记忆”+ kit `Switch`；记忆列表为分组内的行（文本 + 右侧“纠正”文字按钮），纠正时行下展开 kit `Textarea` 与“确认保存记忆”“取消纠正”。删除 Agent 分类内的标签页（个人记忆/服务连接/收集授权）。
2. 连接与授权分类（`connections-settings.tsx`）：两个分组。“服务连接”：`connection-settings.tsx` 换肤，每个连接一行（名称、状态 `Badge`、右侧“检测”“撤销”），展开后为工具授权列表（kit `Checkbox`）；“新建连接”表单在分组底部展开。“收集授权”：`capture-permissions.tsx` 换肤，原对话选择 `Select` 移到该分组标题行右侧。写入与意图持久化逻辑不变。`agent-settings-surface.tsx` 的 `presentation="page"` 改为渲染 `SettingsGroup`；对话框形态（若仍被 Agent 页使用）改用 kit `Dialog`。
3. 设备与会话分类（`device-sessions.tsx`）：一个分组，每个设备一行：图标（CLI `Terminal`，扩展 `Puzzle`，其他 `Monitor`）、名称、最近使用时间（12px `text-kb-fg-faint`）、右侧“撤销”（`LogOut`，次要危险样式，经 `confirm-action` 确认）。分页“加载更多”在分组下方。空状态一句“还没有登录过的 CLI 或浏览器扩展。”
4. 输入法：记忆纠正、新建连接表单输入在组合中 Enter 不提交。

**测试要求:** 迁移现有 personal-settings、device-sessions 全部行为断言；新增：Agent 分类中不存在 `tab` “服务连接”；连接与授权分类中出现 `region`/`group` “服务连接”与“收集授权”；设备撤销需确认且确认后调用 revoke。

- [ ] Step 1：测试先行，确认失败。
- [ ] Step 2：实现。
- [ ] Step 3：全量单测、`check` 通过。
- [ ] Step 4：截图三个分类（1280 浅色）；Agent 本地关闭时，用单测快照之外的方式截图：临时在开发服务器以现有开关启用（若开关只读则跳过 Agent 与连接截图，并在回复中说明）。
- [ ] Step 5：提交 `feat(web): 重排 Agent、连接与设备设置`。

---

### Task 3：数据管理、回收站与快捷键分类

**Files:** Create `settings/data-settings.tsx`、`settings/trash-settings.tsx`、`settings/shortcuts-settings.tsx`、`trash/trash-browser.tsx`；Modify `trash/trash-dialog.tsx`（改为包裹 `TrashBrowser`，对外 props 不变）、`trash/trash-dialog.css`（只移走被 `TrashBrowser` 取代的规则）、`ui/keyboard-shortcuts.tsx`（导出 `shortcutGroups`，对话框换用 kit `Dialog`，行为不变）、`imports/import-dialog.tsx`（换肤）、`workspace/workspace-app-frame.tsx`、`settings/settings-page.tsx`；Test 迁移 `trash-dialog.test.tsx`、`keyboard-shortcuts.test.tsx`、`import-dialog.test.tsx`，新建 `trash-settings.test.tsx`、`shortcuts-settings.test.tsx`、`data-settings.test.tsx`。

**行为要求:**

1. 数据管理：分组“导入”一行（“导入 Markdown 文件、目录或 DontsKb 导出包，提交前先预览。”，右侧“导入…”按钮 `Upload` 打开 `ImportDialog`）；分组“导出”一行（右侧“导出…” `Download` 打开现有 `ExportDialog`，**不改 `export-dialog.tsx`**）；导出成功提示沿用现有文案（kit toaster）。`ImportDialog` 改用 kit `Dialog`、`Button`，行为与 17 个单测不变。
2. `TrashBrowser`：从 `trash-dialog.tsx` 抽出列表、“页面/收集”切换（kit `Segmented`）、恢复动作与空状态，`props: { api?: TrashApi; captureApi?: CaptureTrashApi; onRestored?: (item) => void }`。`TrashDialog` 内部改为 `<TrashBrowser>` 包在原对话框外框里（外框不换，合并后删除），11 个单测通过。回收站分类渲染 `TrashBrowser`：每项一行（`FileText`/收集种类图标、标题、移入时间、右侧“恢复”）。
3. 快捷键分类：按 `shortcutGroups` 渲染分组（写作、块操作、导航），每行左侧说明、右侧 kit `Kbd` 组合；在 Mac 显示 ⌘、其他平台显示 Ctrl。`KeyboardShortcutsDialog` 换用 kit `Dialog` 并复用同一渲染组件，焦点返回与输入法安全的 Escape 不变。快捷键数据补齐子项目 2/3 新增的条目：⌘K 命令面板、⌘J Agent 面板（仅启用时）、⌘⇧I 详情、⌘\ 折叠侧栏、⌘/ 快捷键、⌘F 查找替换、选中文字出现格式工具条（说明行，无按键）、行首 / 插入。
4. `WorkspaceAppFrame`（设置页、Agent 页使用）：账户菜单“回收站”“键盘快捷键”、命令面板的 `trash`、`shortcuts` 命令与 ⌘/ 改为导航到 `/settings?section=trash` / `?section=shortcuts`（带 `returnTo` 为当前路径，设置页内导航不改 `returnTo`）；删除该文件中的 `TrashDialog`、`KeyboardShortcutsDialog` 挂载与相关状态。**`workspace-shell.tsx` 不改**（文档页外壳暂时仍弹对话框）。

**测试要求:**

- 回收站分类：列出页面与收集两类，恢复后条目消失并调用 `onRestored`；`TrashDialog` 原有 11 个断言通过（含反向 Tab 焦点）。
- 快捷键：分类与对话框都显示新增条目；Agent 关闭时不显示 ⌘J；平台为 Windows 时显示 Ctrl。
- `WorkspaceAppFrame`：账户菜单点“回收站”导航到 `section=trash`，页面上不出现 `dialog` “回收站”；⌘/ 导航到 `section=shortcuts`；输入法组合中 ⌘/ 不触发。
- 数据管理：两个按钮分别打开导入、导出对话框。

- [ ] Step 1：测试先行，确认失败。
- [ ] Step 2：实现。
- [ ] Step 3：全量单测、`check` 通过。
- [ ] Step 4：截图数据管理、回收站（用测试账号已有的回收站内容；**不要恢复任何不是本任务创建的条目**）、快捷键分类（1280 浅色），快捷键对话框一张。
- [ ] Step 5：提交 `feat(web): 回收站与快捷键并入设置分类`。

---

### Task 4：博客管理换肤、E2E 与清理

**Files:** Modify `blog/blog-settings.tsx`、`blog/blog-settings-posts.tsx`、`blog/blog-site-fields.tsx`、`blog/blog-tag-manager.tsx`、`blog/blog-management.css`（被取代后删除）、`settings/settings-page.css`（删除）、`tests/e2e/support/settings-navigation.ts`（改为角色选择器，或无人使用则删除）；Create `tests/e2e/redesign/settings.spec.ts`、`docs/redesign/settings-notes.md`；Test 迁移 `blog-settings.test.tsx`、`blog-tag-manager.test.tsx`，`tests/e2e/workspace-drawer-focus.spec.ts` 中设置页相关断言（只针对 `WorkspaceAppFrame` 的部分）。

**行为要求:**

1. 博客分类：顶部 kit `Tabs`（underline）：站点资料、文章管理、标签管理；`busy`/`unknown`/`tagBusy` 时禁用切换（现状）。
2. 站点资料：三步向导（基本信息 → 关于 → 预览）改为分组卡片中的表单，顶部一行步骤指示（`1 基本信息 · 2 关于 · 3 预览`，当前步 `text-kb-fg font-medium`，其余 `text-kb-fg-faint`）；字段用 kit `Input`/`Textarea`，标签在上方 12px；底部操作区右对齐：“重新读取”（有修改时确认）、“保存草稿”（需有修改）、“保存草稿并预览”/“确认发布站点资料”（按步骤）。有未保存修改时操作区左侧显示琥珀色“有未保存的修改”（文字 + `text-kb-warning`）。预览步骤的 iframe 外框 `border-kb-line rounded-[14px]`。
3. 文章管理：筛选行（kit `Input` 搜索 + `Select` 状态），文章为分组内的行：标题、发布时间、状态 `Badge`（已发布/已撤回等现有状态）、右侧“打开公开页面”（`ExternalLink`）、“打开源页面”（`FileText`）、“撤回”（经确认）。空状态与加载保留。
4. 标签管理：标签行（名称、文章数、右侧“编辑”“删除”），编辑对话框改用 kit `Dialog`；行为与 8 个单测不变。
5. 博客设置首次访问后保持挂载并在离开博客分类后保留 `useBlocker` 保护（现状），切换分类时有未保存修改会弹出确认。
6. 删除 `settings-page.css`、`blog-management.css` 与 TSX 中只服务它们的类名；`grep -rn "settings-card\|blog-management" apps/web/src` 无残留（`publish-dialog*` 除外）。
7. `settings.spec.ts`（登录真实后端，沿用 `tests/e2e/redesign/shell.spec.ts` 的登录与 `restoreAuth`；无 `DONTSKB_TEST_PASSWORD` 时跳过；关闭 trace/截图/视频；`E2E_BASE_URL` 来自环境变量）：
   - 从账户菜单“设置”进入，默认通用分类，8 个分类可见（或按 Agent 开关可见的子集）。
   - 依次点击每个分类，URL `section` 对应变化，标题正确。
   - 账户菜单“回收站”从设置页进入回收站分类（`WorkspaceAppFrame` 路径）。
   - 博客站点资料：修改一个字段后点击“通用”，出现未保存确认；取消后仍停在博客；**不保存、不发布**，最后点“重新读取”放弃修改。
   - 375px：分类为顶部下拉，可切换。
   - “返回”回到进入设置前的页面。
   - 截图：`settings-general.png`、`settings-general-dark.png`（只改 `data-theme`）、`settings-blog.png`、`settings-devices.png`、`settings-trash.png`、`settings-shortcuts.png`、`settings-mobile.png`。
   - **不点击任何会写账号偏好的控件**。
8. `docs/redesign/settings-notes.md`：需要并入 `design-system.md`（设置页布局、`SettingsGroup`/`SettingsRow` 规则）与 `user-guide.md`（设置分类说明、回收站与快捷键位置）的文字草稿。

**测试要求:** 博客设置 17 个、标签管理 8 个行为断言迁移后通过；新增：未保存修改时切换分类被拦截（模拟 `useBlocker`）。

- [ ] Step 1：测试先行（单测与 `settings.spec.ts`），确认失败。
- [ ] Step 2：实现，删除旧 CSS。
- [ ] Step 3：全量单测、`check`、`build:bundle` 通过；`DONTSKB_TEST_PASSWORD` 下 `tests/e2e/redesign/settings.spec.ts` 与 `shell.spec.ts` 通过；`E2E_LAYOUT_FIXTURE=true` 全量 E2E 通过（既有 flaky：`page-creation-layout.spec.ts:78`、`empty-editor-hint-layout.spec.ts:54`，单独重跑通过即可，在回复中写明）。
- [ ] Step 4：核对截图与 `agent-settings.html`，修正明显差异。
- [ ] Step 5：提交 `feat(web): 重绘博客管理并补齐设置端到端验证`。

---

## 子项目验收（由 Claude 执行）

1. 改动范围：只在并行边界允许的路径内；本子项目改过的文件中无 `@phosphor-icons/react`。
2. 重跑 Task 4 Step 3 的全部命令。
3. 亲自登录截图 8 个分类（1280 浅色/暗色、375），对照 `agent-settings.html`。
4. 手动核对：博客未保存修改时切换分类被拦截；旧链接 `?section=agent&tab=connections` 正确映射；设置页的回收站与快捷键入口不再弹窗。
5. 合并：`redesign-settings` 合入 `redesign`；并入 `settings-notes.md` 后删除该文件。
6. 接线任务（Claude 写，合并后在 `redesign` 上执行）：文档页外壳的回收站/快捷键入口改为跳转设置分类并删除两个对话框；导出对话框换肤。
7. 报告写入 `docs/superpowers/reports/2026-11-08-redesign-06-settings.md`。
