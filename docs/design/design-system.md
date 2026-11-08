# 鼠尾草设计系统

以鼠尾草配色、柔和外壳和实色内容面构建安静的写作工作区；依据[重写规格](../superpowers/specs/2026-11-08-frontend-redesign-design.md)与[视觉稿](../redesign/mockups/design-system.html)，开发环境可直接访问无需登录的 `/dev/design-system`（`?theme=light` / `?theme=dark`）。

## Token

权威定义在 [theme.css](../../packages/ui/src/kit/theme.css)。表内名称均带 `--kb-` 前缀；颜色对应同名的 `kb-*` Tailwind 颜色。

| 名称 | 浅色 | 暗色 | 用途 |
| --- | --- | --- | --- |
| `shell-from` | `#dde8e1` | `#1b2420` | 外壳渐变起点 |
| `shell-to` | `#e8ebdc` | `#22261c` | 外壳渐变终点 |
| `surface` | `#ffffff` | `#232a26` | 内容面 |
| `subtle` | `#f4f7f5` | `#29312c` | 次级面 |
| `fg` | `#1f2a24` | `#e4ebe6` | 正文 |
| `fg-muted` | `#66736b` | `#a3afa8` | 次级文字 |
| `fg-faint` | `#8a958e` | `#7d8982` | 装饰性文字 |
| `primary` | `#3f7a5e` | `#7cc4a0` | 强调与主要操作 |
| `primary-hover` | `#346a51` | `#92d1b1` | 主要操作悬停 |
| `on-primary` | `#ffffff` | `#10251b` | 强调底上的文字 |
| `tint` | `#edf3ef` | `#2c3a33` | 强调浅底 |
| `tint-fg` | `#2c5b45` | `#a8dcc0` | 强调浅底上的文字 |
| `line` | `#e9eeea` | `#333d37` | 分隔与卡片描边 |
| `control` | `#dfe6e1` | `#36423b` | 控件描边 |
| `ring` | `rgb(63 122 94 / 0.18)` | `rgb(124 196 160 / 0.28)` | 焦点光圈 |
| `overlay` | `rgb(255 255 255 / 0.9)` | `rgb(40 48 43 / 0.92)` | 磨砂浮层底色 |
| `danger` | `#c62828` | `#f28b82` | 失败与危险文字 |
| `danger-tint` | `#fdecec` | `#3a2523` | 危险浅底 |
| `warning` | `#c2410c` | `#f5a35c` | 警告与未保存文字 |
| `warning-tint` | `#fdeee6` | `#3a2c1e` | 警告浅底 |
| `success` | `#2f6b4f` | `#7cc4a0` | 成功文字 |
| `success-tint` | `#e6f4ec` | `#22362c` | 成功浅底 |

| 名称 | 浅色 | 暗色 | 用途 |
| --- | --- | --- | --- |
| `radius-control` | `10px` | 同浅色 | 输入等控件 |
| `radius-card` | `14px` | 同浅色 | 卡片与菜单 |
| `radius-surface` | `12px` | 同浅色 | 外壳内容面 |
| `radius-menu-item` | `8px` | 同浅色 | 菜单条目 |
| `radius-dialog` | `16px` | 同浅色 | 对话框 |
| `shadow-surface` | `0 8px 28px rgb(30 60 40 / 0.1), 0 1px 2px rgb(30 60 40 / 0.06)` | `0 8px 28px rgb(0 0 0 / 0.35)` | 内容面 |
| `shadow-card` | `0 2px 10px rgb(30 60 40 / 0.06)` | `0 1px 2px rgb(0 0 0 / 0.3)` | 卡片 |
| `shadow-overlay` | `0 12px 32px rgb(30 60 40 / 0.16)` | `0 12px 32px rgb(0 0 0 / 0.45)` | 浮层 |
| `dur-fast` | `80ms` | 同浅色 | 悬停与控件过渡 |
| `dur-overlay` | `140ms` | 同浅色 | 浮层淡入与轻微上移 |
| `dur-panel` | `220ms` | 同浅色 | 面板动效预设 |
| `ease-out` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | 同浅色 | 缓动 |
| `blur` | `18px` | 同浅色 | 浮层磨砂 |
| `scrim` | `rgb(20 30 25 / 0.28)` | 同浅色 | 模态遮罩 |
| `blur-scrim` | `3px` | 同浅色 | 遮罩背景模糊 |

`font-kb-ui` 使用本地系统字体：`-apple-system, BlinkMacSystemFont, "Inter", "PingFang SC", "Noto Sans SC", sans-serif`，不请求远程字体。文章标题 28px/650，面板标题 18px/600，正文 16px/1.8，界面文字 13px，辅助文字 12px。

## 使用规则

- 新组件只用 `kb-` 名称（例如 `bg-kb-surface`、`text-kb-fg`、`rounded-kb-control`），颜色、圆角、阴影、时长从 `--kb-*` 读取，不写裸色值。按钮、标签使用 `rounded-full`。
- 外壳用 `bg-kb-shell`；`kb-glass` 只用于浮层菜单、命令面板、Agent 面板头和浮动格式工具条。正文、回答、差异预览使用实色；不对 Dialog 内容加 `backdrop-filter`。Dialog 遮罩与内容分别处理。
- 状态色必须配文字，例如“未保存”“失败”“已保存”；图标按钮必须通过 `label` 提供可访问名称，并由调用方包裹 Tooltip。
- 使用 `pointer-coarse:min-h-11`，图标按钮同时用 `pointer-coarse:min-w-11`，确保粗指针下触控目标至少 44px。
- 尊重 `prefers-reduced-motion`、`prefers-reduced-transparency` 和 `forced-colors`。浮层减少动效时不播放动画，减少透明或强制颜色时取消磨砂。
- 主题由根元素的 `data-theme` 控制。画廊临时覆盖主题，卸载时调用 `applyTheme()` 恢复账号/本地偏好，不持久化示例选择。不启用 Tailwind Preflight。

## 组件清单

导入路径与关键接口如下，原生/Radix props 按对应组件透传。

| 导入路径 | 用途与关键 props |
| --- | --- |
| `@dontskb/ui/kit/button` | `Button`：`variant=primary/secondary/ghost/danger`、`size=sm/md/lg`、`asChild`；`IconButton`：`label`、`icon`、`size=sm/md` |
| `@dontskb/ui/kit/input` | `Input`：原生输入属性、`aria-invalid` |
| `@dontskb/ui/kit/textarea` | `Textarea`：多行输入、原生属性、`aria-invalid` |
| `@dontskb/ui/kit/checkbox` | `Checkbox`：`checked`、`onCheckedChange`、`disabled` |
| `@dontskb/ui/kit/switch` | `Switch`：`checked`、`onCheckedChange`、`disabled` |
| `@dontskb/ui/kit/badge` | `Badge`：`tone=neutral/primary/warning/danger/success` |
| `@dontskb/ui/kit/kbd` | `Kbd`：快捷键提示 |
| `@dontskb/ui/kit/segmented` | `Segmented<T>`：`value`、`onValueChange`、`options`、`aria-label`、`size`；不能取消当前单选 |
| `@dontskb/ui/kit/select` | `Select`、`SelectTrigger/Value/Content/Item`：`value`、`onValueChange`、条目 `value` |
| `@dontskb/ui/kit/dropdown-menu` | `DropdownMenu` 与子组件：触发器 `asChild`，条目 `shortcut`、`tone=danger` |
| `@dontskb/ui/kit/context-menu` | `ContextMenu` 与子组件：右键菜单，条目 `shortcut`、`tone=danger` |
| `@dontskb/ui/kit/popover` | `Popover`、`PopoverTrigger/Content`：轻量浮层，`align`、`sideOffset` |
| `@dontskb/ui/kit/tooltip` | `TooltipProvider`：`delayDuration`；`Tooltip`：`content`、`shortcut`、`side` |
| `@dontskb/ui/kit/dialog` | `Dialog` 与子组件：模态对话框，`DialogContent size=sm/md/lg/xl`，始终提供 `DialogTitle` |
| `@dontskb/ui/kit/sheet` | `Sheet` 与子组件：抽屉，`SheetContent side=left/right/bottom`，提供 `SheetTitle` |
| `@dontskb/ui/kit/toaster` | `Toaster` 与 `toast()`：挂载通知容器，`toast(message, { action: { label, onClick } })` 支持撤销 |
| `@dontskb/ui/kit/tabs` | `Tabs`、`TabsList/Trigger/Content`：`value`、`onValueChange`、`orientation`；列表 `variant=pill/underline` |
| `@dontskb/ui/kit/command` | `CommandDialog`：`open`、`onOpenChange`、`title`、`footer`；原语 `Command`、`CommandInput/List/Empty/Group/Item/Separator`，条目支持 `hint`、`shortcut`、`onSelect` |
| `@dontskb/ui/kit/cn` | `cn()`：合并条件类名与 Tailwind 冲突类 |
| `@dontskb/ui/kit/motion` | `usePrefersReducedMotion()`：读取减少动效偏好；`overlayMotion`、`panelMotion`：浮层与面板预设 |

## 迁移

旧组件与旧 token 仍保留，旧主题的相关颜色已桥接到 `--kb-*`。新组件从 `kit` 导入，与旧系统并存；后续子项目逐页替换，子项目 7 统一删除旧系统。旧设计文档当前仍作为历史背景保留。
