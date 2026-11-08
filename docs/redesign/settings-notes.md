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
