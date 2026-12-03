# 轻透暖纸设计系统（Light Editorial Paper · 方案 2）

以极轻透暖纸（Light `#FCFAF6`）、暖黑炭（Dark `#141312`）、高对比墨黑主操作（`#1A1918` / `#F2EFEA`）与 **1% 赤陶点缀（Terracotta Accent `#C4573A` / `#DF7358`）** 构建安静、去边框杂音（de-border-soup）的写作与思考工作区；开发环境可直接访问无需登录的 `/dev/design-system`（`?theme=light` / `?theme=dark`）。

> **1% 赤陶强调规则**：`--kb-primary` 承担墨黑高对比主要行动按钮与控件选中态；`--kb-accent` / `--kb-accent-soft` / `--kb-accent-fg` 仅用于极克制的 1% 编辑部点缀（光标 `caret-color`、正文链接与行内代码、待确认/高优先级状态徽标），避免大面积红棕色块喧宾夺主。

## Token

权威定义在 [theme.css](../../packages/ui/src/kit/theme.css)。表内名称均带 `--kb-` 前缀；颜色对应同名的 `kb-*` Tailwind 颜色。

| 名称 | 浅色 | 暗色 | 用途 |
| --- | --- | --- | --- |
| `paper` | `#fcfaf6` | `#141312` | 主工作区与编辑纸面底色 |
| `sidebar` | `#f5f3ee` | `#100f0e` | 左侧导航栏与轻分组底色 |
| `panel` | `#f9f7f3` | `#121110` | 右侧详情与工作台面板底色 |
| `surface` | `#ffffff` | `#1c1b19` | 卡片、输入框聚焦与弹窗实色表面 |
| `subtle` | `#f1efe9` | `#22201d` | 次级浅底与禁用/空态衬底 |
| `shell-from` | `#f5f3ee` | `#100f0e` | 外壳渐变起点（兼容入口） |
| `shell-to` | `#fcfaf6` | `#141312` | 外壳渐变终点（兼容入口） |
| `fg` | `#181816` | `#f2efea` | 正文与主墨色 |
| `fg-muted` | `#66635c` | `#9a958c` | 次级文字与图标墨色 |
| `fg-faint` | `#9b968d` | `#68635b` | 装饰性/元信息文字 |
| `primary` | `#1a1918` | `#f2efea` | 墨黑主要操作与选中控件 |
| `primary-hover` | `#312f2c` | `#e2ddd5` | 主要操作悬停 |
| `on-primary` | `#ffffff` | `#141312` | 墨黑主按钮上的文字 |
| `accent` | `#c4573a` | `#df7358` | 1% 赤陶点缀（光标、链接、流式指示点） |
| `accent-soft` | `#f9ede9` | `#2a1e1b` | 赤陶点缀浅底 |
| `accent-fg` | `#9e3e26` | `#eea08c` | 赤陶浅底上的文字 |
| `tint` | `#f1efe9` | `#252320` | 中性暖纸浅底选中态 |
| `tint-fg` | `#181816` | `#f2efea` | 中性暖纸浅底上的文字 |
| `line` | `#ebe8e1` | `#262421` | 1px 发丝线与轻分隔线 |
| `line-strong` | `#ddd8ce` | `#36332e` | 悬停/聚焦分隔线 |
| `control` | `#dfdbd2` | `#302d29` | 表单控件聚焦描边与开关未选中轨道 |
| `hover` | `rgb(24 24 22 / 0.042)` | `rgb(242 239 234 / 0.055)` | 通用列表与图标按钮悬停底 |
| `ring` | `rgb(26 25 24 / 0.14)` | `rgb(242 239 234 / 0.22)` | 焦点光圈 |
| `overlay` | `rgb(255 255 255 / 0.96)` | `rgb(28 27 25 / 0.96)` | 轻量菜单底色 |
| `float-bg` | `#1a1918` | `#24221f` | 暗底浮动工具条、Tooltip 与通知底色 |
| `float-fg` | `#fcfaf6` | `#f2efea` | 暗底浮动提示前景文字 |
| `code-bg` | `#1b1a18` | `#100f0e` | 代码块与沙箱终端背景 |
| `code-fg` | `#efece6` | `#eae5dd` | 代码块前景文字 |
| `code-head` | `#24221f` | `#191816` | 代码块头部栏底色 |
| `code-muted` | `#9a958c` | `#878178` | 代码块头部元信息文字 |
| `danger` | `#c0392b` | `#e67e73` | 失败与危险文字 |
| `danger-tint` | `#fdf0ee` | `#2e1b19` | 危险浅底 |
| `warning` | `#b35c0e` | `#e5a55a` | 警告与未保存文字 |
| `warning-tint` | `#fef5e7` | `#2b2116` | 警告浅底 |
| `success` | `#2c6e49` | `#74c198` | 成功与苔藓绿新增文字 |
| `success-tint` | `#ecf6f0` | `#182920` | 成功浅底 |

| 名称 | 浅色 | 暗色 | 用途 |
| --- | --- | --- | --- |
| `radius-menu-item` | `8px` | 同浅色 | 菜单项、小号图标按钮、徽章与分段滑块 |
| `radius-control` | `10px` | 同浅色 | 按钮、输入框与分段轨道 |
| `radius-card` | `14px` | 同浅色 | 卡片与内容分组 |
| `radius-surface` | `16px` | 同浅色 | 弹出菜单、Popover、内容面与浮动通知条 |
| `radius-dialog` | `18px` | 同浅色 | 对话框与抽屉 |
| `shadow-card` | `0 1px 4px rgb(24 22 18 / 0.04), 0 0 0 1px rgb(24 22 18 / 0.04)` | `0 1px 3px rgb(0 0 0 / 0.28), 0 0 0 1px rgb(255 255 255 / 0.06)` | 卡片、次要按钮与分段滑块弥散微阴影 |
| `shadow-surface` | `0 2px 10px rgb(24 22 18 / 0.045), 0 0 0 1px rgb(24 22 18 / 0.045)` | `0 4px 16px rgb(0 0 0 / 0.36), 0 0 0 1px rgb(255 255 255 / 0.065)` | 内容面静谧微阴影 |
| `shadow-composer` | `0 6px 24px rgb(24 22 18 / 0.06), 0 1px 3px rgb(24 22 18 / 0.04), 0 0 0 1px rgb(24 22 18 / 0.06)` | `0 10px 30px rgb(0 0 0 / 0.48), 0 0 0 1px rgb(255 255 255 / 0.08)` | 悬浮输入区（Composer）弥散阴影 |
| `shadow-overlay` | `0 18px 44px rgb(24 22 18 / 0.11), 0 4px 12px rgb(24 22 18 / 0.05), 0 0 0 1px rgb(24 22 18 / 0.05)` | `0 20px 48px rgb(0 0 0 / 0.58), 0 0 0 1px rgb(255 255 255 / 0.08)` | 浮层与模态框 |
| `dur-fast` | `110ms` | 同浅色 | 悬停与控件过渡 |
| `dur-overlay` | `140ms` | 同浅色 | 浮层淡入与轻微上移 |
| `dur-panel` | `220ms` | 同浅色 | 面板动效预设 |
| `ease-out` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | 同浅色 | 缓动 |
| `blur` | `6px` | 同浅色 | 下拉菜单轻磨砂 |
| `scrim` | `rgb(24 20 18 / 0.32)` | `rgb(8 7 6 / 0.62)` | 模态遮罩 |
| `blur-scrim` | `3px` | 同浅色 | 遮罩背景模糊 |

`font-kb-ui` 使用本地系统字体：`-apple-system, BlinkMacSystemFont, "Inter", "PingFang SC", "Noto Sans SC", "Hiragino Sans GB", sans-serif`，`font-kb-serif` 使用 `"Songti SC", "STSong", "Noto Serif SC", Georgia, serif`，`font-kb-mono` 使用 `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`，不请求远程字体。文章标题 28px/650（展示/书桌衬线标题 30–32px），面板标题 17px/600，正文 16px/1.8，界面文字 13px，辅助文字 12px。

## 使用规则

- 新组件只用 `kb-` 名称（例如 `bg-kb-paper`、`bg-kb-sidebar`、`bg-kb-surface`、`text-kb-fg`、`border-kb-line`、`border-kb-line-strong`、`rounded-kb-control`），颜色、圆角、阴影、时长从 `--kb-*` 读取，不写裸色值。
- 按钮使用编辑部 `8px` 圆角（`rounded-kb-control`），次要按钮采用 `bg-kb-surface` + `border-kb-line` 发丝线框；标签/徽章采用 `6px` 圆角（`rounded-kb-menu-item`）配语义发丝线；分段控件与胶囊标签栏使用 `bg-kb-sidebar` 轨道与 `bg-kb-surface` 滑块。
- 表面层级优先使用 `1px` 发丝线无缝分栏（`bg-kb-sidebar` / `bg-kb-paper` / `bg-kb-panel`）替代重梯度背景与多层悬浮白卡；弹窗、Sheet、Popover、Select 与命令面板使用实色 `bg-kb-surface`；Tooltip 与浮动通知条使用 `bg-kb-float-bg` / `text-kb-float-fg`；`kb-glass` 仅保留给下拉菜单与轻量浮条并保持高不透明度，减少透明或强制配色下自动退回实色。
- 状态色必须配文字，例如“未保存”“失败”“已保存”；图标按钮必须通过 `label` 提供可访问名称，并由调用方包裹 `Tooltip`。
- 使用 `pointer-coarse:min-h-11`，图标按钮同时用 `pointer-coarse:min-w-11`，确保粗指针下触控目标至少 44px。
- 尊重 `prefers-reduced-motion`、`prefers-reduced-transparency` 和 `forced-colors`。浮层减少动效时不播放动画，减少透明或强制颜色时取消磨砂。
- 主题由根元素的 `data-theme` 控制。画廊临时覆盖主题，卸载时调用 `applyTheme()` 恢复账号/本地偏好，不持久化示例选择。不启用 Tailwind Preflight。

## 交互动效

| 操作 | 用户看到的变化 |
| --- | --- |
| 在知识库、收集、Agent、博客、设置间导航 | 外壳保持原位，新目的地的内容短距离进入。切换文章、会话、材料或设置分类时，过渡限定在发生变化的区域。 |
| 展开或收起侧栏 | 宽屏的面板从相应边缘展开，主内容随分隔线让出或收回空间。窄屏抽屉沿打开方向返回。切换同栏中的条目时，栏宽保持稳定。 |
| 切换标签或分段控件 | Web 的选中底色或下划线从上一项滑向新项，键盘焦点随选择立即移动。Flutter 的目的视图在原位短距离移入。 |
| 展开一组内容 | 标签、会话分组、设置详情等在触发按钮旁展开或收起。收起时，里面的控件退出键盘导航。 |
| 打开浮层 | 菜单、弹窗、抽屉按各自的定位出现。Web 共享浮层支持退场，抽屉的运动方向来自其所在边缘。 |

以当前页面、条目或展开状态的变化触发动效，缓存命中时也会播放。后台刷新和正文输入保留当前视图。连续操作直接转向最新目标。短控件过渡使用 `dur-fast` 与 `dur-overlay`，面板展开使用 `dur-panel`。尊重系统减少动态效果偏好，直接显示终态。

## 等待反馈

| 场景 | Web 和原生客户端的显示规则 |
| --- | --- |
| 首次打开文章或列表 | 按内容形状预留骨架。已有内容在刷新时保留，当前请求的反馈放在触发位置。 |
| 保存、重试等按钮操作 | 在原按钮中心显示 16 px 转环。原操作名称供读屏识别，按钮保持原尺寸；已有提交保护、错误和重试入口照常工作。 |
| 读取执行记录、搜索或分页 | 在对应状态文字旁放 16 px 转环；独立居中的等待区域可用 24 px。任务进入暂停或等待确认时切换到相应说明和操作。 |
| 可度量的上传和下载 | 有总量时按实际完成量显示进度；总量未知时使用转环。 |

Web 使用 `@dontskb/ui/kit/spinner`，Flutter 使用 `KbSpinner`。两端沿用 Cuelark 的圆弧形状，轨道为当前前景色的 20%，前景为四分之一圆，每秒匀速旋转一周。骨架每 1.9 秒完成一次明暗变化。启用系统减少动态效果后，保留静态圆弧，骨架停止呼吸。同一等待状态提供一次可读名称，旁边有文字或按钮名称时，转环仅作为装饰。

## 异步导航与读取反馈

点击列表项时，选中态和详情标题立即跟随目标。列表已有标题可以直接显示，正文、附件和编辑操作随当前条目的数据就绪。桌面保留详情栏宽度，窄屏直接打开详情页或对话框。Web 文档还有编辑待保存时，先显示要打开的页面名称，离开检查通过后再切页。

| 入口 | 等待期间的表现 |
| --- | --- |
| 收集箱 | Web 详情栏、窄屏灯箱和 Flutter 详情显示所选卡片标题与骨架，可以继续翻卡或关闭。Flutter 的卡片、历史修订和博客文章复用 `KbDetailLoading`，开启减少动态效果时使用静态骨架。 |
| 搜索和筛选 | 关键词或筛选条件改变即撤下旧结果及其预览入口。同一条件下加载下一页时保留已读条目，在列表末尾显示进度。 |
| 知识库 | Web 切页时，侧栏的历史、引用和反向链接跟随当前页。Flutter 的附件、反向链接和移动页面选择器先打开窗口，再在窗口中读取。 |
| 博客 | 文章列表、标签关联文章和发布预览分别显示自己的读取状态。预览准备期间可以取消，发布仍需在成品预览中确认。 |
| Agent | Flutter 首读历史会话和提案详情时显示进度。Web 材料读取与翻页、任务文件和终端将读取失败显示在对应区域。从卡片或文档进入完整对话时，读取关联内容后再开放发送。 |
| 设置 | 设备列表翻页时保留已读设备，按钮显示加载状态，失败可重试当前页。 |
| Web 窗口和快捷键 | 导入、导出和页面预览首次加载组件时先打开可关闭的窗口。命令面板打开即能输入，扩展工具首次载入时显示骨架。 |

只有成功返回零条记录才显示空态。读取失败在原位置提供重试。切换对象或关闭窗口后，迟到的成功或失败响应均不能替换当前内容或重新打开窗口。

## 组件清单

kit 是 Web、桌面与 Android 共用 Web 界面、浏览器扩展的唯一公共组件来源。统一从 `@dontskb/ui/kit/*` 导入，业务控制器留在各 feature；Web 的 `src/ui` 只保留字段关联、页面选择、通知与离开确认等业务组合。图标从 `lucide-react` 导入，不另建公共控件入口。

导入路径与关键接口如下，原生/Radix props 按对应组件透传。

| 导入路径 | 用途与关键 props |
| --- | --- |
| `@dontskb/ui/kit/button` | `Button`：`variant=primary/secondary/ghost/danger`、`size=sm/md/lg`、`asChild`、`busy`（8px 圆角，secondary 为实底发丝线框）；`IconButton`：`label`、`icon`、`size=sm/md`（6px/8px 圆角） |
| `@dontskb/ui/kit/input` | `Input`：原生输入属性、`aria-invalid`（`bg-kb-paper` 底、`border-kb-control`、8px 圆角） |
| `@dontskb/ui/kit/textarea` | `Textarea`：多行输入、原生属性、`aria-invalid` |
| `@dontskb/ui/kit/combobox` | `Combobox`：可搜索选项、`value`、`onValueChange`、`children`（原生 option）、`searchPlaceholder`；实色 `PopoverContent` + 6px 条目与赤陶勾选标记 |
| `@dontskb/ui/kit/checkbox` | `Checkbox`：`checked`、`mixed`、`onCheckedChange`、`disabled` |
| `@dontskb/ui/kit/switch` | `Switch`：`checked`、`onCheckedChange`、`disabled` |
| `@dontskb/ui/kit/badge` | `Badge`：`tone=neutral/primary/warning/danger/success`（6px 圆角与语义发丝线） |
| `@dontskb/ui/kit/kbd` | `Kbd`：快捷键提示（等宽字体、`border-kb-line`、`bg-kb-sidebar`） |
| `@dontskb/ui/kit/segmented` | `Segmented<T>`：`value`、`onValueChange`、`options`、`aria-label`、`size`；8px 描边轨道 + 6px 滑块，不能取消当前单选 |
| `@dontskb/ui/kit/select` | `Select`、`SelectTrigger/Value/Content/Item`：`value`、`onValueChange`、`size=sm/default`、条目 `value`（实色 `bg-kb-surface` 弹层与赤陶勾选） |
| `@dontskb/ui/kit/dropdown-menu` | `DropdownMenu` 与子组件：触发器 `asChild`，条目 `shortcut`、`tone=danger`（8px 容器 + 6px 条目） |
| `@dontskb/ui/kit/context-menu` | `ContextMenu` 与子组件：右键菜单，条目 `shortcut`、`tone=danger`（实色 `bg-kb-surface`） |
| `@dontskb/ui/kit/popover` | `Popover`、`PopoverTrigger/Content`：轻量浮层，`align`、`sideOffset`（实色 `bg-kb-surface`） |
| `@dontskb/ui/kit/tooltip` | `TooltipProvider`：`delayDuration`；`Tooltip`：`content`、`shortcut`、`side`（`bg-kb-float-bg` 暗底高对比提示） |
| `@dontskb/ui/kit/dialog` | `Dialog` 与子组件：模态对话框，`DialogContent size=sm/md/lg/xl`（12px 圆角、实色 `bg-kb-surface`），始终提供 `DialogTitle`；`showCloseButton=false` 用于自行提供受保护关闭按钮的流程 |
| `@dontskb/ui/kit/sheet` | `Sheet` 与子组件：抽屉，`SheetContent side=left/right/bottom`（实色 `bg-kb-surface`），提供 `SheetTitle` |
| `@dontskb/ui/kit/toast-stack` | `ToastStack`：受控通知条目及关闭回调（`bg-kb-float-bg` 10px 浮条），生命周期由业务通知 store 管理 |
| `@dontskb/ui/kit/toaster` | `Toaster` 与 `toast()`：挂载通知容器，`toast(message, { action: { label, onClick } })` 支持撤销 |
| `@dontskb/ui/kit/tabs` | `Tabs`、`TabsList/Trigger/Content`：`value`、`onValueChange`、`orientation`；列表 `variant=pill/underline`（pill 为 8px 描边轨道，underline 激活态为赤陶主色） |
| `@dontskb/ui/kit/command` | `CommandDialog`：`open`、`onOpenChange`、`title`、`footer`（实色 `bg-kb-surface` 与 2px 赤陶选中竖条）；原语 `Command`、`CommandInput/List/Empty/Group/Item/Separator` |
| `@dontskb/ui/kit/spinner` | `Spinner` 提供 16 / 24 px 转环，独立等待状态通过 `label` 命名。 |
| `@dontskb/ui/kit/skeleton` | `Skeleton`：静默占位骨架块（暖灰微呼吸动画） |
| `@dontskb/ui/kit/cn` | `cn()`：合并条件类名与 Tailwind `kb-*` 冲突类 |
| `@dontskb/ui/kit/motion` | `usePrefersReducedMotion()`：读取减少动效偏好 |

Agent 执行轨迹、推理摘要与工具详情使用 Web Agent 内的 Cuelark 组件。开发图库的执行轨迹示例同样使用局部主题 .cuelark-agent。

## 设置与博客管理

设置页在外壳内容面内铺满高度，顶栏 46px；左侧分类导航宽 190px，右侧内容独立滚动、左右内边距 32px、最大宽 640px。≤840px 时分类导航换为顶部 Select，触发器和选项在组合输入期间不处理 Enter/Escape。当前分类同时通过强调浅底、字重与 `aria-current="page"` 表达。

`SettingsGroup` 使用 `border-kb-line`、14px 圆角和 14px 组间距；可选组标题在卡片上方，12px 次级文字。`SettingsRow` 左侧为 13px 标签及 11.5px 说明，右侧为控件；行内边距 11px × 14px，末行不加分隔。需要展开的表单放在行下方。颜色和控件统一使用 kit 与 `kb-*` token，正文与操作区使用实色背景。

主导航按 Agent、知识库、收集箱、博客排序，Agent 关闭时只隐藏该项；手机另保留搜索入口。博客管理是 `/publishing` 的独立模块，使用 underline Tabs，站点资料保留“基本信息 → 关于 → 预览”的显式发布流程。表单为描边分组卡片，字段标签在上方；未保存状态同时有琥珀色文字。底部操作区右对齐并在内容滚动区底部保持可见。文章列表为分组行，显示真实发布时间（有值时）、状态 Badge、公开/源页面链接和需确认的撤回操作。标签行提供编辑、合并、删除与关联文章，编辑仍需确认具体受影响文章；只有重新发布后才更新公开版本。预览 iframe、发布意图持久化、未知结果恢复与修订契约保持不变。


登录页使用外壳渐变与居中的 360px 内容卡片，输入和按钮使用 kit；提交中禁用凭据控件，组合输入期间阻止 Enter 提交。文章发布弹窗使用 kit Dialog、Input、Textarea、Switch 与 Button，保留“文章信息 → 发布范围 → 预览确认”及结果回执；忙碌或发布结果未知时，关闭、遮罩与 Escape 均不能结束流程，组合输入期间 Escape 不关闭。关闭后焦点返回页面操作入口。

撤销回执 `ToastNotice` 使用 Tailwind 与 kit IconButton 绘制底部居中胶囊提示，与普通通知共享 viewport；到期、重试与回执身份继续由调用方控制。kit 的 Sonner Toaster 面向命令式普通通知，不能接管这些受控回执的生命周期。


## 收集箱

侧栏按整理状态与独立计数、种类、来源与 `#标签` 筛选；主区顶栏显示当前状态，浏览器标题保持“收集箱”。快速收集框与卡片使用 14px 圆角，列表按时间分组、按类型差异展示（图片缩略条、摘录引文竖线、想法多行直出、链接 36px 站点徽标），并展示已关联页面与标签；桌面悬停卡片浮出轻量分拣条（归档 / 关联 / 移入回收站）。选中后显示底部居中的深色批量条，距底部 16px，支持 1–5 张卡片直接交给 Agent 整理；手机仅保留带可访问名称的操作图标。材料与预览对话框为 720px 实色面，手机全屏。

快速收集框独占一行，输入区至少两行、按内容增长至 132px；支持直接粘贴截图、拖拽图片与内联缩略图预览，非破坏性提取行内 `#标签`；附件上传、标签选择、展开完整表单与提交按钮放在底部，宽度足够时显示键盘提示。搜索使用下方独立工具行，避免阅读双栏挤压输入空间。容器统一提供焦点描边与 ring，过渡沿 overlay 时长；初始化用等高占位避免列表跳动。提交按钮使用 primary，提交中显示 spinner 并锁定输入，回执确认后清空并恢复输入焦点，成功提示显示在操作行。未知结果保留原稿并用同一个主按钮核实重试，沿用操作 ID。

收集箱详情使用阅读面板：窗口 ≥1024px 时与可操作的列表并排，宽度为 clamp(420px, 40vw, 640px)；768–1023px 使用最大 640px、至少保留 32px 背景空间的抽屉；手机为整页详情。头部高度 46px，正文内距 16px、分组间距 20px。头部显示种类与真实整理状态，桌面右侧保留关闭按钮，手机使用返回按钮。内容以 16px 标题、12px 日期/来源与 14px/28px 原始正文组织，正文只显示一份；存在同链接历史卡片时显示轻量重复提示。网页元数据独立显示，标题与当前标题相同时不重复。

紧凑详情默认阅读备注，标题旁的编辑按钮或“添加备注 / 编辑备注”进入明确编辑态，原有标题/备注保存、冲突与离开保护继续生效；独立标签区块支持增删卡片标签，关联页面下方展示虚线“可能相关”建议芯片供一键关联。底部操作区固定在滚动区底端：阅读态突出“用 Agent 整理”，并排外露“关联已有页面”与“归档”图标按钮；直接转换称为“直接生成文章预览”，与追加及危险操作放在更多菜单。编辑态仅显示取消与保存，保存中显示 loading，失败保留表单。关联页面仍使用 tint 胶囊与键盘可访问的取消关联动作。

并排面板与 Sheet 由外壳统一决定，窄屏详情替换列表视觉但保留列表节点与阅读位置。外壳侧滑沿用 220ms 面板预设，卡片内容使用短淡入，备注编辑区以 180ms 高度/透明度过渡；减少动态效果时停用这些动画。菜单进入对话框时先恢复稳定触发器，再打开对话框，关闭后恢复正确焦点。批量条遵循本节前述规则，暗色下使用深色 subtle 背景配 fg 文字。

卡片详情与 Agent 共用同一个侧栏和遮罩，160ms 交叉淡入并轻移 6px；详情表单保持挂载，隐藏层与退出层立即停止接收交互。关闭 Agent 返回原卡片，焦点回到“用 Agent 整理”。网页信息读取中使用旋转状态图标，失败时使用 subtle 状态行和 kit“重新读取”按钮，整理入口始终可用。

主导航在悬停或聚焦时通过路由 `intent` 预加载目标分包。工作区模块、Agent 会话和设置分类切换沿用上文的局部内容过渡，目标页面的数据就绪即可操作。


## 迁移

组件统一从 `@dontskb/ui/kit/*` 导入，旧公共组件入口与旧图标依赖已移除。页面路径、页面选择、字段与业务通知控制器保留在 Web 的 `src/ui`；搜索选择和受控通知呈现由 kit 提供。Web 的全局规则统一在 `apps/web/src/styles/base.css`，正文与 ProseMirror / NodeView 内部规则统一在 `features/editor/editor-content.css`；组件布局和状态使用组件自身的 Tailwind 类。旧 `-fidelity` / `-redesign` 及组件 CSS 已移除。`packages/ui` 的 `tokens.css` 与 `tailwind.css` 仍为尚未迁移的工具类调用方提供兼容别名；新增规则只使用 `--kb-*`。旧设计文档文首标记为历史记录，不能作为当前组件或布局的实现依据。


## 编辑页

文章打开即可编辑；只读用于历史、回收站、恢复对比和被禁用的编辑会话。内容面使用实色 `kb-surface`。正文默认 680px，16px/1.8；标题 28px/650、字距 -0.01em；二级标题 19px；元信息 12px、`text-kb-fg-muted`，引用与反向链接点击打开详情栏。内容区顶部 36px，左右桌面 40px、手机 20px；手机正文与标题左对齐，不为块控件预留轨道；点按正文块后以浮层显示插入与拖动入口，组合输入期间不显示该浮层。

选中文字时出现 `kb-glass` 格式工具条：段落类型、加粗、斜体、链接、引用、更多格式、问 Agent（能力开启时）。容器描边 `kb-line`、圆角 12px；按钮高 28px、圆角 7px，激活态为 `kb-tint` / `kb-tint-fg`。组合输入期间隐藏，不打断输入；Escape 关闭并保留编辑焦点。

选区工具条、链接编辑框、表格与块菜单在文字旁原位淡入。用键盘打开子菜单时，焦点立即进入目标控件。快速切换菜单时，焦点跟随新打开的菜单。Flutter 内嵌编辑器的斜杠和内链候选保留滚动位置，方向键切换时只有当前选项的底色变化。

移动段落、多块或媒体时，在新位置短暂描边。继续编辑或撤销会清除标记。开启减少动态效果时显示静态描边。代码块展开及图表源码与预览切换只让新出现的区域短暂淡入，保留原有可编辑节点与光标。

查找面板随写作区滚动固定在顶部。输入查询词时显示匹配数和静态标记。操作“上一处”“下一处”或替换当前后，目标文字短暂加深。滚动为面板和命中行留出可见空间，查找可以连续用键盘操作，Escape 返回正文。开启减少动态效果时保留当前命中的轮廓。

| 操作 | 入口 |
| --- | --- |
| 撤销、重做 | ⌘/Ctrl+Z、⌘/Ctrl+Shift+Z；手机顶栏“更多” |
| 正文、标题、引用、列表、代码块 | 选区工具条“段落类型” |
| 加粗、斜体、链接、引用 | 选区工具条主按钮 |
| 下划线、删除线、行内代码、高亮、颜色、对齐、清除格式 | “更多格式” |
| 表格、图片、附件、HTML、Draw.io、Mermaid、分栏、折叠、提示块、分隔线 | 行首 `/` 插入菜单 |
| 表格增删、合并与单元格样式 | 表格工具条 |
| 取消折叠并保留正文 | 折叠块的块操作菜单 |
| 查找与替换 | 编辑器内 ⌘/Ctrl+F；顶栏“更多” |
| 发布、导出、移动、复制链接、历史 | 顶栏“更多” |

块外框使用 `kb-line` 描边、10px 圆角；选中态为 2px `kb-primary` 轮廓、2px 偏移。悬停操作条与表格工具条共用 kit 控件，空态用 `kb-subtle` 实色底，上传、保存与错误状态始终配文字。

### 媒体与嵌入块

- 媒体外框与预览使用 10px 圆角、`--kb-line` 描边和实色 `--kb-surface`；选中轮廓为 `2px solid var(--kb-primary)`，外偏移 2px。尺寸手柄为 10px 强调色圆点、2px 白描边，保留独立的大触控命中区、预览与单次提交/撤销。
- 块排版浮条采用 kit Button、Lucide、`kb-glass`、12px 圆角和 `--kb-shadow-overlay`。图片设置改为 kit Popover、Input、Segmented，支持宽度预设、对齐、块高度、替代文字和替换文件；Popover 在 `.workspace-main` 与视口内避让。
- 附件为单行卡片，按类型显示 FileText/FileArchive，文件名 13px，体积 12px 次级文字，右侧下载。上传占位与取消沿既有控制器，只覆盖外观。
- 图片查看器使用 kit Dialog，深色画布、右上关闭和 ZoomIn/ZoomOut/RotateCcw；保留焦点返回、Escape、滚轮/手势缩放与原始大小。Portal 挂载后才测量画布与建立滚动锁。
- Draw.io 预览为实色，编辑按钮 secondary、小号；空态有图标、文字与创建按钮。现有原生“放弃修改”确认仍在顶层，`styles/base.css` 显式允许该确认接收指针事件，避免 kit 模态的 body 指针限制拦截确认。父对话框将 Escape 的取消事件交给已有的顶层确认，避免一次 Escape 同时关闭确认与编辑器。
- HTML 使用 kit Dialog（最大 1100px，手机全屏）、Tabs、Input、Textarea、Checkbox 与 DropdownMenu。源码/预览通过 TabsContent 关联标签，保留挂载；桌面左右、手机上下排列。草稿队列、提交/取消、上传恢复和账号隔离沿用原实现。
- `html-runtime.ts`、runtime host、隔离脚本、sandbox 与授权资源生命周期不变；`html-preview.tsx` 只更换外框、状态层样式和重试按钮。


### 历史与审阅

历史列表使用两行版本项：13px 时间与来源 Badge、修订号；选中项使用 `kb-tint`。宽审阅采用 kit Dialog，宽度 `min(1100px, 100vw - 32px)`、高度 `min(86dvh, 820px)`，左栏 260px，右栏“差异 / 全文”；手机全屏，版本选择改用 Select。恢复需要独立确认。冲突与草稿对比采用同一实色外观，保留另存、使用服务器版本、稍后处理三个动作。

差异中删除内容为 `kb-danger-tint` 并加删除线，新增为 `kb-tint`；块级差异左侧 3px 色条，配“新增 / 移除 / 修改 / 移动”文字，不能仅靠颜色区分。来源标签只展示 API 实际返回的字段；Java 仅返回保存时间与检查点时间时显示“自动保存 / 手动版本”，不推断 Agent 或恢复来源。


## Agent 完整页与面板

模型选择器位于输入区底部右侧发送操作旁，使用胶囊 ghost 小按钮、当前模型名与下拉箭头，当前菜单项带勾选标记。读取和切换中使用 spinner，切换只暂时禁止发送，保留输入和停止操作。失败以按钮旁的“切换失败”和菜单内的重试入口表达；不为正常切换展示整条警告。窄屏模型名可缩短，失败状态和发送操作保持可见，减少动态效果时停用旋转。

完整页复用外壳侧栏上下文区显示实体卡片风格的“新对话”、融入外壳渐变的通透搜索框（有会话时展示）与紧凑本地日历分组会话；选中态采用与主导航一致的实体浮起卡片。待确认数使用 warning 语义胶囊与琥珀圆点，运行中使用 tint 胶囊与呼吸点（尊重 `prefers-reduced-motion`）。主区顶栏为 44px 极简栏，空态隐去底部分隔线保持整页素纸感，对话态显示发丝底边，左侧为 13.5px 会话标题，右侧仅放置轻量会话用量 Info 弹窗按钮与按内容语义按需出现的右侧画布切换胶囊（`产物 · N` / `审阅 · N` / `文件 · N`）；纯问答对话不显示任何右侧栏开关，界面彻底退役“工作台”心智与措辞。对话流与输入区共用最大 740px 的居中容器。

右侧分栏采用 Claude Artifacts + Antigravity 审阅画布双层头部结构（`bg-kb-panel` 底衬托 `bg-kb-surface` 实色纸面预览卡，窄屏自动切为右滑 Sheet）：主头部 44px，左侧展示当前对象图标与文件名/标题，中间对支持双视图的产物（HTML、SVG、Markdown、CSV）提供 `预览 | 源码` 分段切换，右侧提供赤陶主色 `写入文章` 下拉按钮与轻量图标按钮（`复制`、`下载`、`关闭`）；次级 36px 上下文条仅在存在多视图、多产物或多任务时出现，左侧仅展示非空的下划线迷你标签（`产物 (N)` / `审阅 (N)`、`文件 (N)`、`终端 (N)`，输入文件与参考材料统一收拢至 `文件`，不渲染空分类标签），右侧放置紧凑产物切换芯片与多任务切换器。图片与 SVG 预览卡内置内联缩放/适应画布控件与背景切换（严格走 `<img>` 渲染，不内联不可信 SVG DOM）。

完整页空态采用居中聚焦的 Hero 布局（使用 `my-auto` 保证小屏与软键盘弹起时可滚不裁切）：顶部为赤陶轻徽标、衬线主标题“今天想完成什么？”与单行情境副标题，正下方放置居中的 18px 圆角浮起白底 Hero `AgentComposer`（首次无会话时亦可直接选模型、输入并提笔即发，自动建会话并提交首条任务），下方排列 3–4 个轻量圆角胶囊快捷建议（点击仅填入草稿不直接发送）与单行能力提示；进入对话后输入框自然落回底部，滚动容器保留 `pb-24` 底部留白，距底超过 `140px` 才显示“回到最新”悬浮胶囊，避免遮挡末尾交互卡底部操作区。

Agent 面板沿用外壳 340px 右侧位置，头部高 44px（浅色 `#F7F4EF` / 暖深炭 `#161412` `bg-kb-panel`），包含带当前勾选的会话 DropdownMenu、直达 `新对话`、`展开为完整页` 与 `关闭 Agent`（⌘J）。窄屏使用外壳 Sheet，与详情栏共用位置。完整页与面板共用 `AgentConversation`（完整页传 `layout="page"`，面板沿用默认 `layout="panel"` 与卡片整理态）。输入框采用 18px 圆角实底 `bg-kb-surface` 卡片与静谧微阴影：存在可引导的运行任务时，卡片顶部内嵌一条 34px Codex 风格控制条，提供 `插入引导 | 加入队列` 分段切换及单行行为说明（“发送后将调整当前任务方向” / “发送后将在当前任务完成后执行”）；上方按需收拢任务目标/快捷附加条与统一高度的附件、选区和技能芯片，中间最多 8 行输入（上限 184px），底部左侧为 `+` 添加菜单（上传本地文件、添加页面、添加收集卡片、使用技能）与外露“技能”直达入口，右侧为模型胶囊与停止/发送按钮；页面与收集卡片合计最多 5 个，显式挂载的技能最多 5 个。选区芯片绑定原页面，发送时转为 goal 中的 Markdown 引用。

### Agent 技能设置与选择器

「设置 → Agent → 技能」沿用 `SettingsGroup` 与 `SettingsRow` 分组呈现：**内置技能**展示只读 `Badge`、简介、附带文件数、「查看」弹窗与启用 `Switch`；**我的技能**展示来源与附带文件数、启用 `Switch`、「编辑」与需二次确认的「删除」。顶栏提供「导入技能」（本地 `.md`/`.zip` 拖拽上传或公开 HTTPS `SKILL.md` 链接）与「新建技能」。编辑弹窗使用 kit `Dialog`、`Tabs`、`Segmented`、`Input` 与 `Textarea`，支持「表单模式 / 原始 `SKILL.md`」切换及 `references/*`、`scripts/*` 附带文件管理；内置技能弹窗只读展示并提供一键复制。Composer「+ → 使用技能」采用 `CommandDialog` 多选器，支持搜索、按内置/我的技能分组展示，已停用技能标明“本次临时启用”，选定技能以 `kb-tint` 胶囊显示在输入区上方。

用户消息为强调色右侧气泡，最大宽 80%；回答以 16px/1.8 正文无气泡排版。思维与执行轨迹采用极细 1px 竖线时间轴：运行态以共享转环配合当前动作说明与公开思考摘要呈现，同类读取步骤自动合并，终端命令以内联深炭胶囊配苔藓绿 `exit 0` 展示；完成后自动收起为单行静默触发条，点击按需展开。正文下方将可预览交付物收敛为 Claude Artifacts 风格可点击入口卡片，将参考来源收敛为回答底部单行可折叠入口。

提案与澄清交互卡采用实色 `kb-surface`、`kb-line` 描边、14px 圆角，状态胶囊始终配文字。多题澄清卡（ASK）默认进入聚焦逐题步进模式（附 `第 1 / N 题`、`展开全部` 一键切换、选项快捷键 `1–9` 与末行内联自由输入），底部发丝分隔条左侧放置跳过/取消、右侧放置赤陶主按钮。文档变更提案卡在摘要头部展示真实 `+N`（苔藓绿）/ `-M`（柔红）行级变更统计与 `查看差异` / `确认保存` 操作，点击差异直接呼出右侧分栏审阅；确认只由明确点击触发，未知结果沿原操作核实。340px 面板中文章/服务提案保留主要操作与对比入口，次要操作收进“更多提案操作”；收集提案保留内联拒绝。任务横幅分别用 subtle、warning tint、danger tint 表达排队/停止、受阻和超限。


### 样式维护

`editor-content.css` 首行必须声明 `theme, base, components, utilities` 的完整层顺序，确保孤立编辑器 fixture 先加载正文样式时，基础表单规则也不会压过控件状态。颜色来自 `packages/ui/src/kit/theme.css`，包括浅暗色语法高亮、历史标记映射与图片手柄描边；正文不另建调色板。原生安全区、折叠屏 pane 和空编辑器提示是运行时输入，继续沿用已有变量名。

组件迁移到 utilities 后，应同时迁移宽版/错误/窄屏条件，避免旧 components 层规则失去优先级；直接赋值的 DOM class 字符串只能包含一种当前状态颜色。测试 fixture 显式引入 `base.css` 和所需正文入口。


### Agent 完成卡与会话分组

已保存文章采用单个实色描边入口，左侧 FileText、13px 文章标题和 12px 次级保存状态，右侧 kit IconButton 与 DropdownMenu。标题直接打开文章，“查看本次变更”收进菜单。继续复用现有表面色、分隔线与圆角，不增加说明横幅。

日期组标题使用 ghost Button、ChevronRight 和次级数量，箭头随展开旋转并尊重减少动态效果偏好。今天默认展开，历史分组默认折叠；当前会话导航与搜索只展开相应分组。设置分类移除回收站入口，账户菜单保留。
