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
