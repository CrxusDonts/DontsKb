# BeUI 通用组件复用实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用 BeUI Tooltip、Toast Stack、Combobox 与 Context Menu 的源码和交互替代对应重复实现。

**Architecture:** 上游源码存放公共包的 `src/beui/`，薄适配保持当前子路径导出。普通通知 store、标题截断、页面命令与撤销回执仍由现有业务持有。

**Tech Stack:** 沿用总计划固定的 React/TypeScript/Tailwind/Motion/Floating UI；测试在 Web 的 Vitest 与真实组件 Vite 夹具运行。

**Spec:** [设计第 3 节](../specs/2026-10-07-beui-reuse-agent-ui-design.md)；先读[总计划](2026-10-07-beui-reuse-agent-ui.md)。

## Global Constraints

继承总计划全部约束。上游源码通过官方页面/registry获取，逐文件记 URL、日期、SHA-256、MIT 与适配差异；现有临时审阅目录不能冒充已登记来源。图标使用 Phosphor，定位复用当前 Floating UI；不导入演示计时器、远程 favicon、第二套主题或重复 helper。

架构整改后的服务器过滤/分页、标签候选成功查询、PageCreation intent 与独立 draft session 都由原 feature 持有；本计划仅替换公共交互，不复制这些业务或回退旧请求参数。详见[总计划的衔接表](2026-10-07-beui-reuse-agent-ui.md#与架构整改收尾的衔接2026-10-07)。

## Review Focus

总计划前两项由 T1/T3/T4 直接覆盖；长内容/字体/触摸由每任务的同一真实组件夹具覆盖。通知补查旧计时器不能清除替换后的同 topic 通知，重试期间的新通知不被旧闭包改写（T2）。

## 文件与接口地图

| 文件 | 责任 |
| --- | --- |
| `packages/ui/src/beui/tooltip.tsx`、`toast-stack.tsx`、`combobox/`、`context-menu.tsx`（新增） | 审核后的对应上游组件；按实际 registry 拆分依赖文件 |
| `packages/ui/src/{tooltip,toast-stack,combobox,context-menu}.tsx` | 项目公开接口与必要原生/portal/IME 适配 |
| `packages/ui/src/page-picker.tsx`、`packages/ui/package.json` | 现有页面值契约、按需新增子路径 |
| `apps/web/src/ui/{tooltip,toast-stack,combobox,context-menu}.tsx` | Web 转发；通知 API 不迁到公共包 |
| `apps/web/tests/e2e/fixtures/component-system.{html,tsx}` | 扩展原有真实公共组件夹具 |
| `packages/ui/src/beui/{README.md,provenance.json}`、`docs/components.md` | 逐组件来源、接口和来源边界；每任务随实现更新 |

### T1：Tooltip 接入与页面长标题

**Files:** 新增上表 tooltip 源码；修改公共/Web `tooltip.tsx`、`apps/web/src/features/workspace/page-name-button.tsx`、公共包 exports、来源记录；新增 `apps/web/tests/unit/ui/tooltip.test.tsx`；扩展 `component-system-fixture.spec.ts` 和原夹具。

**Interfaces:** 保留 `TooltipSurface(ComponentProps<'div'>)`；新增 `Tooltip(props: { children: ReactElement; content: ReactNode; disabled?: boolean; open?: boolean; onOpenChange?: (open: boolean) => void; delay?: number; externalAnchorRef?: RefObject<HTMLElement | null> }): ReactElement`。保留/ref 合并上游触发元素，不额外包裹树行；`content` 用 `aria-describedby` 关联，disabled 标签策略由调用者决定。

- [ ] **1. 回归测试：** `opens_for_hover_and_keyboard_focus_only_when_enabled` 断言 hover 延迟、focus-visible、Escape 和描述 ID；`does_not_intercept_tree_activation_or_drag` 断言页面点击只调用一次、原 ref 可用、无额外树行 wrapper；中文 composition 的 Escape 不处理。实际定位由浏览器断言 Tooltip 在 viewport 内，移动到浮层仍可阅读。
- [ ] **2. 确认失败：** `corepack pnpm --filter @dontskb/web test tests/unit/ui/tooltip.test.tsx tests/unit/features/workspace/sortable-page-tree.test.tsx`，新增行为因缺少 Tooltip 接入失败；记录既有基线差异。
- [x] **3. 实现：** 获取 [Tooltip](https://beui.dev/components/motion/tooltip)及必要 helper。页面树仅保留截断条件与外部锚点，保留其 350ms hover 策略；普通 Tooltip 默认采用审核到的上游延迟。删除 PageNameButton 内重复定时/定位/全局关闭监听；上游缺少的碰撞、portal 与 IME 用公共适配补齐。
- [ ] **4. 通过与检查点：** 复跑上列单测及总计划 E2E 模板中的 `tests/e2e/component-system-fixture.spec.ts`；覆盖 scroll/resize、键盘和触摸不误触发。运行 `corepack pnpm --filter @dontskb/ui check`，更新来源/文档并检查差异。

### T2：受控普通 Toast Stack

**Files:** 新增公共/Web toast-stack 和上游文件；修改 `apps/web/src/ui/notifications.tsx`、公共包 exports、来源记录；扩展 `apps/web/tests/unit/ui/notifications.test.tsx`、`toast-notice.test.tsx` 与原组件夹具。保留 `ToastNotice` 及 favorite/capture/document undo 调用。

**Interfaces:** 保留现有 `notify(NotificationInput): string`、`dismissNotification(topic: string, id?: string): void`、`detachNotificationRetry(topic: string, id: string): void`、`clearNotifications(): void`。公共 `ToastStack(props: { items: readonly { id: string; tone: 'success' | 'error'; content: ReactNode; action?: ReactNode }[]; onDismiss: (id: string) => void }): ReactElement` 只呈现，不持有计时/重试业务。

- [ ] **1. 回归测试：** 在现有 `replaces a topic...` 基础上，断言同 topic 旧的 2800ms 计时器不清除新通知、error 不自动消失、retry busy 时不会重复调用、替换后旧 retry 结果不更改新消息；两个业务 undo 与普通栈并存且不被 `clearNotifications` 清除。普通通知不抢焦点。
- [ ] **2. 确认失败：** `corepack pnpm --filter @dontskb/web test tests/unit/ui/notifications.test.tsx tests/unit/ui/toast-notice.test.tsx`；新增受控栈/并存布局测试先失败。
- [x] **3. 实现：** 获取 [Toast Stack](https://beui.dev/components/motion/animated-toast-stack)。`NotificationViewport` 一次呈现受控数组；关闭回调按 id 找到当前 topic，继续使用原 store。普通栈与独立 undo 进入同一不重叠布局容器，但不合并 store/计时器；所有持久错误都有可达入口，不用上游可见数量上限永久隐藏未处理错误。
- [ ] **4. 通过与检查点：** 复跑上述测试和 `component-system-fixture.spec.ts`；在 375px、短视口、200% 字体下同时显示长 error/重试/undo，无互相覆盖。来源/文档同步，确认 undo 文件无无关改动。

### T3：真实 BeUI Combobox 与 PagePicker

**Files:** 新增上游 `combobox/` 文件；修改 `packages/ui/src/combobox.tsx`、`page-picker.tsx`（类型需要时）、公共 exports/来源；新增 `apps/web/tests/unit/ui/combobox.test.tsx`；扩展现有 `select.test.tsx`、组件夹具。既有 Agent/设置/搜索/HTML/收集/代码语言调用保持 `SelectProps` 风格。

**Interfaces:** `Combobox(props: SelectProps): ReactElement` 与 `PagePicker(props: SelectProps): ReactElement` 兼容现有 `<option value disabled>`、`name`、string value、`onValueChange`、`renderIcon`、`size`、搜索 placeholder。普通 `Select` 不因本任务迁移而改行为；删除 Combobox 内 `<Select searchable>` 的生产路径。

- [ ] **1. 回归测试：** `keeps_unknown_value_and_native_form_value` 保留未知模型 ID、空值、hidden name/value；`never_commits_a_removed_async_option` 在候选刷新/筛选后不提交旧焦点项；`distinguishes_duplicate_titles_by_full_path` 选择同名页面时返回正确 ID；`ignores_composition_enter_escape` 合成 composition 保持弹层且不确认。覆盖 disabled 跳过、无结果、Home/End 与取消焦点。相关标签业务回归保留“候选查询未成功不能提交/创建”、第二页数据与批次回执更新，不把尚未加载的候选判为不存在。
- [ ] **2. 确认失败：** `corepack pnpm --filter @dontskb/web test tests/unit/ui/combobox.test.tsx tests/unit/ui/select.test.tsx`；新用例暴露重复 Select 路径未覆盖的行为，确认断言针对契约。
- [x] **3. 实现：** 获取 [Combobox](https://beui.dev/components/motion/combobox)的 root/content/trigger/list；在薄适配层将原 option 声明转换为候选，不复制第二份搜索/键盘引擎。动态候选更新重校 active ID，未知当前值显示 ID 而不强选首项；关联原生表单；portal 进入最近的原生或 ARIA dialog 容器，Floating UI 限制短视口高度。
- [ ] **4. 通过与检查点：** 复跑上述测试，运行相关业务测试 `corepack pnpm --filter @dontskb/web test tests/unit/features/settings tests/unit/features/search tests/unit/features/agent/agent-panel.test.tsx tests/unit/features/blog/blog-tag-manager.test.tsx tests/unit/features/blog/publish-dialog.test.tsx`；运行 `component-system-fixture.spec.ts` 与 `brand-select-layout.spec.ts`（先确认它们的隔离夹具前提）。验证嵌套 Escape、dialog 未关闭、200% 长路径；记录实际使用源码并删掉旧 Combobox 搜索分支。

### T4：树右键菜单统一与通用部分收口

**Files:** 新增公共/Web context-menu 与上游源码、公共 exports；修改 `apps/web/src/features/workspace/sortable-page-tree.tsx` 的菜单部分；新增 `apps/web/tests/unit/ui/context-menu.test.tsx`；扩展 `apps/web/tests/unit/features/workspace/sortable-page-tree.test.tsx`、组件夹具/来源/文档。不修改拖动模型或复制树引擎。

**Interfaces:** 公共 `ContextMenu(props: { open: boolean; onOpenChange: (open: boolean) => void; point: { x: number; y: number } | null; returnFocusRef: RefObject<HTMLElement | null>; children: ReactNode; 'aria-label': string }): ReactElement | null`，消费审核后的上游 root/content/item；`ContextMenuItem(props: ComponentProps<typeof MenuItem>): ReactElement` 保留现有公共 MenuItem 的可用/危险/原生回调契约。树调用者按右键、Shift+F10 或更多按钮计算锚点，业务继续持有目标页面和命令。

- [ ] **1. 回归测试：** `opens_same_commands_from_pointer_keyboard_and_more` 三种入口命令一致；`returns_focus_to_persistent_tree_trigger` 取消/完成后返回原树入口；`does_not_drag_when_more_is_pressed` 保持 dnd-kit sensor 排除；disabled、Home/End、typeahead、嵌套 Escape、菜单已打开期间目标删除安全关闭。触摸长按不得抢树滚动，显式更多入口始终可用。
- [ ] **2. 确认失败：** `corepack pnpm --filter @dontskb/web test tests/unit/ui/context-menu.test.tsx tests/unit/features/workspace/sortable-page-tree.test.tsx tests/unit/ui/menu.test.tsx`。
- [x] **3. 实现：** 获取 [Context Menu](https://beui.dev/components/motion/context-menu)，使用原树节点/ref/事件，不包裹破坏 DOM 的新 trigger。替换手写菜单定位、导航与外部关闭；普通 click 菜单不滥用右键触发。业务命令继续先关闭菜单并聚焦持久入口，再进入原离开保护/弹窗。创建继续走现有 useCreatePage/PageCreation；保留 creationScope、冻结输入、clientOperationId、已有回执及导航失败后的状态，不在菜单内直接拼旧 createDocument 请求。
- [ ] **4. 通过与交付：** 复跑上述单测及 `component-system-fixture.spec.ts`、`sidebar-layout.spec.ts`、`editor-selection-layout.spec.ts`；确认对应 spec 确实使用本次菜单/组件。运行 UI/Web/扩展的 `check`、Web 受影响 UI suite、`corepack pnpm --filter @dontskb/browser-extension test` 和 `build`/`test:artifact`，验证公共包新增导出没有让轻量 popup 无端捆绑 Agent/高亮。与总计划矩阵对齐，补 `docs/superpowers/reports/2026-10-07-beui-common-components-acceptance.md` 的当前证据与未执行项。

## 完成边界

T1–T4 通过后可独立交付通用复用。后续 Popover/Collapsible/InlineNotice 只随 Agent 所需组合复用现有公共入口，不增加本轮全站扫改任务。提交/推送仍由当前用户授权决定；本计划编写阶段未运行验收；当前实施证据见[验收报告](../reports/2026-10-07-beui-common-components-acceptance.md)。
