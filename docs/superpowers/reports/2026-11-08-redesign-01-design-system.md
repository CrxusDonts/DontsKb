# 重写子项目 1：设计系统 验收报告

日期：2026-11-08 · 分支：`redesign` · 计划：[子项目 1 计划](../plans/2026-11-08-redesign-01-design-system.md) · 结论：**通过**

## 交付内容

| 提交 | 内容 |
| --- | --- |
| `c0731824` | `--kb-*` 鼠尾草 token（浅色/暗色）、`kb-` Tailwind 名称、`bg-kb-shell` 与 `kb-glass` 工具类、`cn()`；旧 token 的 23 个变量改为引用新 token |
| `c12774ae` | Button、IconButton、Input、Textarea、Checkbox、Switch、Badge、Kbd、Segmented、Select |
| `19dd5a01` | DropdownMenu、ContextMenu、Popover、Tooltip、Dialog、Sheet、Toaster 与 motion 预设 |
| `09549a28` | Tabs（pill / underline）与 Command / CommandDialog |
| `ec6cf840` | 开发路由 `/dev/design-system` 组件画廊、画廊 E2E、[设计系统说明](../../design/design-system.md) |

实现由 Codex CLI 按任务文件逐个完成，我只做最终验收。

## 验收检查（本人重跑）

| 检查 | 结果 |
| --- | --- |
| 改动范围：`git diff --name-only main..redesign` | 只涉及 `packages/ui`、`apps/web` 的画廊/路由/测试/依赖、`pnpm-lock.yaml`、`docs`；未触及 `packages/editor`、`packages/api-client`、`apps/blog`、`.env` |
| `@dontskb/ui`、`@dontskb/web`、`@dontskb/browser-extension` 的 `check` | 全部通过 |
| `@dontskb/web test` | 159 个文件、1024 个用例通过，0 失败（含 kit 新增 21 个） |
| `@dontskb/web build:bundle` | 成功；生产产物中搜不到画廊页（路由受 `import.meta.env.DEV` 控制） |
| 画廊 E2E（Chromium，5174） | 4 个用例通过：浅色/暗色主按钮计算颜色、375px 菜单不出界且 Escape 后焦点回到触发按钮、减少动态效果时浮层动画为 `none` |
| `git diff --check main..redesign` | 通过 |
| 凭据 | 测试密码只通过环境变量传入；提交、日志、Codex 回复中均未出现 |

## 视觉对比

与 [design-system.html](../../redesign/mockups/design-system.html) 对比，配色、按钮形状与尺寸、输入框、标签色调、14px 卡片、磨砂菜单（含快捷键与危险项）一致。暗色下文字与控件可读。375px 下组件自动换行，无横向滚动。画廊比视觉稿多了完整的尺寸与禁用态，属于预期差异。

截图：[浅色](redesign-01-design-system-evidence/design-system-light.png) · [暗色](redesign-01-design-system-evidence/design-system-dark.png) · [375px](redesign-01-design-system-evidence/design-system-mobile.png) · [菜单](redesign-01-design-system-evidence/gallery-menu.png)

登录后的首页与文章页已整体换成鼠尾草色调，布局仍是旧的（子项目 2 起替换）。

## 与计划的差异（均已认可）

- shadcn CLI 无法识别 `packages/ui` 的框架配置，Codex 改用临时配置或 `shadcn view` 获取源码后按计划改写，临时文件已清理。
- Radix ToggleGroup 单选容器的实际角色是 `radiogroup`，测试断言按实际输出调整，单选约束未放宽。
- 补充了 `outline-hidden` 焦点样式（修复强制颜色模式下焦点消失）和若干额外行为测试。
- 扩展的类型检查需要先构建 SDK 产物，属于环境前提，不是本次改动引起。

## 限制

- 只在 Chromium 自动化中验证；未做 WebKit、物理中文输入法、屏幕阅读器验收。
- 旧组件和旧样式仍然存在，按规格在子项目 7 删除。
