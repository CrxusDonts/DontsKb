# 设置与博客管理接线记录

## 06-01：设置框架与通用分类

- 分类定义统一在 `apps/web/src/features/settings/settings-categories.ts`。新 slug 为 `general / agent / data / connections / blog / devices / trash / shortcuts`；Agent 关闭时隐藏 `agent` 与 `connections`，深链接回落到通用。
- `section=agent&tab=connections|permissions` 兼容到 `connections`，保留 `tab=permissions` 与 `conversation` 供收集授权定位；`tab=memory` 仍指向 Agent。`devices` 继续展示原有设备列表。`returnTo` 白名单不变。
- 顶栏、190px 导航、≤840px 分类下拉与通用分组已换为 kit 与 `kb-*` token；博客首次访问后继续挂载，路由确认前保持当前分类与滚动位置，确认变化后仅复位内容区滚动。
- 通用仅保留现有主题、正文字体与标准/宽两档正文宽度，偏好 hooks 和账号存储不变。保存状态、重试、加载禁用保留；Android 更新面板复用分组行。
- 当前 kit `Segmented` 的 `options.label` 只接受 `string`，且没有 `disabled` 属性。并行边界禁止修改 kit，因此主题旁显示当前主题 Lucide 图标，使用原生禁用 `fieldset` 保护三个控件；不使用不安全类型断言。
- Agent/连接面板的内部分类与换肤留给 06-02；回收站与快捷键的分类内容、数据管理抽取与外壳接线留给 06-03。本步骤保留旧子面板及其样式依赖。
- `tests/e2e/redesign/settings.spec.ts` 覆盖通用页 1280×800 浅/暗、375×800 浅色截图、分类导航、真实内容区滚动复位及触发器/列表的组合输入 Enter/Escape；禁止偏好写请求。截图只临时设置根元素 `data-theme`，不点击偏好控件，不保存登录状态，不启用 trace/HAR。
- 与视觉稿的预期差异：不提供“窄”及“打开应用时回到上次页面”；展示真实的保存状态。Agent 默认关闭时截图只显示其余六类。移动端沿用现有外壳顶栏和底部导航。

## 06-02：Agent、连接与授权、设备与会话

- Agent 分类只保留长期记忆：首行 Switch，记忆纠正在对应行内展开；新增、撤销、清空与原操作号核实重试保留。记忆纠正与新增共用 kit Textarea；写入意图仍先持久化到现有命名空间。
- 连接与授权分类拆为“服务连接”“收集授权”。连接行包含状态 Badge、检测、撤销，工具授权展开为 Checkbox；创建表单由“新建连接”展开。创建意图与工具授权操作号保持原存储契约，凭据不落盘。收集授权的会话 Select 位于分组标题右侧，旧 `tab=permissions` 入口滚动定位到该分组，已有 `conversation` 参数自动选中有效会话。
- 内联面板使用 SettingsGroup/SettingsRow；保留的独立面板形态改为 kit Dialog。组合输入期间的 Enter/Escape 被面板与 Select 保护，不触发提交或关闭。
- 设备列表改为分组行与“加载更多”，保留确认后撤销、失败提示及查询刷新。公开 DeviceSession 只有 id、clientName、createdAt、expiresAt、revokedAt：没有最近使用时间或设备类型，所以只展示真实授权/到期时间和状态，使用中性 Monitor 图标；不通过设备自报名称猜测类型。
- 截图临时以 `VITE_AGENT_PREVIEW=true` 启用现有开发开关；不修改开关源码、账号偏好、设备或连接。真实测试环境没有已配置服务连接和设备，因此截图为空状态；写入、恢复原意图、撤销确认、分页和输入法事件另由单测验证。浏览器事件模拟不等于物理中文输入法验收。
- `tests/e2e/redesign/settings.spec.ts` 增补本任务三个分类的 1280×800 浅色截图与只读浏览器验收。截图路径为 `apps/web/test-results/redesign/settings-{agent,connections,devices}-1280-light.png`。与通用视觉稿相比，保留已有记忆新增/管理和授权边界说明；不展示缺少后端支持的设备信息。
- 审查修正：会话 Select 保持挂载，仅授权正文随 scope/会话重建，选择后焦点回到原触发器。分类复位在 layout effect 完成，收集授权在随后定位；服务连接首次读取完成后再次定位，避免异步列表推移目标。回归覆盖单测滚动时序、真实浏览器选择后焦点，以及只读多连接 fixture 异步加载后的旧链接定位（fixture 不用于正式截图）。

## 06-03：数据管理、回收站与快捷键

- 数据管理抽出 `DataSettings`，导入/导出各为一个分组行，按钮打开原操作对话框。导入换为 kit Dialog/Button 与 `kb-*` token，预览、持久操作号、未知结果核实与确认回执逻辑保留。导出仍使用原 ExportDialog，成功计数文案由本分类挂载的 kit Toaster 展示；不改导出实现。
- `TrashBrowser` 接管两类列表、分段切换、恢复、分页、取消读取、刷新与错误重试；恢复成功移除条目并通知 `onRestored`。保留查询失效范围与公开分页契约。页面行使用 FileText，收集按真实 `link/quote/note/image` 类型显示图标。`TrashDialog` 的对外 props 与原外框保留，内部共用 Browser；恢复期间禁用分类、关闭与恢复操作，并把焦点放到稳定容器。已被内容组件取代的 CSS 规则全部移走。
- 快捷键分类与对话框共用 `shortcutGroups`/`KeyboardShortcutsContent`，按写作、块操作、导航分组。Kbd 按系统显示 ⌘/Ctrl，Agent 关闭时隐藏面板快捷键；保留原有块操作、F6、页面引用等说明，补齐命令面板、Agent、详情、侧栏、帮助、查找替换与选区工具条。
- `WorkspaceAppFrame` 的账户菜单、命令面板和 ⌘/ 转到设置分类；设置内保留原 returnTo。新入口的 returnTo 只带 pathname，以符合已有路由白名单（不扩大 query/hash 校验）。`workspace-shell.tsx` 保持原对话框接线，留给最终合并任务。
- kit 适配：Segmented 没有 disabled，用原生禁用 fieldset；原回收站外框的焦点约束在恢复期间额外拦截 Tab，避免 roving tabindex 把焦点带入禁用分段项。ImportDialog 使用 kit 的 `modal=false` 配合原有模式遮罩、aria-modal 与 Tab 约束，保留外部通知区的“重试预览/重试刷新”；默认模态模式会屏蔽这些已有操作。隐藏 kit 内置便捷关闭按钮，取消仍由页脚负责。遮罩使用 `kb-modal-scrim`，遵循降低透明度与强制颜色规则。
- 测试迁移：分段项从 button 改按 radio 查询；快捷键关闭按钮采用 kit 的“关闭”；原 `F6` 文本未拆分断言改为检查对应操作的按键内容；Escape 组合输入检查保留不关闭行为，不再绑定 native dialog cancel 事件。没有删除行为测试或更新旧颜色/像素断言。
- 正式截图为本工作树 `apps/web/test-results/redesign/settings-{data,trash,trash-captures,shortcuts}-1280-light.png` 与 `settings-shortcuts-dialog-1280-light.png`。只读取测试账号已有回收站，不恢复其他任务条目、不写账号偏好；事件自动化不等于物理中文输入法验收。与视觉稿相比：Agent 开关关闭时只显示六类；回收站保留恢复语义说明与真实条目；快捷键内容较长，内容区/对话框需要滚动；视觉稿未单列本任务分类的详细内容。
- 执行记录：先运行新分类测试及迁移后的快捷键/回收站测试，确认缺失组件、新条目与分段语义失败；再实现并按实际 kit API 处理焦点和通知兼容。额外补充导出成功提示与返回路径回归，均观察到失败后修正。最终测试和审查结果见本任务交付回复。
- 独立只读审查后修正：模态对话框开启期间，WorkspaceAppFrame 的 ⌘/ 不执行分类导航，避免卸载导入选择/预览或绕过提交期间的禁止关闭；集成测试覆盖选择与提交两个阶段，真实浏览器覆盖对话框开启时的快捷键。另将回收站卸载取消从按类别读取 effect 分离，恢复“缓存分类重入 → 挂起加载更多 → 关闭”时取消请求的原行为；新增测试先失败（signal 未取消）后修正。
- 最终验证：`corepack pnpm --filter @dontskb/web exec vitest run` 最初全量 1145/1145 通过；审查修正后的并行全量 1147 通过、1 失败，失败为既有 `document-move-navigation.test.tsx` 首例初始化等待期间 `contenteditable=false`。该文件单独重跑 10/10 通过；最终 `cd apps/web && corepack pnpm exec vitest run --maxWorkers=1` 全量 171 个文件、1149/1149 通过。本任务定向 6 文件、41/41 通过，`corepack pnpm --filter @dontskb/web check` 通过；本次 16 文件格式、15 个 TS/TSX 文件 lint 与 `git diff --check` 通过，未改动文档移动测试或边界外代码。
- 最终 Chromium 验收 2/2 通过（通用页回归与本任务分类/对话框），命令为 `E2E_BASE_URL=http://localhost:5176 corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/redesign/settings.spec.ts --grep 'general settings|data, trash'`。另保存 `settings-shortcuts-navigation-1280-light.png` 展示快捷键下半部分，`reference-agent-settings.png` 用于视觉稿对照。所有正式截图已逐张检查；本任务启动的 5176 Vite 已停止，既有后端与 Docker 未操作。

## 06-04：博客管理与设置端到端验证

### 待并入 design-system.md 的文字

设置页在外壳内容面内铺满高度，顶栏 46px；左侧分类导航宽 190px，右侧内容独立滚动、左右内边距 32px、最大宽 640px。≤840px 时分类导航换为顶部 Select，触发器和选项在组合输入期间不处理 Enter/Escape。当前分类同时通过强调浅底、字重与 `aria-current="page"` 表达。

`SettingsGroup` 使用 `border-kb-line`、14px 圆角和 14px 组间距；可选组标题在卡片上方，12px 次级文字。`SettingsRow` 左侧为 13px 标签及 11.5px 说明，右侧为控件；行内边距 11px × 14px，末行不加分隔。需要展开的表单放在行下方。颜色和控件统一使用 kit 与 `kb-*` token，正文与操作区使用实色背景。

博客管理使用 underline Tabs，站点资料保留“基本信息 → 关于 → 预览”的显式发布流程。表单为描边分组卡片，字段标签在上方；未保存状态同时有琥珀色文字。底部操作区右对齐并在内容滚动区底部保持可见。文章列表为分组行，显示真实发布时间（有值时）、状态 Badge、公开/源页面链接和需确认的撤回操作。标签行提供编辑、合并、删除与关联文章，编辑仍需确认具体受影响文章；只有重新发布后才更新公开版本。预览 iframe、发布意图持久化、未知结果恢复与修订契约保持不变。

### 待并入 user-guide.md 的文字

从账户菜单进入“设置”。分类包括通用、Agent、数据管理、连接与授权、博客、设备与会话、回收站、快捷键；Agent 未启用时隐藏 Agent 及连接与授权。通用中的外观偏好自动保存；博客资料需要显式保存草稿，预览完成并确认发布后才对读者公开。有未保存的站点修改时，切换设置分类或离开会要求确认；“重新读取”也会先确认放弃本地修改。

回收站可切换查看页面与收集并恢复条目；快捷键分类集中展示常用操作。设置页和 Agent 页账户菜单中的“回收站”“键盘快捷键”直接导航到对应分类；设置内切换保留进入前的返回目标，“返回”回到原页面。文档页外壳暂时保留原有对话框入口，合并后的接线任务再统一。

### 实施与契约说明

- 复用 kit Tabs/Select 的组合 API；单测用 Radix 实际的鼠标按下激活事件替换旧 Tabs 的纯 click 模拟，所有保存、重读确认、撤回、未知结果重试与标签批处理断言保留。公开链接文案更新为“打开公开页面”“打开源页面”。移除单测中的旧 Dialog mock，直接验证真实 kit Dialog。
- kit Button 没有 `busy`，使用 `disabled`、`aria-busy` 与原忙碌文案；Dialog 忙碌时禁止关闭。标签读取完成后聚焦名称输入，关闭后返回原触发器，组合输入的 Enter/Escape 不提交、不关闭。
- 删除旧 settings-page.css 和 blog-management.css 及引用；站点步骤中的隐藏卡片明确使用属性选择器隐藏，避免 grid 覆盖原生 hidden。WorkspaceAppFrame 与 WorkspaceShell 的边界保持不变；workspace-drawer-focus.spec.ts 只有后者的文档 fixture，不需要迁移设置页断言。
- 真实后端设置 E2E 读取共享 owner 账号，业务写请求全部拦截；只修改浏览器内未保存字段并通过重新读取丢弃，不保存、不发布资料或文章，也不写账号偏好。登录恢复参照 shell.spec.ts，仅保留内存中的当前 origin 会话，不保存认证文件、trace/HAR 或视频。正式截图为 `apps/web/test-results/redesign/settings-{general,general-dark,blog,devices,trash,shortcuts,mobile}.png`。
- 本工作树测试临时启用 `VITE_AGENT_PREVIEW=true` 展示全部分类，不修改源码开关或账号偏好。完整 fixture E2E 移除 DONTSKB_TEST_PASSWORD，只跑隔离 fixture；真实后端 settings/shell 单独运行。外壳套件仍只创建/清理自己带时间戳的测试页面，不保存或发布博客。
- 视觉差异：视觉稿没有博客详细表单，按同一 640px 内容宽、14px 分组卡片和鼠尾草 token 落地；保留真实发布流程、只读地址标识与保存提示。通用不增加没有后端能力的“窄”宽度和“回到上次页面”；375px 仍显示现有移动外壳顶栏和底部导航。浏览器事件模拟不代表物理中文输入法验收。
- 独立只读审查指出文章状态 Select 的组合输入防护遗漏；新增单测先确认 composing Enter 打开列表的失败，再补触发器、列表与 Escape 防护，并加入真实浏览器断言。标签对话框的名称关联与读取后焦点问题、步骤 grid 覆盖 hidden 问题均由本轮失败测试捕获后修正。
- 计划外但在并行允许测试路径内调整 `tests/e2e/redesign/shell.spec.ts`：验收在页面成功导航后仍查询旧 heading，当前代码公开语义是“页面标题”textbox，故改为检查该控件文本；测试种子标题增加“设置与博客”前缀，符合共享后端隔离要求。不修改 WorkspaceShell 或编辑器。
- 最终定向验证：博客设置 19/19、标签管理 9/9（合计 28/28）；附带文档移动文件定向重跑 10/10。真实后端设置与外壳 Chromium E2E 15/15，通过后对新增截图就绪断言与标签对话框只读 fixture 再验收 1/1。check、build:bundle、10 个变更 TS/TSX 文件 lint/format 与 diff --check 均通过；构建只保留原有大 chunk 提示。独立审查唯一 Important 的 Select 组合输入问题已按失败测试修复，无暂缓 Minor。
- 全量 fixture Chromium：`env -u DONTSKB_TEST_PASSWORD E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://localhost:5176 corepack pnpm --filter @dontskb/web exec playwright test --output=test-results/settings-fixtures`，220 通过、9 失败、16 跳过。失败为 `editor-controls-layout.spec.ts:108` 的 833/375/667 三个视口（块操作菜单横向越界）、`mobile-foldable.spec.ts:33`（Agent 预览开关开启后多出 Agent 导航，与默认两项断言不符）、`navigation-fidelity.spec.ts:45`（大纲章节 21 未获得预期 aria-current）、`page-creation-layout.spec.ts:8` 两个视口、`:65` 与 `:78`（仍查询旧“原页面” heading）。这些测试及其编辑器、文档/外壳实现均不在本任务可修改边界内，未为获得绿色结果修改或删除断言；失败详情位于 `apps/web/test-results/settings-fixtures/`。认证用例因主动移除密码跳过；真实后端验收已单独执行。
- 全量单测：`corepack pnpm --filter @dontskb/web exec vitest run --maxWorkers=1`，171 个文件，1150 通过、1 失败。失败为未改动的 `tests/unit/app/document-move-navigation.test.tsx` 首例等待 `contenteditable=true`，该文件本轮定向重跑 10/10 通过；本轮后补的状态 Select 组合输入测试另已纳入定向 28/28。没有删除/放宽文档移动断言。
- 恢复默认 Agent 开关后，以上失败组通过 `env -u DONTSKB_TEST_PASSWORD E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://localhost:5176 corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/editor-controls-layout.spec.ts tests/e2e/mobile-foldable.spec.ts tests/e2e/navigation-fidelity.spec.ts tests/e2e/page-creation-layout.spec.ts --grep 'block controls and menu|compact navigation opens|outline shows real counts|creation keeps page information|unknown creation outcome|a new article accepts' --output=test-results/settings-fixture-default-recheck` 重跑：2 通过、8 失败。移动导航已通过，说明首次该失败来自临时 Agent 预览开关；另外 8 项均复现。全量验收仍未全绿，需后续拥有编辑器/文档/外壳边界的接线任务处理，不能将本任务报告为全量通过。
- 所有要求的正式截图及两份视觉稿截图已逐张查看；截图等待当前分类背景与暗色选中控件颜色就绪，避免捕获过渡中间态。只保留本地忽略的截图/测试产物；本任务启动的开发服务器在交付前停止，既有 Java 后端与 Docker 不变。
