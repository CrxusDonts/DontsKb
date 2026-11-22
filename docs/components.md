# 公共组件与主题

> 历史文档，已被[设计系统说明](design/design-system.md)取代。以下仅保留当时的方案、来源与验收记录，不代表当前界面或执行授权。

[文档导航](README.md) · [开发指南](development.md)

Web 与 Tauri 桌面使用同一 Web UI。扩展 popup 直接消费公共工作区包 `@dontskb/ui`，不导入 Web 内部源码。Web `src/ui/` 是稳定的转发入口，业务状态仍留在 feature。

## 来源与样式

BeUI 源码适配、MIT 许可证和获取摘要见 来源记录（`packages/ui/src/beui/README.md`，旧目录已移除，历史内容见 Git）。普通 Select 已替代 Radix Select；定位复用 Floating UI，表单、键盘、空值、IME、disabled 与嵌套弹层由项目适配补齐。

唯一颜色来源为历史文件 `packages/ui/src/tokens.css`（已移除，现由 [theme.css](../packages/ui/src/kit/theme.css) 承载），[Tailwind 映射](../packages/ui/src/tailwind.css)提供语义类；Web 的同名文件只转发。保持不启用 Preflight。标准控件最小 40px，工具栏紧凑控件 32px，触摸命中至少 44px。暗色通过 `data-theme`，动效服从 reduced-motion。

采用 Pure 参考中的浅冷灰画布、蓝灰强调色和克制分隔；不引入 Astro 或另一套组件库。画布用 base，卡片/浮层用 raised，选择集合用 selected；查看中的条目保留轻边界，与勾选状态区分。普通文字对比度至少 4.5:1，必要控件边界和焦点至少 3:1；装饰分隔使用 subtle，Input/Select/Checkbox 使用 control。圆角采用 6/8/12/16px，阴影只用于浮层。

界面文字通常 13–14px，辅助文字 12px，元数据至少 11px，使用 rem 支持 200% 文字放大。正文默认 16px / 1.9，标准正文约 680–760px，宽版和字体偏好继续保留。图标按钮使用公共 IconButton；已有固定尺寸的图标按钮需去除文字按钮 padding，避免 SVG 被挤压。

## 使用规则

| 用途 | 公共入口 | 业务责任 |
| --- | --- | --- |
| 操作 | Button、IconButton、ToolbarButton | 异步 busy、权限、编辑器选区 |
| 文本字段 | Field、Input、Textarea | 草稿、校验、自动填充、保存 |
| 少量固定选项 | Select | string value、option 声明、空值含义 |
| 模型、标签、语言 | Combobox | 加载目录、未知当前值保留 |
| 页面目标 | PagePicker、pagePaths | 页面 ID、完整层级路径、根目录选项 |
| 提交选项/集合 | Checkbox | checked、mixed、业务集合；保留 native name/value |
| 即时偏好 | Switch | 即时写入与失败恢复；待保存设置继续 Checkbox |
| 内容面板 | Tabs | 关联 panel ID；自动选择、方向键与 Home/End |
| 值/模式切换 | SegmentedControl | pressed 选择组，与 Tabs 分开 |
| 浮层 | Dialog、DialogFrame、DialogSurface、PopoverSurface、MenuSurface、TooltipSurface | 守护草稿、编辑书签、树定位和关闭策略 |
| 反馈 | InlineNotice、Badge、Status、ToastNotice、LoadingPlaceholder、EmptyState | 真实阶段、错误恢复、通知时效及撤销回执 |

Field 用 render props 给控件关联 label、description 和 error。Input/Textarea 保留 DOM onChange/ref；不可转换成丢失原生事件的字符串回调。Textarea 的 `plain` 用于自动高度页面标题；助手输入使用 AgentPrompt 的原生 textarea，保留专用排版。

Dialog 管理受控的原生 show/close 及 React 更新后的焦点返回。DialogFrame 为媒体、HTML、图表及收集草稿提供公共原生表面，由已有业务控制器管理生命周期。DialogSurface 为现有原位 modal 保留已有关闭与焦点控制；不把丢弃草稿、取消任务放入公共 UI。菜单/选择器的 Escape 优先关闭最内层；组合输入不触发方向键或确认命令。

普通通知按 topic 替换；持久错误等待用户处理。撤销通知继续由删除/导入等回执持有，不进入普通通知 store，也不因新通知丢失恢复能力。

## 引擎与原生例外

- 文件上传与隐藏表单值保持 native input；编辑器的 contenteditable、色值输入、Tiptap 节点控件及媒体画布保留专用事件。
- Headless Tree/dnd-kit 的树行、折叠与拖动句柄保留引擎 DOM 契约；普通菜单项消费 MenuItem。
- slash/internal-link 搜索项保留 editor command/listbox 协议；Agent 会话使用 BeUI Message/Message Scroller/Prompt Input，事实来自单一运行 hook，正文使用独立安全 Markdown。
- 图片预览触发器、缩放画布与 Tauri 系统窗口保留专用布局。专用 CSS只管理正文、几何、媒体、滚动和复杂引擎；公共外观使用 Tailwind。

## 验证

公共契约测试位于 Web `tests/unit/ui/`；设置、搜索、导出、收集和编辑器保留业务回归。隔离浏览器夹具 `component-system-fixture.spec.ts` 使用真实公共组件，覆盖 320/375/768/1024/1440px、暗色、reduced-motion、200% 文字、搜索选择及嵌套焦点；编辑器布局测试补充书签、正文焦点和菜单。测试只使用内存夹具，不连接日常数据库。Pure 全站验收补充 1920px、200% 长标题/模型名称、控件对比度及扩展真实产物测试；实际范围和限制见[迁移验收报告](superpowers/reports/2026-10-06-pure-workspace-style-acceptance.md)。

## 文档顶栏

浏览模式只显示位置、模式切换和页面操作，不为隐藏的编辑工具栏留空行。进入编辑后直接显示常用命令，高级命令保留在“更多”中；手动收起和展开保持左侧位置。模式切换复用同一编辑器，并保留已有阅读锚点和选区处理。收藏使用公共 IconButton，18px 星标禁止收缩，桌面命中至少 32px，窄屏与触摸至少 44px。

## 工作区底部工具

文档和收集箱侧栏底部统一提供“设置与帮助”，下方说明“个人工作区”。菜单使用公共 BeUI MenuSurface / MenuItem，按工作区（设置、回收站）、帮助（键盘快捷键）、登录会话分组，退出登录单独放在最后。统一回收站内切换页面和收集；收集筛选栏不再提供重复的回收站入口。侧栏收起后，桌面顶栏提供同一菜单的紧凑入口；手机从页面列表或整理筛选抽屉访问。

打开菜单聚焦第一个可用项，方向键与 Home / End 导航，Enter 执行，Escape、离开菜单的焦点和外部点击关闭。组合输入期间的 Escape 不关闭弹层。执行操作前先关闭菜单、聚焦持久入口，再打开目标弹窗，使弹窗关闭后能正确返回焦点；手机嵌套菜单的 Escape 不关闭外层抽屉。设置继续经过离开保护并保存阅读位置，退出登录继续使用现有会话与草稿保护。筛选区和页面树自行滚动，底部工具保持可达，短视口菜单限制高度并允许滚动。

## 账号偏好反馈

设置的主题、正文字体和正文宽度沿用公共分段按钮与 Tailwind，账号偏好加载完成后启用。选择即刻生效并自动保存；保存中仍可继续选择，最新操作顺序进入队列。通用区提供具名的状态区域，分别说明读取、保存、服务器确认和错误；错误显示重试入口，不把本地缓存视为保存成功。模型服务配置继续使用显式“保存更改”，加密密钥提示仅出现在 AI 与助手区。

## Agent 对话组件

公共 `agent-*` 入口适配 BeUI Message/Bubble、Message Scroller、Prompt Input、Streaming Response、Citations、Agent Activity、Todo List、Tool Result、Approval Card 和 Code Block。面板入口只组合 controller 与 shell；生成/核对/补齐/未完成状态来自服务端，同 Run 使用稳定消息行。滚动由单一 Scroller 管理历史锚点和每会话位置，阅读旧消息时不自动跟随。

顶栏下方仅两行任务摘要，详细计划进入 transcript；来源和执行过程默认折叠。审批表面受控，最终预览、完整目标草稿检查、媒体就绪和原提案回执核验仍属业务层；暂不应用关闭预览并保留建议，拒绝建议是独立明确动作。正式助手回答才显示复制动作。代码默认安全纯文本，Web 仅在围栏代码出现时按需加载现有 lowlight；公共 UI 不依赖 Shiki 或业务 API，也不读取远程 favicon。

本次实现证据与未验收项见 [BeUI Agent 验收报告](superpowers/reports/2026-10-07-beui-agent-ui-acceptance.md)。
