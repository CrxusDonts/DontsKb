# DontsKb 组件体系统一设计

日期：2026-10-06。状态：设计已确认，用户于 2026-10-06 授权先迁移组件，再实现收集箱。以下现状统计保留为迁移前基线；实现接口见 [公共组件与主题](../../components.md)。

## 目标与范围

用户希望整个组件体系统一使用 BeUI 与 Tailwind，并要求先完成设计。目标是让相同用途的控件在登录、工作区、收集、搜索、助手、设置及业务弹窗里拥有相同的尺寸、交互、状态和视觉层级。统一既包括组件来源，也包括选择组件的规则、可访问性、动效及业务边界。

设计覆盖 Web、共用 Web UI 的 Tauri 桌面端，以及浏览器扩展 popup 的视觉规范。桌面原生系统窗口沿用平台 UI。扩展当前是独立 React 应用，以轻量表单为主；未来实现时使用公共包或独立适配，不直接导入 `apps/web/src`。此次不创建共享包，也不把整个工作区打包进扩展。

收集箱继续采用已选定的三栏整理工作台；组件统一不改变卡片状态机、数据模型或提案确认语义。任何预览中的保存、归档、请求和通知都是本地示例。

## 当前代码盘点

### 基线与统计口径

盘点依据当前 `apps/web/src` 的 TS/TSX 源文件，排除测试文件。下表统计 **公共 UI 目录之外的静态出现次数**，不是运行时节点数或待替换数量；条件分支、循环、特殊控件都需要逐处判断。`confirmAction` 按调用统计。Web 与桌面共用代码只计一次。

| 现有形式 | 出现次数 | 涉及文件数 | 现状与处理方向 |
| --- | ---: | ---: | --- |
| `Button` | 229 | 50 | 已广泛复用；BeUI 按压适配已接入，保留公共接口 |
| `Input` | 18 | 13 | 项目原生输入封装；补齐字段、说明、错误与前后插槽 |
| `BrandSelect` | 15 | 9 | Radix Select + 项目样式；目标统一为 BeUI 来源的 Select 适配 |
| `SegmentedControl` | 4 | 4 | 已有 BeUI 共享选中指示器；与内容 Tabs 分开定义 |
| `EmptyState` | 12 | 9 | 保留统一呈现；由业务提供原因和可执行下一步 |
| `LoadingPlaceholder` | 17 | 14 | 保留；区分未知布局占位与已知结构骨架 |
| `ToastNotice` | 3 | 3 | 撤销通知依赖业务回执；不并入普通通知后丢失恢复能力 |
| `confirmAction` | 10 | 7 | 原生 dialog + 命令式 DOM；归入统一确认入口与 Dialog 呈现 |
| 原生 `<button>` | 72 | 21 | 菜单、树行、侧栏、编辑工具等；按 Button / MenuItem / NavigationItem 等语义归属 |
| 原生 `<input>` | 31 | 13 | 包含文件、隐藏值、选项和密钥；不能全部当成文本框替换 |
| `type="checkbox"` | 13 | 6 | 设置、搜索替换、导出、助手历史和收集；区分选项与即时开关 |
| 原生 `<textarea>` | 9 | 7 | 目前各处拼接输入样式；统一 Textarea 外观，保留各业务的输入行为 |
| 原生 `<select>` | 1 | 1 | HTML 导入的脚本策略；属于标准 Select 迁移范围 |
| JSX 原生 `<dialog>` | 7 | 6 | 收集、HTML、图表与媒体；另有命令式确认和非原生浮层 |

核心代码依据：[`ui/`](../../../apps/web/src/ui/)、`apps/web/src/styles/tokens.css`（已移除，现整合至 [theme.css](../../../packages/ui/src/kit/theme.css)）、[`tailwind.css`](../../../apps/web/src/styles/tailwind.css)、[`web/package.json`](../../../apps/web/package.json)。React 19、Tailwind v4、Motion、Phosphor、tailwind-merge 已存在，无需另建一套主题或图标系统。

### 全站覆盖地图

| 区域 | 当前差异入口 | 目标公共能力 | 保留的业务能力 |
| --- | --- | --- | --- |
| 登录、设备授权 | `features/auth/` | Field、Input、Button、InlineNotice | 自动填充、认证恢复、设备授权、请求反馈 |
| 设置 | `settings-page.tsx`、`settings-controls.tsx` | Field、SecretField、Textarea、Select、Checkbox、Switch、ConfirmDialog | 密钥保留/清除、测试连接、未保存离开、保存后生效 |
| 工作区导航 | `workspace-shell.tsx`、`sortable-page-tree.tsx` | NavigationItem、Menu、Tooltip、Drawer、SegmentedControl | Headless Tree、dnd-kit、树键盘、拖动、快捷键、离开保护 |
| 文档、标签、历史、引用 | `features/documents/` | IconButton、Badge、Dialog、EmptyState、InlineNotice | 保存、冲突、历史、引用关系、版本恢复 |
| 收集 | `features/captures/` | Checkbox、Select、PagePicker、Textarea、Dialog、BatchActionBar | 原始材料、草稿、附件、提案确认；本轮不实现新流水线 |
| 搜索 | `search-dialog.tsx` | CommandDialog、SearchField、FilterBar、ResultItem | 现有服务端检索、范围、过滤和结果定位 |
| 助手 | `features/agent/` | Composer、Tabs、Select、AttachmentItem、Status、ApprovalCard | assistant-ui、Pi Harness、持久化任务、停止、提案与应用回执 |
| 编辑器与格式菜单 | `features/editor/` | ToolbarButton、Menu、Popover、Select、Checkbox | Tiptap 选区、焦点、中文输入、块命令、Floating UI 定位 |
| 导入、导出、回收站 | `features/imports/`、`exports/`、`trash/` | Dialog、Checkbox、Progress、InlineNotice、Toast | 文件解析、取消、批量结果、恢复/撤销标识 |
| 图片、附件、图表、HTML | `features/media/`、`assets/`、`diagrams/`、`html/` | DialogFrame、Menu、Field、Textarea、Select | 缩放、图表引擎、内容预览、附件权限、编辑草稿 |
| 浏览器扩展 | `apps/browser-extension/src/popup/` | 统一 Button、Input、Textarea、状态及主题语言 | 收集队列、重试、授权、打开卡片；保持独立打包 |

原生 dialog 之外，搜索、历史、冲突、导入导出、回收站与退出保护还存在 `role="dialog"` 的不同实现。浮层统一不能只处理 JSX `<dialog>` 的七处。

### 已查明的问题

1. BeUI 接入目前集中在按钮按压和分段指示器，Select 是 Radix，Checkbox 和多行输入仍分散；来源和适配边界缺少逐组件登记。
2. 部分字段把标签、提示、校验和输入外观组合在业务组件内；`inputClassName` 还供原生输入和 textarea 使用，接口难以统一扩展。
3. 菜单、Popover、原生 dialog 与自建遮罩有多个焦点和关闭实现，需要统一可访问性契约。
4. 普通通知、持续错误和撤销回执的生命周期不同，不能只换一个 Toast 外观就视为完成。
5. 项目 `accent` 表示品牌绿；BeUI / shadcn 中的 `accent` 可表示浅色交互表面。直接覆盖同名 Tailwind 别名会改变现有业务颜色。
6. 当前 Token 中 `--accent-border` 被声明两次，后声明的 `transparent` 生效。实现阶段需要明确唯一语义，不应追加第三层覆盖。

## 方案选择

| 方案 | 好处 | 代价 | 结论 |
| --- | --- | --- | --- |
| **BeUI 源码适配 + 项目公共接口** | 来源可追溯，视觉与交互统一，适合编辑器和现有状态管理 | 需要审核并补齐上游行为 | 推荐 |
| 原样替换为所有 BeUI 组件 | 接入快，接近官网样例 | 装饰动效、接口、定位和原生表单语义不一定符合写作区 | 不采用 |
| 保持现有实现，只统一颜色 | 业务风险较小 | Select、勾选、浮层等继续由多个方案维护 | 不足以完成本次目标 |

此前 [BeUI 工作区设计](2026-10-05-beui-workspace-design.md)允许 Radix Select 作为语义基础。这解释了当前实现，但本次用户要求统一组件来源；目标改为 BeUI Select 适配，并以行为验收决定迁移完成，不能仅换外观后仍宣称已使用 BeUI Select。

## 组件来源与分层

`主题 Token → Tailwind 语义类 → BeUI 来源适配 / 平台语义基础 → 公共组件 → 业务组合`。

- BeUI 官方 registry 是通用交互组件的主要来源。纳入时登记 slug、源 URL、获取日期、内容摘要或 hash、MIT 许可证、适配差异与依赖；预览源码不作为产品实现。
- `ui/` 暴露稳定公共接口。业务页面不直接引用上游演示文件，也不自行复制按钮、选择器、菜单和确认弹窗。
- 当前无需新建共享包。未来扩展加入同一 React 组件时，才将无业务依赖的稳定 UI 提取到工作区包。
- 公共 UI 管理显示状态、焦点、键盘和动效；业务持有异步任务、草稿、选中集合、请求、权限和确认结果。
- 保留原生 DOM 的 ref、事件、表单 name/value、type、自动填充和 IME 语义。输入 `onChange` 使用现有 DOM 事件接口；上游的字符串回调在适配层转换。
- 专用底层保留明确归属：Tiptap 编辑、Headless Tree / dnd-kit 树能力、Floating UI 定位、assistant-ui 消息与输入、原生 dialog 顶层语义。它们通过统一呈现与公共控件融入体系。
- 原生文件输入、隐藏表单值、contenteditable、媒体画布和 Tauri 原生窗口是明确例外，不能替换成视觉相似的通用控件。

## 目标组件目录

| 家族 | 组件 | 选择规则与关键契约 |
| --- | --- | --- |
| 操作 | Button、IconButton、ToolbarButton | 保留 primary / secondary / ghost / danger；图标操作必须有名称，编辑工具保留选区 |
| 字段 | Field、Input、Textarea、SearchField、SecretField | Field 负责 label / description / error 关联；Input 不负责业务校验或保存 |
| 简单选择 | Select、Checkbox、Switch、RadioGroup | Select 少量固定选项；Checkbox 提交选项/集合选择；Switch 即时生效；RadioGroup 互斥选项 |
| 搜索选择 | Combobox、PagePicker | 对已有对象检索；PagePicker 包含路径和目标，不把同名页面当作同一个对象 |
| 切换导航 | Tabs、SegmentedControl、NavigationItem、Breadcrumb | Tabs 关联内容 panel；SegmentedControl 改变值/模式；导航使用真实链接或明确路由回调 |
| 浮层 | Dialog、ConfirmDialog、Drawer、Popover、Menu、Tooltip | 统一焦点返回、Escape、边界定位、滚动锁与层级；Tooltip 只补充说明 |
| 反馈 | Status、Badge、InlineNotice、Toast、Skeleton、EmptyState、Progress | 持续错误就地呈现；Toast 不替代保存/确认结果；Progress 只显示真实阶段或进度 |
| 业务组合 | FilterBar、BatchActionBar、ResultItem、AttachmentItem、Composer、ApprovalCard | 使用公共控件，业务状态仍归 feature，不提升为新的通用运行时 |

### Select 的具体结论

采用官方 `select` 的普通方案，关闭形变分离、模糊逐项出现和明显弹跳，使用稳定触发器与简短淡入。`select-morph` 不作为工作区默认。已检查的上游源码以绝对定位面板、按钮选项及上下翻转为基础；当前版本没有覆盖现有 Radix 的全部方向键、typeahead、Portal 与滚动边界行为。

未来迁移必须补齐：方向键、Home/End、Enter/Space、Escape、跳过禁用项、关闭后返回触发器；label / listbox / option 关联；滚动容器与 dialog 内定位；长选项、窄屏、边缘避让。嵌套菜单的 Escape 先关闭当前弹层。未完成这些验收前保留当前实现，不同时增加第二套业务调用入口。

本轮预览展示 BeUI 来源的普通 Select 适配候选，不能据此宣布已完成复杂浮层验收。大量页面、模型或路径选择使用可搜索 Combobox / PagePicker。

现有 15 处选择器的目标归属：

| 使用文件（均位于 `apps/web/src/features/`） | 当前用途 | 目标 |
| --- | --- | --- |
| `captures/capture-inbox.tsx`（2 处） | 类型、来源 | Select |
| `captures/capture-document-dialog.tsx` | 目标父页面 | PagePicker，保留根目录选项与同名路径 |
| `settings/settings-page.tsx`（4 处） | 默认模型、从目录添加模型、搜索深度、数据区域 | 前两者 Combobox；后两者 Select |
| `agent/agent-panel.tsx` | 当前模型 | Combobox，保留未启用/不可用模型反馈 |
| `search/search-dialog.tsx`（3 处） | 标签、页面子树、更新时间 | 标签 Combobox；子树 PagePicker；时间 Select |
| `assets/image-controls.tsx` | 图片对齐 | 紧凑 Select，保留编辑选区 |
| `editor/columns-node-view.tsx` | 分栏比例 | 紧凑 Select |
| `editor/code-block-node-view.tsx` | 代码语言 | Combobox，保留未知语言当前值 |
| `editor/callout-node-view.tsx` | 提示类型 | 带图标 Select |

## 视觉与尺寸规范

### Token 与 Tailwind

- 保持当前暖纸面、墨色文字、克制绿色以及双主题。`styles/tokens.css` 是唯一实际颜色来源；预览用 `light-dark()` 跟随显示主题。
- 保留三层职责：基础值、语义用途、必要的组件尺寸。现有颜色已能覆盖多数控件，不为每个属性机械增加 Token。
- 上游 `primary` 映射品牌操作色；上游交互 `muted/accent` 在适配源码中显式转为项目 `panel/hover/accent-soft`，不覆盖当前 `text-accent/bg-accent` 的品牌含义。
- 所有通用呈现采用静态完整 Tailwind 类和 `tailwind-merge`。组件调用处 `className` 用于布局，不逐页面修改控件的主色、圆角或焦点样式。
- 保持不引入 Preflight。正文、第三方画布、原生 backdrop、复杂定位和媒体布局可保留专用 CSS，迁移时删除对应旧规则。

| 属性 | 统一规则 |
| --- | --- |
| 标准控件 | 桌面最小 40px；紧凑 32px，仅用于工具栏等高密度场景 |
| 触摸命中 | 粗指针至少 44 × 44px；不能只把勾选符号放大而忽略标签命中 |
| 文字 | 操作与标签 14px，辅助 13px，正文/多行输入 16px；移动可编辑字段至少 16px |
| 圆角 | 控件 8px，卡片/面板 12px，dialog 16px；Switch 保留圆轨道 |
| 图标 | 控件通常 16px；强调/独立按钮可 18–20px，统一 Phosphor |
| 间距 | 4px 基础倍数；字段内部 8px、同组 12–16px、区块 24px |
| 焦点 | 可见 2px 焦点轮廓，留 2–3px 间隔；错误不能覆盖焦点可见性 |
| 浮层 | Popover/Select 与触发器间距 6–8px；统一阴影与结构线 |

### 状态矩阵

| 状态 | 显示与交互 |
| --- | --- |
| 默认 / hover | 中性表面与文字；仅交互表面微变，不缩放整行 |
| focus | 清晰轮廓，保留原生顺序；浏览焦点和集合选择分开 |
| pressed | 轻微按压反馈，约 0.98；不放大，不造成布局位移 |
| selected / checked | 浅绿色表面或勾选，配文本/图标；partial selection 使用 mixed 状态 |
| disabled | 禁用真实交互并保持原因可理解；必要原因放在可读帮助文字里 |
| busy | 控件内等待符号 + 动作文字，保持宽度，阻止重复提交；不禁用整页 |
| invalid | 错误边界、就近文字、`aria-invalid` 和关联说明；默认不抖动 |
| success | 表示已获得确认结果；普通输入有效不需要每次显示绿色勾 |

动效以当前 Token 为准：颜色约 140ms，弹层 180–200ms，小控件切换可使用受限弹簧。减少动态效果时取消位移和形变。禁用控件不摇动；长表单、正文画布和主栏宽高不动画。

## 交互规范

- **表单**：可见标签优先；placeholder 不能代替标签。预期校验区域可预留一行，但长错误必须自然换行。先持久化/保留草稿，不因组件卸载丢输入。
- **Switch**：只用于立即执行的设置。如果需要点击“保存”才生效，使用 Checkbox 或 RadioGroup，避免造成已经保存的错觉。
- **Tabs**：关联 panel 并有键盘切换；不把所有 segmented group 都改成 tablist。路由导航也不能用假 Tabs 代替链接。
- **Dialog**：简单确认与长编辑表单共用呈现框架。危险确认默认聚焦安全操作；Escape 等同取消。未保存内容的关闭仍经过业务离开保护。
- **浮层**：同层同一时刻一个主要弹层；关闭只处理最内层。嵌套选择器不得误关父 dialog。编辑器工具菜单不能抢走正文选区。
- **反馈**：成功简短，错误可重试；保存失败、权限缺失和确认结果持续可见。撤销通知持有原有操作身份，不被普通通知替换。
- **小屏**：表单纵向排列；长编辑 Dialog 可变全屏 Drawer，但草稿/选区不重建。只有一个主要内容面。所有关键动作都无需 hover。

## 迁移范围与优先级建议

这部分是后续范围建议，不是已经批准执行的实现计划。

1. 先确立主题映射、字段、Button、Select、Checkbox、Switch、Textarea 与组件来源登记；用收集工作台与设置作为样板。
2. 然后统一 Dialog / ConfirmDialog、Popover / Menu / Tooltip 和反馈；覆盖所有原生与自建浮层。
3. 再应用到搜索、助手、认证、导入导出等业务组合。保持公开接口和现有业务状态，不重写内容、检索或 Agent 引擎。
4. 最后处理编辑器工具、树行和媒体的专用适配，以及扩展 popup 的轻量复用。编辑器相关修改单独提供真实浏览器和输入证据。

每个迁移区域完成后只有一个公共组件入口；移除对应旧外观，不永久保留两套运行时视觉分支。保留明确登记的平台语义和专用控件例外。

## 验收与本轮交付边界

### 将来产品迁移的验收

- 所有使用点都有归属；原生保留项有明确用途。颜色、尺寸、圆角、焦点、错误、忙碌和选中态一致。
- 浅色/深色、320/375/768/1024/1440px、粗指针、减少动态效果与 200% 文字放大可用；普通文字 4.5:1，功能边界和图标 3:1。
- Select / Combobox、Tabs、Checkbox / Switch、嵌套浮层可全键盘操作；返回焦点、原生表单、自动填充与禁用项得到验证。
- 对相应区域执行组件测试、Web 类型检查及真实浏览器回归；改变编辑焦点/输入顺序时验证 Tiptap、保存和选区。自动化不替代物理中文输入法验收。
- 不把截图和设计预览当作当前产品验收，不把建议显示为写入成功。

### 本轮实际交付

- 当前代码盘点与覆盖地图；统一的组件目录、来源边界、状态、尺寸、交互与迁移建议。
- 可交互的组件预览：既有 BeUI Button / SegmentedControl 与官方来源 Input / Select / Checkbox / Switch 的适配候选；Textarea、状态条和原生 Dialog 展示目标呈现规范。
- 预览源码与运行产物位于本聊天的可视化目录，未接入产品构建；没有业务请求或真实数据写入。
- 不修改现行产品文档来宣称迁移完成，不提交 Git、不更新数据库、不部署。

### 本轮预览验证记录

2026-10-06 在本地 Chromium、静态示例预览中完成：Select 方向键、循环选择、跳过禁用项、Enter、Escape 与返回焦点；Checkbox 半选/全选；Switch 空格键；Input 错误关联及聚焦；原生确认弹窗的安全默认焦点、取消与返回；两个预览分组的 320/375/768/1024px 无横向溢出；深色和减少动态效果。未出现浏览器运行错误。

另外检查了保留现有 reset 时的原生按钮内边距，修正候选 Checkbox 的显式零内边距，避免选中图标被压缩。候选按项目实际环境适配，不能假设上游依赖的 Preflight 已存在。

以上只验证设计候选。复杂 Portal/嵌套浮层、typeahead、200% 文字放大、完整业务回归、真实客户端及物理中文输入法不包含在这次预览验证中。

## 来源

- [BeUI 官方组件目录](https://beui.dev/components/motion)
- [BeUI 官方 Agent / Registry 文档](https://beui.dev/docs/ai-agents)
- 官方 registry `select`、`input`、`checkbox`、`switch`、`tabs` 于 2026-10-06 查询；候选适配保留原始来源与 MIT 声明。
- [当前开发约定](../../development.md#前端样式)、已有 BeUI 适配记录（`apps/web/src/ui/beui/README.md`，旧目录已移除，历史内容见 Git）
