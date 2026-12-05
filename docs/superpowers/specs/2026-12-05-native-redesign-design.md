# DontsKb「Native」全端视觉重设计工程规格（方案 A）

> **权威视觉母本**：[DESIGN.md](../../../DESIGN.md)（Stringers Native · iOS 26 Liquid Glass）
> **视觉参考稿（Stitch Canvas）**：[DontsKb Native Redesign](https://stitch.google.com/projects/3035165904684152636)（[桌面端写作工作区](https://stitch.google.com/projects/3035165904684152636?node-id=e0769d59dc7342a4b9e9e8753509f243) · [桌面端收集箱](https://stitch.google.com/projects/3035165904684152636?node-id=9c53887aced44281985e8c7a2d8d55e1) · [移动端首页](https://stitch.google.com/projects/3035165904684152636?node-id=16fefc0efcd24430af49ee7d683d8dd4) · [移动端收集箱与 Agent](https://stitch.google.com/projects/3035165904684152636?node-id=9b24586764cc4e3493035ce06e24bd7e)）
> **状态**：已批准（Wave 1 权威工程契约，面向 Phase 1 Web/扩展与 Phase 2 Flutter/编辑器全员构建）
> **关联文档**：[产品共识](../../product.md) · [现行设计系统（待随实现同步更新）](../../design/design-system.md) · [测试与环境](../../testing-and-environments.md)

---

## 1. 背景、方案选择与边界

### 1.1 设计意图

将 DontsKb 全工作区视觉语言从旧版「轻透暖纸（Light Editorial Paper：`#FCFAF6` / `#141312`、墨黑主按钮、1% 赤陶强调、1px 硬分栏、8–18px 卡片圆角）」完整重塑为 Stringers **Native** 美学：

- **大气画布**：暖白 `#F6F6F4`（暗色深黑曜石 `#0B0B0D`）画布绝不扁平，顶部永远流动一层冷天雾 `#DCE5EB`（暗色 `#141A20`）与右上角局部柔和暖光 `#F2C97A`（绝非整屏发黄，绝不使用照片或装饰纹理）。
- **悬浮玻璃容器**：所有导航栏、列表组、统计瓦片、弹窗与面板均为悬浮磨砂玻璃，严格采用 `24 / 26 / 28px` 大连续圆角、0.5px 顶光白边（Light 95%→25% / Dark 18%→4%）与 Light 模式唯一弥散柔影（`0 10px 30px rgba(17,17,19,0.07)`；Dark 模式仅靠顶光白边拉开层级）。
- **克制的琥珀与暖辉**：柔和琥珀 `#B4791F`（暗色 `#E9B45C`）每屏严格控制在 **2–4 处小标记**；其浅辉同族 Glow `#F2C97A`（暗色 `#F3CB84`）仅用于光晕、图表曲线填充与每屏至多一个主行动胶囊按钮，且文字恒为深墨 `#111113`（严禁白字配黄/琥珀）。
- **系统字体与中等字重主数字**：全界面 Chrome 仅使用系统字体（SF Pro / PingFang SC），主数字采用中等字重（500）配同基线 40% 字号灰阶单位，列表与指标全面启用等宽数字（`tabular-nums`）。
- **悬浮玻璃 Chrome**：顶栏透明无底线，操作按钮为悬浮玻璃圆与玻璃胶囊，移动端底栏为 `62px` 悬浮玻璃胶囊 + 独立 `62px` 玻璃/暖辉圆键。

### 1.2 已批准方案：方案 A「悬浮玻璃壳 + 静谧实感阅读面」

针对 DontsKb「安静、可信、长时间连续写作」的核心产品定位，采用 **方案 A** 平衡 Native 液态玻璃质感与长文写作可读性，并分两阶段完成全端对齐：

1. **外壳悬浮玻璃化**：桌面端左侧常驻导航栏、右侧详情/Agent/收集阅读面板、顶部操作控件、移动端底栏与抽屉全部悬浮在大气画布之上，以 26px 磨砂玻璃与空气间距替代旧版 1px 硬切分栏。
2. **阅读与写作实感纸面**：桌面端激活中的文档编辑区承载于 `28px` 连续圆角的高可读实感纸面（`--kb-reading-surface`：Light `rgba(255,255,255,0.92)` / 实色回退 `#FBFBFA`；Dark `rgba(24,24,27,0.92)` / 实色回退 `#151518`），保留 `680px / 900px` 宽窄偏好与账号可选衬线正文字体，确保连续写作零视觉干扰。
3. **两阶段交付**：
   - **Phase 1（Web + 浏览器扩展）**：`DESIGN.md`、统一 Token 体系、`packages/ui`（`@dontskb/ui/kit/*`）、`apps/web`（桌面端 + `<768px` 移动端 + Agent Cuelark + `/dev/design-system` + 站内 `/publishing` 博客管理）、`apps/browser-extension`。
   - **Phase 2（Flutter 原生 + 内嵌编辑器）**：`apps/editor-host`（同步 Native Token 与悬浮玻璃编辑工具条）、`apps/flutter_client`（macOS 桌面端 `≥680px` + Android 移动端 `<680px` / 折叠屏 + macOS/Android 原生宿主底色对齐）。

### 1.3 排除范围与不可破坏底线

- **明确排除与公开博客隔离红线**：独立公开个人博客站点（`backend/blog/frontend` 及所有公开博客模板与资源）完全保持原样，不得修改。**严禁修改会被公开博客共享导入的 `packages/editor/src/browser/rich-blocks.css` 与 `packages/editor/src/browser/rich-block-renderer.ts`**；富文本块与 Mermaid 的 Native 适配在 Web 侧仅修改 `apps/web/src/features/rich-blocks/`、`apps/web/src/features/editor/editor-content.css` 与 `apps/web/src/features/editor/node-views/mermaid-preview.tsx`（通过 `createMermaidRenderer(...)` 注入 Native 变量），在 `editor-host` 侧仅修改 `apps/editor-host/public/*.css`。
- **保留未提交工作**：不得触碰既有工作区内的 `backend/agent/src/main/resources/agent-prompts/capabilities/knowledge.md`。
- **功能零退化**：所有路由、快捷键、本地草稿队列与修订冲突保护、账号主题/正文字体/正文宽度偏好、opaque Bearer 认证流程、Agent 提案审批/Bypass/Checkpoint 回溯、桌面/移动断点切换逻辑与无障碍降级（`prefers-reduced-motion`、`prefers-reduced-transparency`、`forced-colors`）必须完整保留。

---

## 2. 统一 Token 契约（Light & Dark）

所有端共享同一份语义和色值定义。Web 以 `packages/ui/src/kit/theme.css` 为单一事实源；Flutter 以 `apps/flutter_client/lib/ui/core/kb_tokens.dart` 保持 1:1 对齐；`apps/editor-host/public/editor.css` 与 `apps/browser-extension/src/popup/popup.css` 同步镜像同一套 `--kb-*` 变量。

### 2.1 Web CSS `--kb-*` Token 契约（`packages/ui/src/kit/theme.css`）

#### A. 新增显式 Native 原子 Token

| CSS 变量 | Tailwind 工具名 | Light | Dark | 语义与用途 |
| --- | --- | --- | --- | --- |
| `--kb-canvas` | `kb-canvas` | `#f6f6f4` | `#0b0b0d` | 大气画布底层（暖白 / 深黑曜石） |
| `--kb-well` | `kb-well` | `#ecece9` | `#2a2a2e` | 凹槽填充：分段轨道、选中 Tab 胶囊、进度槽、静止柱条、芯片底 |
| `--kb-hairline` | `kb-hairline` | `#dcdcd8` | `#303034` | `0.5px` 行内缩分隔线、`1px` 图表基线与时间轴细线 |
| `--kb-ink` | `kb-ink` | `#111113` | `#f5f5f7` | 主墨色：主数字、标题、正文、未选 Tab 图标、工具栏图标 |
| `--kb-ink-2` | `kb-ink-2` | `#6e6e73` | `#98989f` | 次级灰：眉标、数字单位、副行、行图标、尾随数值、坐标轴 |
| `--kb-ink-3` | `kb-ink-3` | `#b4b4b9` | `#4a4a50` | 三级灰：右箭头 chevron、历史/非活跃图标、未来虚线、次刻度 |
| `--kb-amber` | `kb-amber` | `#b4791f` | `#e9b45c` | 唯一柔和琥珀点缀（每屏 2–4 处小标记） |
| `--kb-glow` | `kb-glow` | `#f2c97a` | `#f3cb84` | 浅辉同族：光晕、曲线面积填充、唯一主胶囊按钮底色（`Button variant="primary"` / 主 FAB / 发送胶囊） |
| `--kb-glow-hover` | `kb-glow-hover` | `#e9bc64` | `#f7d698` | Glow 主胶囊按钮悬停态 |
| `--kb-on-glow` | `kb-on-glow` | `#111113` | `#111113` | **Glow 主胶囊按钮前景文字/图标（亮暗双主题恒为深墨 `#111113`，严禁白字！）** |
| `--kb-mist` | `kb-mist` | `#dce5eb` | `#141a20` | 大气顶部冷雾渐变起点（仅用于背景层，严禁填充组件） |
| `--kb-haze` | `kb-haze` | `#f7ead7` | `#211b13` | 暖色大气辅助变体 |
| `--kb-dusk` | `kb-dusk` | `#f4e2c8` | `#241c12` | `warm-scenic` 顶部暖暮变体 |
| `--kb-glass` | `kb-glass` | `rgb(255 255 255 / 0.72)` | `rgb(44 44 48 / 0.60)` | 标准悬浮磨砂玻璃（配 `backdrop-filter: blur(24px)`） |
| `--kb-glass-chrome` | `kb-glass-chrome` | `rgb(255 255 255 / 0.82)` | `rgb(44 44 48 / 0.78)` | 移动端悬浮底栏与高密度浮层玻璃（稍高不透明度，避免滚动正文透过底栏干扰标签可读性） |
| `--kb-glass-fallback` | `kb-glass-fallback` | `rgb(255 255 255 / 0.78)` | `rgb(44 44 48 / 0.82)` | 不支持 `backdrop-filter` 时的半透明回退 |
| `--kb-glass-solid` | `kb-glass-solid` | `#fbfbfa` | `#1e1e22` | `prefers-reduced-transparency` 下的实色回退 |
| `--kb-glass-clear` | `kb-glass-clear` | `rgb(255 255 255 / 0.50)` | `rgb(44 44 48 / 0.40)` | `scenic` 首页叠压大气的首张清透玻璃面板 |
| `--kb-glass-clear-solid` | `kb-glass-clear-solid` | `#f8f8f6` | `#17171a` | 清透玻璃减少透明时的实色回退 |
| `--kb-rim-top` | `kb-rim-top` | `rgb(255 255 255 / 0.95)` | `rgb(255 255 255 / 0.18)` | 0.5px 顶光白边起点 |
| `--kb-rim-bottom` | `kb-rim-bottom` | `rgb(255 255 255 / 0.25)` | `rgb(255 255 255 / 0.04)` | 0.5px 顶光白边终点 |
| `--kb-rim-flat` | `kb-rim-flat` | `rgb(255 255 255 / 0.80)` | `rgb(255 255 255 / 0.16)` | 单色 CSS `border` 轻量回退值 |
| `--kb-reading-surface` | `kb-reading-surface` | `rgb(255 255 255 / 0.92)` | `rgb(24 24 27 / 0.92)` | 方案 A 桌面长文编辑/阅读实感纸面，兼作 Flutter WebView 上方免模糊浮层底色 |
| `--kb-reading-surface-solid` | `kb-reading-surface-solid` | `#fbfbfa` | `#151518` | 实感阅读纸面纯色（`editor-host` WebView 与降透明模式） |
| `--kb-danger-solid` | `kb-danger-solid` | `#c2452d` | `#b83b24` | 实色危险填充（仅在不可避免的实底危险操作中使用；默认优先 `--kb-danger-tint` + `--kb-danger`） |
| `--kb-on-danger` | `kb-on-danger` | `#ffffff` | `#ffffff` | 实色危险按钮/标签前景文字（与 `--kb-danger-solid` 配对，严禁复用 `--kb-on-primary`） |
| `--kb-on-solid` | `kb-on-solid` | `#ffffff` | `#0b0b0d` | 通用语义实底（如成功/信号实底）高对比前景 |

#### B. 既有兼容 Token 的 Native 语义重映射

为使全仓存量 `bg-kb-*` / `text-kb-*` / `border-kb-*` 类平滑迁移至 Native 视觉体系，所有既有 `--kb-*` 变量按下列映射更新：

| 既有 CSS 变量 | Light 新值 | Dark 新值 | 映射说明与注意事项 |
| --- | --- | --- | --- |
| `--kb-paper` | `var(--kb-canvas)` (`#f6f6f4`) | `var(--kb-canvas)` (`#0b0b0d`) | 全局画布基色；注意外壳主列须用 `bg-transparent` 透出大气 |
| `--kb-sidebar` | `var(--kb-glass)` | `var(--kb-glass)` | 悬浮磨砂侧栏底色（配合 `kb-glass-panel` 模糊与顶光白边） |
| `--kb-panel` | `var(--kb-glass)` | `var(--kb-glass)` | 右侧悬浮详情/Agent/画布面板底色 |
| `--kb-shell-from` | `var(--kb-mist)` (`#dce5eb`) | `var(--kb-mist)` (`#141a20`) | 外壳兼容渐变起点（由 `AtmosphereBackdrop` 取代主用途） |
| `--kb-shell-to` | `var(--kb-canvas)` (`#f6f6f4`) | `var(--kb-canvas)` (`#0b0b0d`) | 外壳兼容渐变终点 |
| `--kb-surface` | `#fbfbfa` | `#1c1c20` | 实感高可读表面（如选中分段滑块 Light 用 `#ffffff`、表格与对话框降透明回退） |
| `--kb-subtle` | `var(--kb-well)` (`#ecece9`) | `var(--kb-well)` (`#2a2a2e`) | 凹槽/次级浅底 |
| `--kb-fg` | `var(--kb-ink)` (`#111113`) | `var(--kb-ink)` (`#f5f5f7`) | 主文字与主图标 |
| `--kb-fg-muted` | `var(--kb-ink-2)` (`#6e6e73`) | `var(--kb-ink-2)` (`#98989f`) | 次级文字与列表裸图标 |
| `--kb-fg-faint` | `var(--kb-ink-3)` (`#b4b4b9`) | `var(--kb-ink-3)` (`#4a4a50`) | 三级文字、占位符、chevron、非活跃图标 |
| `--kb-primary` | `var(--kb-ink)` (`#111113`) | `var(--kb-ink)` (`#f5f5f7`) | **安全保留为 Ink 高对比墨色**（保护全仓 118 处既有 `text-kb-primary` / `border-kb-primary` / `outline-kb-primary` 不发生 1.5:1 对比度事故；主胶囊 CTA 显式使用 `--kb-glow` + `--kb-on-glow`） |
| `--kb-primary-hover` | `#2c2c30` | `#e4e4e8` | Ink 次级实底控件悬停 |
| `--kb-on-primary` | `#ffffff` | `#111113` | Ink 实底上的反色前景（如多选 Checkbox 勾选；主胶囊 CTA 显式使用 `--kb-on-glow` `#111113`） |
| `--kb-accent` | `var(--kb-amber)` (`#b4791f`) | `var(--kb-amber)` (`#e9b45c`) | 唯一柔和琥珀点缀（光标、活动项、曲线、焦点描边） |
| `--kb-accent-soft` | `rgb(242 201 122 / 0.22)` | `rgb(233 180 92 / 0.18)` | 22% Glow 轻透选中底（匹配 `DESIGN.md` Chips 规范） |
| `--kb-accent-fg` | `#8c5c14` | `#f3cb84` | 浅底/透明底上的高对比琥珀文字（Light ≥ 5.2:1 WCAG AA） |
| `--kb-tint` | `var(--kb-well)` (`#ecece9`) | `var(--kb-well)` (`#2a2a2e`) | 中性凹槽选中底（导航/列表激活态、编辑器选区背景） |
| `--kb-tint-fg` | `var(--kb-ink)` (`#111113`) | `var(--kb-ink)` (`#f5f5f7`) | 中性凹槽选中文字 |
| `--kb-line` | `var(--kb-hairline)` (`#dcdcd8`) | `var(--kb-hairline)` (`#303034`) | 行分隔发丝线与基线 |
| `--kb-line-strong` | `#c8c8c3` | `#3f3f46` | 表格/代码块与聚焦态强发丝线 |
| `--kb-control` | `#d4d4cf` | `#3a3a40` | 开关未选中轨道与表单弱边 |
| `--kb-hover` | `rgb(17 17 19 / 0.045)` | `rgb(245 245 247 / 0.065)` | 通用悬停微遮罩 |
| `--kb-ring` | `rgb(180 121 31 / 0.28)` | `rgb(233 180 92 / 0.34)` | 琥珀焦点光环（确保 WCAG 1.4.11 非文本 ≥3:1） |
| `--kb-overlay` | `var(--kb-glass)` | `var(--kb-glass)` | 浮层磨砂底色 |
| `--kb-scrim` | `rgb(17 17 19 / 0.24)` | `rgb(0 0 0 / 0.56)` | 模态轻量暗罩 |
| `--kb-float-bg` | `#1c1c1e` | `#2c2c30` | Tooltip / 批量深色浮条底色 |
| `--kb-float-fg` | `#f5f5f7` | `#f5f5f7` | Tooltip / 批量浮条文字 |
| `--kb-danger` | `#c2452d` | `#e8745e` | 错误/危险文字与 18px 图标（遵循 `DESIGN.md` `#C2452D`） |
| `--kb-danger-tint` | `rgb(194 69 45 / 0.11)` | `rgb(232 116 94 / 0.16)` | 错误提示条与 diff 删除行浅底 |
| `--kb-warning` | `#b4791f` | `#e9b45c` | 未保存/待确认状态（统一归入琥珀色族，不引入第三色相） |
| `--kb-warning-tint` | `rgb(242 201 122 / 0.22)` | `rgb(233 180 92 / 0.16)` | 琥珀状态浅底 |
| `--kb-success` | `#3f7d58` | `#63b583` | 成功/新增文字与 18px 图标（遵循 `DESIGN.md` `#3F7D58`） |
| `--kb-success-tint` | `rgb(63 125 88 / 0.11)` | `rgb(99 181 131 / 0.16)` | 成功提示与 diff 新增行浅底 |
| `--kb-code-bg` | `#161618` | `#101012` | 代码块与终端深黑曜石底色 |
| `--kb-code-fg` | `#efeff2` | `#efeff2` | 代码块前景 |
| `--kb-code-head` | `#202024` | `#18181c` | 代码块头栏 |
| `--kb-code-muted` | `#98989f` | `#8e8e96` | 代码块语言标签与行号 |
| `--kb-scroll-thumb` | `#9e9ea4` | `#5c5c64` | 细滚动条滑块 |

> **语法高亮与编辑器历史标色保留**：`--kb-code-keyword/string/number/function/type/property`、`--kb-mark-blue`、`--kb-mark-purple`、`--kb-on-image-handle` 保持既有值不变，确保已有文章内的文字颜色与高亮标记无缝兼容。

#### C. 圆角、阴影、模糊与动效 Token

> **硬性规则（`DESIGN.md` §5）**：系统圆角严禁出现 `8px` 与 `24px` 之间的任何值（**彻底消灭 12px / 14px / 16px / 18px 卡片**）。

| CSS 变量 | Light | Dark | 语义与用途 |
| --- | --- | --- | --- |
| `--kb-radius-track` | `4px` | 同浅色 | 进度条轨道、滚动条、Checkbox 内部小框 |
| `--kb-radius-ribbon` | `8px` | 同浅色 | 周期条（Ribbon）、列表内缩略图、代码块内嵌元素、Kbd、紧凑菜单项 |
| `--kb-radius-tile` | `24px` | 同浅色 | 统计瓦片、快捷操作瓦片、单行快捷面板、多行 `Textarea`、紧凑玻璃卡 |
| `--kb-radius-panel` | `26px` | 同浅色 | 列表面板、悬浮侧栏、右侧面板、收集卡片、设置分组、下拉菜单与 Popover |
| `--kb-radius-hero-panel` | `28px` | 同浅色 | 首页/图表大面板、桌面实感阅读纸面、Dialog、Sheet、Agent Composer |
| `--kb-radius-full` | `9999px` | 同浅色 | 胶囊：主/次按钮、单行输入框/搜索框、分段控件、芯片、移动端底栏、工具栏圆钮 |
| `--kb-radius-menu-item` *(兼容)* | `8px` | 同浅色 | 菜单项、Kbd（胶囊标签显式改用 `rounded-full`） |
| `--kb-radius-control` *(兼容)* | `9999px` | 同浅色 | 单行按钮、单行输入、Select 触发器、分段轨道（`Textarea` 显式用 `rounded-kb-tile`） |
| `--kb-radius-card` *(兼容)* | `24px` | 同浅色 | 自动将存量 `rounded-kb-card` 升级至 24px |
| `--kb-radius-surface` *(兼容)* | `26px` | 同浅色 | 自动将存量 `rounded-kb-surface` 升级至 26px |
| `--kb-radius-dialog` *(兼容)* | `28px` | 同浅色 | 自动将存量 `rounded-kb-dialog` 升级至 28px |
| `--kb-blur` / `--kb-blur-glass` | `24px` | `24px` | 液态玻璃标准背景模糊半径（`20–30px` 区间取中值 `24px`） |
| `--kb-blur-scrim` | `4px` | `4px` | 模态暗罩轻微模糊 |
| `--kb-shadow-glass` | `0 10px 30px rgb(17 17 19 / 0.07)` | `none` | **Light 模式唯一面板/浮层弥散阴影；Dark 模式取消阴影，仅靠 18%→4% 顶光白边** |
| `--kb-shadow-segment` | `0 1px 3px rgb(0 0 0 / 0.08)` | `0 1px 3px rgb(0 0 0 / 0.30)` | 仅用于分段控件选中态滑块 |
| `--kb-shadow-card` *(兼容)* | `var(--kb-shadow-glass)` | `none` | 兼容映射至唯一玻璃阴影 |
| `--kb-shadow-surface` *(兼容)* | `var(--kb-shadow-glass)` | `none` | 兼容映射至唯一玻璃阴影 |
| `--kb-shadow-composer` *(兼容)* | `var(--kb-shadow-glass)` | `none` | 兼容映射至唯一玻璃阴影 |
| `--kb-shadow-overlay` *(兼容)* | `0 14px 36px rgb(17 17 19 / 0.10)` | `0 12px 32px rgb(0 0 0 / 0.38)` | 仅用于跨面板叠加的模态 Dialog / Popover / CommandDialog |
| `--kb-dur-fast` | `110ms` | 同浅色 | 悬停、按压（`scale 0.97 + opacity 0.7`）、状态切换 |
| `--kb-dur-overlay` | `140ms` | 同浅色 | 浮层、菜单、Popover 进出场 |
| `--kb-dur-tab` | `250ms` | 同浅色 | 分段与底栏 Well 胶囊滑动 |
| `--kb-dur-panel` | `300ms` | 同浅色 | 玻璃面板浮入（上移 8px + 淡入）与侧栏折叠 |
| `--kb-dur-figure` | `400ms` | 同浅色 | Hero 主数字计数过渡 |
| `--kb-ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` | 同浅色 | 近似 iOS Spring 的柔和减速曲线 |
| `--kb-font-ui` | `-apple-system, "SF Pro Text", "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", system-ui, sans-serif` | 同浅色 | 全界面系统字体（移除 `Inter`，优先原生 SF Pro / PingFang SC） |

#### D. `@theme inline`、`cn.ts` 与高危语义修正清单（Phase 1 必检）

1. **`packages/ui/src/kit/theme.css` `@theme inline`**：完整导出上述新增 `--color-kb-*`、`--radius-kb-track/ribbon/tile/panel/hero-panel/full`、`--shadow-kb-glass/segment`。
2. **`packages/ui/src/kit/cn.ts`**：当前硬编码了 `radius: [{ kb: ['control', 'card', 'surface', 'menu-item', 'dialog'] }]` 与 `shadow: [{ kb: ['surface', 'card', 'overlay'] }]`，**必须**更新为通配或完整枚举：
   ```ts
   radius: [{ kb: [(value: string) => value.length > 0] }],
   shadow: [{ kb: [(value: string) => value.length > 0] }],
   ```
   否则 `cn('rounded-kb-card', 'rounded-kb-hero-panel')` 或 `shadow-kb-glass` 会发生类名冲突残留。
3. **Primary Glow `#F2C97A` 对比度陷阱防护（架构硬规）**：
   - 全仓存在 **118 处**使用 `text-kb-primary`、`border-kb-primary`、`ring-kb-primary`、`outline-kb-primary` 或 `var(--kb-primary)` 作为前景色/细边线/轮廓（如 `base.css:34` 全局焦点框、`mobile-nav.tsx`、`tabs.tsx` 下划线、`select.tsx`/`combobox.tsx` 勾选图标等）。**严禁将 `--kb-primary` 直接改为 `#F2C97A`**（浅底仅 1.5:1 不可读）。
   - **统一契约**：`--kb-primary` 保留为高对比 **Ink**（`#111113` / `#F5F5F7`），`--kb-on-primary` 保留为反色（`#FFFFFF` / `#111113`）；所有 Native 主行动胶囊 CTA（`@dontskb/ui/kit/button` `variant="primary"`、Cuelark 主发送按钮、浏览器扩展 `.ext-primary-btn`、移动端收集箱主 `+` 圆键、Flutter `ShadButton.primary` / `FilledButton`）**显式绑定 `bg-kb-glow text-kb-on-glow hover:bg-kb-glow-hover`**（`#F2C97A`/`#F3CB84` 配恒定深墨 `#111113`）；克制的活动指示（活动 Tab、编辑器光标、焦点光环、`Switch` 选中轨道、`Select/Combobox` 勾选、`Tabs` underline、图表曲线与 now marker）**显式绑定 `--kb-amber`（`--kb-accent`）与 `--kb-ring`**。
4. **语义实底文字禁用 `--kb-on-primary`**：
   - 凡原先使用 `bg-kb-danger text-kb-on-primary`（如 `capture-workbench.tsx:709`、`quick-capture-bar.tsx:472`、`capture-detail-sections.tsx:559`、`cuelark/button.tsx:18`、`workspace_theme.dart:68,237,550`）或 `--signal-foreground: var(--kb-on-primary)`（`cuelark/theme.css:35,45,47`）处，统一改为显式 `bg-kb-danger-solid text-kb-on-danger`（`#FFFFFF`）或 `--kb-on-solid`；更优先改用 `bg-kb-danger-tint text-kb-danger` 轻语义样式以贴合 `DESIGN.md`。
5. **多选 Checkbox 不消耗琥珀配额**：
   - 列表/收集箱批量多选 Checkbox 选中态保持 `bg-kb-primary text-kb-on-primary`（深墨 `#111113` + 白勾 / 暗色亮墨 `#F5F5F7` + 深勾），避免批量勾选 10 条记录时满屏琥珀破坏每屏 2–4 处预算；单点控件（`Switch`、`Select/Combobox` 勾选、`Tabs` underline、活动导航项、编辑器光标）使用 `--kb-amber`。
6. **单行胶囊 vs 多行面板圆角分离**：
   - `--kb-radius-control` 设为 `9999px` 后，`Textarea`（`packages/ui/src/kit/textarea.tsx`）、扩展多行输入框（`.ext-textarea`）、正文引用块（`.tiptap blockquote`）等高容器**必须**显式使用 `rounded-kb-tile`（`24px`）或 `rounded-kb-ribbon`（`8px`），严禁将 `9999px` 用于多行高盒。

---

### 2.2 Flutter `KbTokens` 1:1 映射契约（`apps/flutter_client/lib/ui/core/kb_tokens.dart`）

在 `KbTokens extends ThemeExtension<KbTokens>` 中新增以下 Native 字段（保留旧字段并指向新值以保持全仓 200 个 Dart 文件增量平滑编译，并同步更新 `copyWith` 与 `lerp`）：

| 新增字段 | 类型 | Light 值 | Dark 值 | 对应旧字段兼容映射 |
| --- | --- | --- | --- | --- |
| `canvas` | `Color` | `Color(0xFFF6F6F4)` | `Color(0xFF0B0B0D)` | `paper`, `shellTo` |
| `well` | `Color` | `Color(0xFFECECE9)` | `Color(0xFF2A2A2E)` | `subtle`, `tint` |
| `hairline` | `Color` | `Color(0xFFDCDCD8)` | `Color(0xFF303034)` | `line` |
| `ink` | `Color` | `Color(0xFF111113)` | `Color(0xFFF5F5F7)` | `fg`, `tintFg`, `primary`（保留高对比 Ink，避免 1.5:1 对比度事故） |
| `ink2` | `Color` | `Color(0xFF6E6E73)` | `Color(0xFF98989F)` | `fgMuted` |
| `ink3` | `Color` | `Color(0xFFB4B4B9)` | `Color(0xFF4A4A50)` | `fgFaint` |
| `amber` | `Color` | `Color(0xFFB4791F)` | `Color(0xFFE9B45C)` | `accent`, `warning` |
| `glow` | `Color` | `Color(0xFFF2C97A)` | `Color(0xFFF3CB84)` | Native 主胶囊 CTA 专用填充（`ShadButton.primary` / `FilledButton` / 主 `+` 圆键） |
| `glowHover` | `Color` | `Color(0xFFE9BC64)` | `Color(0xFFF7D698)` | Native 主胶囊 CTA 悬停填充 |
| `onGlow` | `Color` | `Color(0xFF111113)` | `Color(0xFF111113)` | **Native Glow 主胶囊前景（亮暗双主题恒为 `#111113`）** |
| `dangerSolid` | `Color` | `Color(0xFFC2452D)` | `Color(0xFFB83B24)` | 实色危险按钮背景 |
| `onDanger` | `Color` | `Color(0xFFFFFFFF)` | `Color(0xFFFFFFFF)` | `destructiveForeground` / `onError`（与 `dangerSolid` 配对） |
| `onSolid` | `Color` | `Color(0xFFFFFFFF)` | `Color(0xFF0B0B0D)` | 通用语义实底前景 |
| `mist` | `Color` | `Color(0xFFDCE5EB)` | `Color(0xFF141A20)` | `shellFrom` |
| `haze` | `Color` | `Color(0xFFF7EAD7)` | `Color(0xFF211B13)` | — |
| `dusk` | `Color` | `Color(0xFFF4E2C8)` | `Color(0xFF241C12)` | — |
| `glass` | `Color` | `Color.fromRGBO(255, 255, 255, 0.72)` | `Color.fromRGBO(44, 44, 48, 0.60)` | `sidebar`, `panel`, `overlay` |
| `glassChrome` | `Color` | `Color.fromRGBO(255, 255, 255, 0.82)` | `Color.fromRGBO(44, 44, 48, 0.78)` | 移动浮动胶囊底栏与高可读浮条 |
| `glassFallback` | `Color` | `Color.fromRGBO(255, 255, 255, 0.78)` | `Color.fromRGBO(44, 44, 48, 0.82)` | 无模糊回退 |
| `glassSolid` | `Color` | `Color(0xFFFBFBFA)` | `Color(0xFF1E1E22)` | 降透明/高对比回退 |
| `glassClear` | `Color` | `Color.fromRGBO(255, 255, 255, 0.50)` | `Color.fromRGBO(44, 44, 48, 0.40)` | Hero 首个图表卡片 |
| `rimTop` | `Color` | `Color.fromRGBO(255, 255, 255, 0.95)` | `Color.fromRGBO(255, 255, 255, 0.18)` | 顶光白边渐变起点 |
| `rimBottom` | `Color` | `Color.fromRGBO(255, 255, 255, 0.25)` | `Color.fromRGBO(255, 255, 255, 0.04)` | 顶光白边渐变终点 |
| `rimFlat` | `Color` | `Color.fromRGBO(255, 255, 255, 0.80)` | `Color.fromRGBO(255, 255, 255, 0.16)` | 单色描边回退 |
| `readingSurface` | `Color` | `Color.fromRGBO(255, 255, 255, 0.92)` | `Color.fromRGBO(24, 24, 27, 0.92)` | 方案 A 桌面阅读纸面 |
| `readingSurfaceSolid` | `Color` | `Color(0xFFFBFBFA)` | `Color(0xFF151518)` | 实色阅读面 / WebView 宿主底色 |
| `blurGlass` | `double` | `24.0` | `24.0` | `ImageFilter.blur(sigmaX: 24, sigmaY: 24)` |
| `radiusTrack` | `double` | `4.0` | `4.0` | 进度槽 |
| `radiusRibbon` | `double` | `8.0` | `8.0` | `radiusMenuItem = 8.0` |
| `radiusTile` | `double` | `24.0` | `24.0` | `radiusCard = 24.0` |
| `radiusPanel` | `double` | `26.0` | `26.0` | `radiusSurface = 26.0`, `radiusGroup = 26.0` |
| `radiusHeroPanel` | `double` | `28.0` | `28.0` | `radiusDialog = 28.0`, `radiusComposer = 28.0` |
| `radiusFull` | `double` | `9999.0` | `9999.0` | `radiusControl = 9999.0` |
| `shadowGlass` | `List<BoxShadow>` | `[BoxShadow(color: Color.fromRGBO(17,17,19,0.07), offset: Offset(0,10), blurRadius: 30)]` | `const <BoxShadow>[]` | `shadowCard`, `shadowSurface`, `shadowComposer` |
| `shadowSegment` | `List<BoxShadow>` | `[BoxShadow(color: Color.fromRGBO(0,0,0,0.08), offset: Offset(0,1), blurRadius: 3)]` | `[BoxShadow(color: Color.fromRGBO(0,0,0,0.30), offset: Offset(0,1), blurRadius: 3)]` | 选中分段滑块专用 |

其他同步更新项：
- `danger`: Light `Color(0xFFC2452D)` / Dark `Color(0xFFE8745E)`；`success`: Light `Color(0xFF3F7D58)` / Dark `Color(0xFF63B583)`；`accentSoft`: Light `Color.fromRGBO(242, 201, 122, 0.22)` / Dark `Color.fromRGBO(233, 180, 92, 0.18)`；`accentFg`: Light `Color(0xFF8C5C14)` / Dark `Color(0xFFF3CB84)`；`ring`: Light `Color.fromRGBO(180, 121, 31, 0.28)` / Dark `Color.fromRGBO(233, 180, 92, 0.34)`；`hover`: Light `Color.fromRGBO(17, 17, 19, 0.045)` / Dark `Color.fromRGBO(245, 245, 247, 0.065)`。
- **`workspace_theme.dart` 必改项**：
  - `primary` / `onPrimary` 在 `KbTokens` 中保持 `ink`（`#111113`/`#F5F5F7`）与反色（`#FFFFFF`/`#111113`），确保所有引用 `tokens.primary` 的既有文本、边框、指示器零对比度退化；
  - `ShadButtonTheme(primary)` 与 `FilledButtonThemeData` **显式绑定** `tokens.glow` / `tokens.glowHover` / `tokens.onGlow`（`#111113`）+ `borderRadiusFull` + `0.5px tokens.rimFlat`；`secondary/outline` 改为玻璃胶囊（`tokens.glass` + `tokens.ink` + `tokens.rimFlat` + `tokens.shadowGlass`）；
  - `ShadColorScheme.destructive` / `destructiveForeground`、`ShadButtonTheme(destructive)`、`ColorScheme.error` / `onError` 使用 `tokens.dangerSolid` + `tokens.onDanger`（`#FFFFFF`），严禁复用 `tokens.onPrimary`；
  - `ShadTextTheme.h1Large` 改为 `tokens.uiTextStyle(fontSize: 34, fontWeight: FontWeight.w700, height: 1.18, color: tokens.ink)`，移除 UI 衬线；
  - `ShadTextareaTheme` 显式用 `tokens.borderRadiusTile`（24px）；`ShadCardTheme` 用 `tokens.borderRadiusPanel`（26px）；`ShadDialogTheme` 用 `tokens.borderRadiusHeroPanel`（28px）；`ShadInputTheme` 聚焦描边与 `InputDecorationTheme.focusedBorder` 改为 `tokens.amber`；清除 `workspace_theme.dart:623` 硬编码阴影 `0x241B1917`；
  - `CheckboxThemeData` 选中态用 `tokens.ink` + `tokens.onPrimary` 勾选；`SwitchThemeData` / `ShadSwitchTheme` 选中轨道用 `tokens.amber` + `#FFFFFF` 滑块；
  - `kbGptMarkdownTheme` 链接色改为 `tokens.amber` / `tokens.accentFg`，高亮底改 `tokens.accentSoft`。

---

### 2.3 `apps/editor-host/public/editor.css` 与 `apps/browser-extension/src/popup/popup.css` 对齐契约

#### `apps/editor-host/public/editor.css`（Phase 2）
- 头部 `:root[data-theme="light"]` 与 `:root[data-theme="dark"]` 完整同步 §2.1 的全部 Native `--kb-*` 变量。
- **WebView 无缝实感阅读底**：`html, body { background: var(--kb-reading-surface-solid); }`（Light `#FBFBFA` / Dark `#151518`），与 Flutter 外层 28px 实感纸面无缝衔接，规避 WebView 透明混合闪烁。
- **正文标题字体修复**：当前 `.tiptap h1, h2, h3` 硬编码了 `var(--kb-font-reading-serif)`；改为默认使用 `var(--kb-font-ui)`，仅在 `:root[data-font="serif"]` 时将 `#doc-title`、`.tiptap` 及 `h1/h2/h3` 切换为 `var(--kb-font-reading-serif)`。
- **正文容器与内嵌块**：
  - `.tiptap blockquote` 右侧圆角改用 `var(--kb-radius-ribbon)`（8px），背景用 `color-mix(in srgb, var(--kb-well) 65%, transparent)`；
  - `.tiptap aside[data-callout-kind]`、`.tiptap .tableWrapper`、`.tiptap [data-type="details"]`、`.tiptap [data-type="column"]`、`.tiptap .html-card`、`.tiptap pre` 统一用 `var(--kb-radius-tile)`（24px）或 `var(--kb-radius-ribbon)`（8px，行内代码块/内链徽章），彻底消除 12–16px 圆角；
  - `.tiptap .ProseMirror-selectednode`、`.column-resize-handle`、`.tiptap hr.ProseMirror-selectednode`、`.block-move-target` 与焦点框统一改用 `var(--kb-amber)`（非 `var(--kb-primary)`）。
- **浮动选区/表格工具条与弹层**：
  - `.selection-toolbar`、`.table-toolbar` 升级为胶囊/大圆角玻璃条（`border-radius: 9999px`，`::before` 使用 `var(--kb-glass)` + `backdrop-filter: blur(24px)` + `0.5px solid var(--kb-rim-flat)` + `inset 0 0.5px 0 var(--kb-rim-top)` + `var(--kb-shadow-glass)`），激活按钮改为 `background: var(--kb-well); color: var(--kb-amber); border-radius: 9999px;`；
  - `.selection-panel`、斜杠命令菜单、内链候选弹窗改用 `border-radius: var(--kb-radius-panel)`（26px）、`var(--kb-glass)` + `blur(24px)` + `var(--kb-rim-flat)`，选中项为 `var(--kb-well)` + `var(--kb-amber)` 图标；
  - 尊重 `@media (prefers-reduced-transparency: reduce)`、`@media (forced-colors: active)`、`@media (prefers-reduced-motion: reduce)`。

#### `apps/browser-extension/src/popup/popup.css`（Phase 1）
- 复用 `@import "@dontskb/ui/tailwind.css"` 注入的全部 Native Token，所有 `var(..., fallback)` 的后备十六进制同步更新为 Native 值（禁止残留 `#fcfaf6` / `#c4573a` / `#1a1918`）。
- **Popup 大气底**：`.ext-popup` 渲染 `quiet` 大气双层渐变（`#F6F6F4` / `#0B0B0D` + 顶部冷雾 `#DCE5EB` + 右上局部暖辉 `#F2C97A`），宽度保持 `min(380px, 100vw)`。
- **透明顶栏（`.ext-head`）**：移除 `border-bottom` 与实色背景，改为透明悬浮顶栏；`.ext-brand-title` 移除衬线改用 `var(--kb-font-ui)` `16px / 600`；`.ext-brand-glyph` 使用 `var(--kb-amber)`；右上 `.ext-icon-btn` 升级为 `34px × 34px` 悬浮玻璃圆钮（`border-radius: 9999px`，`var(--kb-glass)` + `0.5px` 白边 + `shadow-glass`）。
- **玻璃面板（`.ext-snapshot` / `.ext-card` / `.ext-settings-card` / `.ext-recent-panel`）**：升级为 `24px`（`var(--kb-radius-tile)`）磨砂玻璃面板（`var(--kb-glass)` + `blur(24px)` + `0.5px` 顶光白边 + `var(--kb-shadow-glass)`），`.ext-snapshot-title` / `.ext-card-title` 统一为系统字体 `15px / 600`（去衬线）。
- **输入与标签**：`.ext-textarea` 采用 `24px` 玻璃面板圆角与 `var(--kb-amber)` 光标；`.ext-input` / `.ext-tags-box` 采用 `9999px` 玻璃胶囊（多标签换行时退为 `24px` 玻璃面板），聚焦环用 `var(--kb-amber)` + `var(--kb-ring)`；`.ext-chip` 采用 `28px` 高度 `var(--kb-well)` 胶囊（语义状态标签优先纯文字 `12px`，仅关键状态保留极轻语义胶囊）。
- **主行动按钮（`.ext-primary-btn`）**：全宽 `46px` 胶囊（`border-radius: 9999px`），填充 `var(--kb-glow)`（`#F2C97A` / `#F3CB84`），文字 `15px / 600` 恒为 `#111113`；快捷键徽标 `.ext-btn-kbd` 改为 `rgb(17 17 19 / 0.10)` 底配 `#111113` 字色。`.ext-secondary-btn` 改为同高玻璃胶囊。

---

## 3. Native 硬性规则与方案 A 写作适配细则

### 3.1 大气背景（Atmosphere Backdrop）精确配方

大气背景在根视口层绘制**一次**，铺满整个窗口（包含移动端状态栏安全区），`pointer-events: none`，所有内容与玻璃面板在其上滚动。

#### 场景映射表

| 变体 | 适用页面（Web & Flutter） | 视觉特征 |
| --- | --- | --- |
| **`quiet`**（默认） | 文档写作工作区、收集箱、Agent 对话态、全部页面、回收站、设置、站内博客管理、浏览器扩展 Popup | 顶部 `330px` 轻冷雾（90%→0%）+ 右上局部柔暖辉（34%→0%，半径 250px），保证长时间编辑平静通透 |
| **`scenic`**（视觉引导） | 工作区首页、登录页、Agent 空态 Hero、空知识库引导页 | 顶部 `580px` 三段冷暖天雾 + 右上 80%/175px 太阳柔辉（55%→16%→0%）+ 30px 微微模糊 `#FFFBF0` 奶油光盘（远离数字区域） |
| **`warm-scenic`**（可选预留） | 发布成功回执 Hero / 夜间或里程碑展示 | 顶部改用 `dusk` `#F4E2C8`，暖辉半径扩大至视口宽 78%（85%→36%→0%） |

#### Web CSS 精确配方（`@dontskb/ui/kit/atmosphere` + `theme.css`）

```css
/* Quiet Backdrop — Light */
.kb-atmosphere[data-variant="quiet"] {
  background-color: var(--kb-canvas);
  background-image:
    radial-gradient(250px 250px at 92% 85px, rgb(242 201 122 / 0.34) 0%, rgb(242 201 122 / 0) 100%),
    linear-gradient(180deg, rgb(220 229 235 / 0.90) 0%, rgb(220 229 235 / 0) 330px);
}
[data-theme="dark"] .kb-atmosphere[data-variant="quiet"] {
  background-color: var(--kb-canvas);
  background-image:
    radial-gradient(250px 250px at 92% 85px, rgb(243 203 132 / 0.16) 0%, rgb(243 203 132 / 0) 100%),
    linear-gradient(180deg, rgb(20 26 32 / 0.92) 0%, rgb(20 26 32 / 0) 330px);
}

/* Scenic Backdrop — Light (Hero / 首页 / 登录 / Agent 空态) */
.kb-atmosphere[data-variant="scenic"] {
  background-color: var(--kb-canvas);
  background-image:
    radial-gradient(min(50vw, 420px) min(50vw, 420px) at 80% 175px,
      rgb(242 201 122 / 0.55) 0%,
      rgb(242 201 122 / 0.16) 33%,
      rgb(242 201 122 / 0) 100%),
    linear-gradient(180deg,
      #dce5eb 0%,
      #f3efe8 325px,
      var(--kb-canvas) 476px,
      var(--kb-canvas) 580px);
}
[data-theme="dark"] .kb-atmosphere[data-variant="scenic"] {
  background-color: var(--kb-canvas);
  background-image:
    radial-gradient(min(50vw, 420px) min(50vw, 420px) at 80% 175px,
      rgb(243 203 132 / 0.24) 0%,
      rgb(243 203 132 / 0.08) 33%,
      rgb(243 203 132 / 0) 100%),
    linear-gradient(180deg,
      #141a20 0%,
      #101216 325px,
      var(--kb-canvas) 476px,
      var(--kb-canvas) 580px);
}

/* Scenic 奶油光盘（仅 scenic 渲染，保持在 Hero 数字右侧/上方，不叠压数字） */
.kb-atmosphere-disc {
  position: absolute;
  left: 80%;
  top: 175px;
  width: 30px;
  height: 30px;
  transform: translate(-50%, -50%);
  border-radius: 9999px;
  background: #fffbf0;
  filter: blur(5px);
  opacity: 0.92;
  pointer-events: none;
}
[data-theme="dark"] .kb-atmosphere-disc {
  background: #f3cb84;
  opacity: 0.22;
  filter: blur(9px);
}

/* Warm-Scenic Backdrop */
.kb-atmosphere[data-variant="warm-scenic"] {
  background-color: var(--kb-canvas);
  background-image:
    radial-gradient(min(78vw, 620px) min(78vw, 620px) at 80% 300px,
      rgb(242 201 122 / 0.85) 0%,
      rgb(242 201 122 / 0.36) 38%,
      rgb(242 201 122 / 0) 100%),
    linear-gradient(180deg,
      var(--kb-dusk) 0%,
      #f3efe8 340px,
      var(--kb-canvas) 540px);
}
[data-theme="dark"] .kb-atmosphere[data-variant="warm-scenic"] {
  background-image:
    radial-gradient(min(78vw, 620px) min(78vw, 620px) at 80% 300px,
      rgb(243 203 132 / 0.32) 0%,
      rgb(243 203 132 / 0.12) 38%,
      rgb(243 203 132 / 0) 100%),
    linear-gradient(180deg,
      var(--kb-dusk) 0%,
      #141210 340px,
      var(--kb-canvas) 540px);
}
```

> **桌面宽屏光晕约束**：在 `≥1024px` 桌面端，`scenic` 光晕半径封顶 `420px`，中心定位于主内容区右上 `80% / 175px`（避开左侧标题/主数字），确保左上角永远保持清冽的冷灰蓝雾 `#DCE5EB`，绝不把整个屏幕染黄。
> **移动端状态栏透明修正**：移除 `apps/web/src/styles/base.css` 中 `html[data-platform="mobile"]::before { background: var(--kb-paper); }` 的实色顶栏遮罩，使大气自然延伸到状态栏之下。

#### Flutter `KbAtmosphereBackdrop`（`CustomPainter`）配方

在 `apps/flutter_client/lib/ui/core/kb_atmosphere.dart` 实现 `KbAtmosphereBackdrop(variant: KbAtmosphereVariant.quiet | scenic | warmScenic)`，使用 `RepaintBoundary` + `CustomPaint` 绘制三层：
1. 底色填充 `tokens.canvas`；
2. 顶部垂直 `ui.Gradient.linear`：
   - `quiet`：`0..330` 逻辑像素，Light `mist(0.90) -> mist(0.0)` / Dark `mist(0.92) -> mist(0.0)`；
   - `scenic`：`0..580` 逻辑像素，stops `[0.0, 0.56, 0.82, 1.0]`，Light `[#DCE5EB, #F3EFE8, #F6F6F4, #F6F6F4]` / Dark `[#141A20, #101216, #0B0B0D, #0B0B0D]`；
   - `warmScenic`：`0..540`，顶部改用 `tokens.dusk`；
3. 右上 `ui.Gradient.radial`：
   - `quiet`：圆心 `Offset(size.width * 0.92, 85)`，半径 `250`，`glow(0.34 -> 0)`（Dark `0.16 -> 0`）；
   - `scenic`：圆心 `Offset(size.width * 0.80, 175)`，半径 `math.min(size.width * 0.5, 420)`，stops `[0.0, 0.33, 1.0]`，Light `glow(0.55 -> 0.16 -> 0)` / Dark `glow(0.24 -> 0.08 -> 0)`，叠加 `MaskFilter.blur(BlurStyle.normal, 5)` 半径 `15` 的 `#FFFBF0`（Dark `glow(0.22)`）柔光盘。
4. 高对比模式（`MediaQuery.highContrastOf(context)`）直接退回纯色 `tokens.canvas`。

---

### 3.2 悬浮磨砂玻璃与四级材质规范

| 材质工具类（Web） | Flutter 组件 | 填充 + 模糊 | 顶光白边（0.5px） | 阴影 | 无障碍回退 |
| --- | --- | --- | --- | --- | --- |
| `kb-glass-panel` | `KbGlassPanel` | `var(--kb-glass)` + `blur(24px)`（无 blur 回退 `var(--kb-glass-fallback)`） | `border: 0.5px solid var(--kb-rim-flat)` + `inset 0 0.5px 0 var(--kb-rim-top)`（Hero 卡可选 mask 渐变边 95%→25%） | Light: `var(--kb-shadow-glass)`<br>Dark: `none` | 降透明：`var(--kb-glass-solid)` + `1px solid var(--kb-hairline)`，去 blur；`forced-colors`: `Canvas` + `1px solid CanvasText` |
| `kb-glass-clear` | `KbGlassPanel.clear` | `var(--kb-glass-clear)` + `blur(24px)` | 同上 | 同上 | 降透明：`var(--kb-glass-clear-solid)` + `1px solid var(--kb-hairline)` |
| `kb-glass-chrome` | `KbGlassCircle` / `KbGlassCapsule` | 同 `kb-glass-panel`，圆角 `9999px` | 同上 | 同上 | 同上 |
| `kb-reading-sheet` | `KbReadingSheet` | `var(--kb-reading-surface)`（WebView/移动端实色回退 `var(--kb-reading-surface-solid)`） | `0.5px solid var(--kb-rim-flat)` + `inset 0 0.5px 0 var(--kb-rim-top)` | Light: `var(--kb-shadow-glass)`<br>Dark: `none` | 降透明：`var(--kb-reading-surface-solid)` + `1px solid var(--kb-hairline)` |

Web CSS 核心实现参考（定义于 `packages/ui/src/kit/theme.css`）：

```css
@utility kb-glass-panel {
  background: var(--kb-glass-fallback);
  border: 0.5px solid var(--kb-rim-flat);
  box-shadow: inset 0 0.5px 0 0 var(--kb-rim-top), var(--kb-shadow-glass);
  @supports (backdrop-filter: blur(1px)) {
    background: var(--kb-glass);
    -webkit-backdrop-filter: blur(var(--kb-blur-glass));
    backdrop-filter: blur(var(--kb-blur-glass));
  }
  @media (prefers-reduced-transparency: reduce) {
    background: var(--kb-glass-solid);
    border-color: var(--kb-hairline);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
  @media (forced-colors: active) {
    background: Canvas;
    border: 1px solid CanvasText;
    box-shadow: none;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}
```

> **材质与合成铁律**：
> 1. **禁止玻璃套玻璃**：面板内部不再嵌套二级玻璃卡片，子块使用 `bg-kb-well` 凹槽或 `0.5px` `--kb-hairline` 分隔。
> 2. **Flutter 平台视图（`WKWebView` / `AppKitView` / `AndroidViewSurface`）`BackdropFilter` 严格护栏**：
>    - **严禁将 `BackdropFilter` 叠放在 `EditorView`、`AppKitView` 或 `AndroidViewSurface` 之上**（macOS `AppKitView` 在 Flutter 背景模糊下会出现合成伪影/闪烁，Android Hybrid Composition 叠加实时模糊 GPU 开销极高）；
>    - 严禁对包裹 WebView 的编辑宿主施加 `Opacity`、`Scale` 或动态圆角裁切动画；
>    - 所有可能覆盖在编辑区上方的 Popover、菜单、命令面板或浮条，采用高不透明半实感底色 `tokens.readingSurface`（`~0.92`，**不启 `BackdropFilter`**）；
>    - 真实 `BackdropFilter(sigmaX: 24, sigmaY: 24)` 仅用于 **Flutter-over-Flutter** 区域（位于编辑纸面**旁侧**而非重叠的悬浮玻璃侧栏/右栏、移动端悬浮胶囊底栏、首页/收集箱/设置/登录玻璃面板），并受 `MediaQuery.highContrastOf(context)` 与降透明策略保护。
> 3. **移动端悬浮底栏可读性增强**：`MobileNav` / `WorkspaceMobileBottomNav` 的 62px 悬浮胶囊采用稍高不透明度 `--kb-glass-chrome`（Light `0.82` / Dark `0.78` + `blur(24–28px)`），并在视口底部加一层 `pointer-events: none` 的极轻大气底渐变遮罩（`height: 112px`，`var(--kb-canvas)` 75% → 0%），确保从底栏下方滚过的列表文字绝不与 Tab 标签产生视觉冲突。

---

### 3.3 色彩配额与交互强调纪律

- **Amber（`#B4791F` / `#E9B45C`）预算**：每屏严格 **2–4 处小标记**：
  1. 当前选中的主导航项（侧栏/底栏图标+标签）；
  2. 列表中至多 1 条“当前 / 进行中 / 待处理”行的图标与副行（普通历史列表 0 条琥珀行）；
  3. 活动图表已走曲线与发光 now marker（合算 1 处）；
  4. 上下文胶囊图标、输入框光标或当前激活 Tab 下划线。
  - 若需更多层次，使用字重（400 → 600）与字号，绝不追加琥珀色块或第二强调色。
- **Glow（`#F2C97A` / `#F3CB84`）预算**：
  - 仅用于背景/now marker 径向光晕、曲线下方渐变填充（42%→4%）、周期条高亮段，以及**每屏至多 1 个主行动胶囊按钮**（如桌面端“新建页面”/“收集”/“发送”，移动端收集箱独立 `+` 圆键或详情页底部主按钮）。
  - **对比铁律**：Glow 上所有文字与图标恒为 Ink `#111113`（亮暗模式完全一致）；严禁在 Glow 或 Amber 填充上放置白色文字。
- **语义色**：错误 `#C2452D`（Dark `#E8745E`）、成功 `#3F7D58`（Dark `#63B583`）必须配合明确中文文案（如“保存失败”“已保存”“新增/移除”），绝不仅靠颜色区分状态，也不给普通数值涨跌加红绿。

---

### 3.4 字体与数字排版规则

- **全 UI 系统字体**：所有导航、大标题、首页问候、卡片标题、按钮、表单、统计、Agent 对话、设置与扩展均使用 `--kb-font-ui`（SF Pro / PingFang SC）。**彻底清除 UI Chrome 上的 `font-kb-serif`、`uppercase` 全大写与宽字母追踪**。
- **长文写作保留**：文档正文（`.document-editor-content` / `.tiptap`）与文档标题（`#doc-title`）保留用户账号字体偏好（默认 `--kb-font-ui`，选择衬线时切至 `--kb-font-reading-serif` `Songti SC`）。代码块、行内代码、终端与快捷键继续使用 `--kb-font-mono`。
- **完整排版层级表**：

| 角色 | 移动端（`<768px`） | 桌面端（`≥768px`） | 字重 | 字距（拉丁/数字；中文恒 0） | 颜色 |
| --- | --- | --- | --- | --- | --- |
| Hero 主数字 | `72–96px`（375 屏降 `72–80px`） | `72–84px` | `500` | `-0.025em` | `ink` |
| Hero 单位（同基线） | `30–38px`（~40%） | `30–34px` | `500` | `0` | `ink-2` |
| 面板主数字 / 单位 | `56–64px` / `24–26px` | `48–56px` / `20–24px` | `500` | `-0.025em` / `0` | `ink` / `ink-2` |
| 瓦片数字 / 单位 | `36px` / `17px` | `32–36px` / `15–17px` | `500` | `-0.025em` / `0` | `ink` / `ink-2` |
| 列表页大标题（Large Title） | `34px` | `28–30px` | `700` | `0` | `ink` |
| Hero 结论句（Statement） | `20px` | `18–20px` | `600` | `0` | `ink` |
| 眉标（Hero Eyebrow） | `17px` | `15px` | `600` | `0` | `ink-2` |
| 列表行标题 / 正文 | `17px`（当前行 `600`） | `14–15px`（当前行 `600`） | `400` | `0` | `ink` |
| 列表行尾随数值（`tabular-nums`） | `17px` | `13.5–14px` | `400` | `0` | `ink-2` |
| 分组标题 / 瓦片标签 | `15px` | `13px` | `600` | `0` | `ink-2` |
| 面板标题 | `15–17px` | `15px` | `600` | `0` | `ink` |
| 副行 / 注释 | `15px` | `12.5–13px` | `400` | `0` | `ink-2` |
| Stamp 标签 / 数值 | `13px` / `17px`（`tabular-nums`） | `12px` / `16px` | `400` / `600` | `0` | `ink-2` / `ink` |
| 图表标注 / 坐标轴 | `13px` / `12px`（当前期 `700 ink`） | `12px` / `11.5px` | `600` / `400` | `0` | `ink` / `ink-2` |
| 底栏 Tab 标签 | `10px` | — | `600` | `0` | `ink` / `amber` |
| 长文文档标题 / 正文 | `26px/650` / `16px/1.8` | `28px/650` / `16px/1.82` | `650` / `400` | `-0.01em` / `0` | `ink` |

- **数字硬性原则**：主数字绝不用 `700/800` 粗体、绝不用 `300` 细体、`line-height: 1.05`；主数字与单位之间 `3px` 间距、多组值间间距为主数字的 13%（如 `14 天`、`6 h 37 m`）；列表/印章/时间戳/坐标轴一律开启 `font-variant-numeric: tabular-nums`。

---

## 4. 跨端空间布局架构

### 4.1 桌面端布局（Web `≥768px` · Flutter macOS `≥680px`）

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│  [Atmosphere Backdrop: #F6F6F4 + 左上冷雾 #DCE5EB + 右上暖辉 #F2C97A]        │
│                                                                             │
│  ┌─ 26px 玻璃侧栏 ──┐  [透明顶栏: 悬浮玻璃圆钮 / 面包屑胶囊 / 动作圆钮]      ┌─ 26px 玻璃右栏 ──┐
│  │ (外距 16px)       │                                                      │ (按需并排, 外距16) │
│  │ [◇] DontsKb  [◧] │  ┌────────────────────────────────────────────────┐  │ Agent / 详情 /   │
│  │ ( 🔍 搜索...   ) │  │ 28px 实感阅读纸面 (--kb-reading-surface)        │  │ 收集阅读 / 产物  │
│  │                  │  │   文档写作：680/900px 居中长文，高对比安静专注   │  │                  │
│  │ ◉ 首页 (Well+琥珀)│  │   首页/收集/Agent：透明底，直接排列 24/26/28px  │  │  ┌────────────┐  │
│  │ ○ 收集箱     12  │  │   悬浮磨砂玻璃面板与清晰空气间距 (14px)          │  │  │  Composer  │  │
│  │ ○ Agent          │  │                                                │  │  │    [Glow➤] │  │
│  │ ─── 0.5px ────── │  │                                                │  │  └────────────┘  │
│  │ 收藏 / 页面树     │  │                                                │  │                  │
│  │                  │  └────────────────────────────────────────────────┘  │                  │
│  │ ─── 0.5px ────── │                                                      │                  │
│  │ 博客管理 · 设置   │                                                      │                  │
│  │ 账号  [☀/☾] [+]  │                                                      │                  │
│  └──────────────────┘                                                      └──────────────────┘
└─────────────────────────────────────────────────────────────────────────────┘
```

关键工程要求：
- **壳层去实色**：`[data-app-shell]` 承载固定定位的 `AtmosphereBackdrop`；`.workspace-main`、`[data-shell-header-row]`、`<main>` 均为 `bg-transparent`（绝不盖上不透明 `bg-kb-paper`）。
- **悬浮侧栏与外边距**：视口四周采用 `16px` 外边距（`p-4`）与 `14px` 面板间距（`gap-3.5`）；侧栏宽 `244px`（Flutter 默认 `248px`，可调 `200–340px`），容器使用 `kb-glass-panel rounded-kb-panel`（`26px`），折叠时平滑收起宽度与左边距至 `0`，顶栏左上浮出 `40px` 玻璃圆形“展开侧栏”按钮（macOS 紧随 `MacTrafficLightSpacer`）。
- **透明顶栏（`TopBar`）**：高 `48–52px`，全程无底色与底部分隔线；标题与状态以轻量胶囊或居中文本呈现，两侧动作按钮采用 `40px` 悬浮玻璃圆钮（`kb-glass-chrome`）或 `40px` 玻璃胶囊。文档滚动后如标题出现，通过小型悬浮玻璃胶囊淡入而非把整条顶栏刷成实色。
- **右侧并排面板**：宽屏打开详情 / Agent / 收集箱阅读 / 产物画布时，位于主内容右侧并保留 `14px` 空气间隙（透明可拖拽分隔热区，仅 hover/dragging 显现柔和 `2px` 琥珀指示线），自身为 `26px` 悬浮玻璃面板；中窄屏（Web `<1180px` 通用 / `<1024px` 阅读）退回 `28px` 左侧圆角磨砂玻璃右滑 Sheet。
- **桌面阅读面（文档页专用）**：`DocumentEditor` 外包 `kb-reading-sheet rounded-kb-hero-panel`（`28px`，Light `0.92` 暖白 / Dark `0.92` 深黑曜石），与左右悬浮玻璃侧栏/右栏之间严格并排不重叠，保证长文写作具备纸面般纯净的高对比度，且在 macOS Flutter 端避免任何 `BackdropFilter` 叠压 `AppKitView`。

---

### 4.2 移动端布局（窄屏 Web `<768px` · Flutter Android `<680px`）

严格对标参考图 `native.jpg` 的 4 屏语法：

```text
┌────────────────────────────────────┐   ┌────────────────────────────────────┐
│ 9:41  [大气直通状态栏下方]     ●●● │   │ 9:41  [quiet 大气直通状态栏]   ●●● │
│                                    │   │                                    │
│ (✦ DontsKb)           (≡)    (+)   │   │ (≡)                     (🔍)  (⋯) │
│                                    │   │                                    │
│ 今日写作 · 12月5日           ☼     │   │ 收集箱                             │
│ 14 天                              │   │ ╭──────────┬──────────┬──────────╮ │
│ 近 30 天编辑 12 篇，收集 19 条      │   │ │   全部   │   星标   │  已归档  │ │
│ 收集箱有 5 条待整理                 │   │ ╰──────────┴──────────┴──────────╯ │
│                                    │   │                                    │
│ ╭─ 28px Clear Glass ─────────────╮ │   │ ╭─ 26px Glass List Panel ────────╮ │
│ │ 写作活跃度         [7天|30天]  │ │   │ │  ✦  待整理：Liquid Glass 笔记  │ │
│ │     ╭───●(发光白环)······      │ │   │ │     今天 10:24 · 链接          │ │
│ │ ─────────────────────────────  │ │   │ │  ────────────────────────────  │ │
│ │ 编辑 12    收集 19    对话 8   │ │   │ │  📄 关于本地草稿顺序的想法     │ │
│ ╰────────────────────────────────╯ │   │ │     昨天 · 想法                │ │
│                                    │   │ │  ────────────────────────────  │ │
│ ┌────┐ ┌────┐ ┌────┐ ┌────┐ (24px) │   │ │  🖼 架构白板截图               │ │
│ │新建│ │随记│ │导入│ │全部│        │   │ │     12月3日 · 图片             │ │
│ └────┘ └────┘ └────┘ └────┘        │   │ ╰────────────────────────────────╯ │
│                                    │   │                                    │
│ 继续写作                           │   │                                    │
│ ╭─ 26px Glass List Panel ────────╮ │   │                                    │
│ │ 📄 2026 年度写作计划  10分钟前 ›│ │   │                                    │
│ ╰────────────────────────────────╯ │   │                                    │
│  ┌───────────────────────┐  ┌───┐  │   │  ┌───────────────────────┐  ┌───┐  │
│  │ (◉首页)  收集箱  Agent │  │🔍 │  │   │  │  首页  (◉收集箱) Agent│  │ + │  │
│  └───────────────────────┘  └───┘  │   │  └───────────────────────┘  └───┘  │
│   62px 悬浮玻璃胶囊底栏    62px玻璃圆│   │   62px 悬浮玻璃胶囊底栏  62px Glow圆│
└────────────────────────────────────┘   └────────────────────────────────────┘
```

核心规格（两端严格一致）：
1. **顶部透明栏**：不画底色、不画底线。按钮为 `44px × 44px` 浮动玻璃圆钮（`20px` Ink 图标），位于状态栏安全区正下方，外边距 `20px`（Hero 屏）或 `16px`（列表屏）。首页左侧采用 `44px` 高玻璃上下文胶囊（13px 琥珀图标 + 16px/600 Ink 名称，点击可打开侧滑抽屉）。
2. **大标题页（收集箱 / 全部页面 / 设置 / 博客管理）**：`quiet` 大气底，浮动工具栏下方 `12px` 放左对齐 `34px / 700` Ink 大标题（16px 边距），紧接全宽 `32px` 胶囊分段控件（`Well` 轨道 + 2px 缩进白胶囊滑块 + `shadow-segment`）。
3. **悬浮玻璃胶囊底栏 + 独立圆按钮**：
   - 定位：`fixed` 悬停于底部 `calc(20px + max(env(safe-area-inset-bottom, 0px), var(--mobile-safe-bottom, 0px)))`，左右边距 `20px`；软键盘弹出（`html[data-keyboard=open]` / Android `viewInsets.bottom > 0`）或进入全屏编辑器/二级详情页时自动隐藏。
   - **主胶囊**：高 `62px`，`rounded-full`，`--kb-glass-chrome`（Light `0.82` / Dark `0.78` + `blur(24–28px)` + 0.5px 白边 + `shadow-glass`）；包含 `首页 / 收集箱 / Agent`（Agent 关闭时自动收缩为 2 项），弹性占满除独立圆按钮外的宽度（与右侧圆按钮间隔 `10px`），其后辅以 `112px` `pointer-events-none` 底部大气渐隐遮罩防止滚动文字串扰。
   - **Tab 项**：每个 `24px` 图标在 `10px / 600` 标签之上；选中项背景为内缩 `4px` 的 `Well`（`#ECECE9` / `#2A2A2E`）胶囊，图标与文字为 **Amber**（`#B4791F` / `#E9B45C`）；未选中项透明底，图标与文字为 **Ink**（`#111113` / `#F5F5F7`）。收集箱未读 / Agent 待确认红点改为 `6px` 琥珀圆点。
   - **独立 `62px` 圆按钮**：
     - 首页 / 知识库 / Agent 视图：标准 `kb-glass-chrome` 玻璃圆 + `24px` Ink `Search` 图标，点击呼出全局搜索。
     - 收集箱视图：填充 `Glow`（`#F2C97A` / `#F3CB84`）+ `0.5px` 白边 + `shadow-glass` + `24px` Ink `#111113` `Plus` 图标，承担唯一单手“+ 随手记”主入口（取消页面内重复 FAB）；搜索改由顶栏右上 `44px` 玻璃圆按钮触发。
   - **底部滚过空间**：有底栏的滚动容器底部预留 `100px + safe-area`，让列表自然滚入玻璃底栏下方。
4. **侧滑抽屉与底部 Sheet**：
   - 左侧导航抽屉（含博客管理、设置、收藏、页面树、账号与主题切换）：`28px` 右侧圆角磨砂玻璃面板，从左滑入覆盖底栏。
   - 底部 Sheet / 表单弹窗：`28px` 顶部圆角磨砂玻璃，顶部居中 `36px × 5px` `ink-3` 拖拽条；详情/表单底部唯一主操作为全宽 `50px` Glow 胶囊按钮（`#111113` 17px/600 文字）。

---

## 5. 全端组件映射表

### 5.1 Web `@dontskb/ui/kit/*` 公共组件（Phase 1 · `ui-kit`）

#### 新增 4 个 Native 核心原语（遵循 `packages/ui/package.json` 的 `./kit/*` 导出）

| 模块路径 | 导出组件 | 关键 Props 与视觉规格 |
| --- | --- | --- |
| `@dontskb/ui/kit/atmosphere` | `AtmosphereBackdrop` | `variant?: 'quiet' \| 'scenic' \| 'warm-scenic'`、`fixed?: boolean`；渲染大气渐变与 `scenic` 柔光盘，`aria-hidden="true"`、`pointer-events-none` |
| `@dontskb/ui/kit/glass-panel` | `GlassPanel` | `material?: 'glass' \| 'clear' \| 'reading'`、`radius?: 'tile' \| 'panel' \| 'hero'`、`asChild?: boolean`；内置 0.5px 顶光白边、24px 模糊与无障碍回退 |
| `@dontskb/ui/kit/figure` | `Figure` | `size?: 'hero' \| 'panel' \| 'tile'`、`value: string \| number`、`unit?: string`、`unitPosition?: 'suffix' \| 'prefix'`；`font-medium` 500 字重、40% `ink-2` 基线对齐单位、`line-height: 1.05` |
| `@dontskb/ui/kit/list-row` | `ListPanel`, `ListRow`, `SingleRowPanel`, `StatTile`, `Stamps` | `ListPanel`（26px 玻璃、`py-1`）；`ListRow`（54/66px 行高、30px 裸图标列、60px 内缩 `0.5px` `--kb-hairline`、`state?: 'default' \| 'current' \| 'inactive'`、tabular 尾随值 + Ink-3 chevron）；`SingleRowPanel`（24px、72px 高）；`StatTile`（24px、18×16px 内距、36px 数字）；`Stamps`（左/中/右三栏 13px/17px tabular） |

#### 既有 22 个 Kit 原语 Native 改造对照

| 组件路径 | 旧样式（Light Editorial Paper） | 新样式（Stringers Native） |
| --- | --- | --- |
| `kit/button` | 10px 圆角；primary 墨黑底白字；secondary 实白底+灰框 | **胶囊 `rounded-full`**；`primary` 显式绑定 **`bg-kb-glow text-kb-on-glow hover:bg-kb-glow-hover`**（Glow `#F2C97A`/`#F3CB84` + 恒定 Ink `#111113` 字 + 0.5px 白边）；`secondary` 为玻璃胶囊（`kb-glass-chrome` + Ink 字）；`ghost` 透明底 hover `bg-kb-hover`；`danger` 浅危底 `bg-kb-danger-tint text-kb-danger`（实底危按需用 `bg-kb-danger-solid text-kb-on-danger`）；按压 `active:scale-[0.97] active:opacity-70`。`IconButton` 增加 `variant="glass"`（40px 桌面 / 44px 移动悬浮玻璃圆钮 `rounded-full`） |
| `kit/input` | 10px 圆角白底灰框 | 单行 `rounded-full` 玻璃胶囊（`bg-kb-glass` + 0.5px 白边 + `caret-kb-amber`），聚焦态 `border-kb-amber` + `ring-kb-ring`；提供 `variant="inline"` 用于列表面板内无框表单行 |
| `kit/textarea` | 10px 圆角白底灰框 | **`rounded-kb-tile`（24px）** 磨砂玻璃面板底 + `caret-kb-amber` + `focus-visible:ring-kb-ring` |
| `kit/segmented` | 10px 描边轨道 + 8px 白滑块 | **`rounded-full` 32px 高 `bg-kb-well` 无边框轨道** + 内缩 `2px` 的 `#FFFFFF`（Dark `#3A3A40`）胶囊滑块 + `shadow-kb-segment`；选中 `13px/600 ink`，未选 `13px/500 ink-2`；滑移 `250ms` |
| `kit/tabs` | `pill` 10px 描边轨道；`underline` 墨黑下划线 | `pill` 与 `Segmented` 同构（`rounded-full bg-kb-well` + 白胶囊滑块）；`underline` 激活指示线改为 `bg-kb-amber`，文字 `font-semibold text-kb-fg` |
| `kit/badge` | 8px 圆角实浅底 | **`rounded-full` 24–28px 胶囊**；`neutral` 用 `bg-kb-well text-kb-ink-2`；`primary/accent` 用 `bg-kb-accent-soft text-kb-accent-fg`（22% Glow + 琥珀字）；`warning/danger/success` 浅语义底配语义字色（列表行内普通状态优先纯文字不用胶囊） |
| `kit/checkbox` | 5px 圆角、`bg-kb-primary` 选中 | 6px 圆角、`border-kb-control`；选中态保持 **`bg-kb-primary text-kb-on-primary`**（深墨底+亮勾，保护每屏 2–4 处琥珀配额），聚焦环 `ring-kb-ring` |
| `kit/switch` | 墨黑选中轨道 | 胶囊轨道；未选 `bg-kb-well`（Dark `bg-kb-control`），**选中 `bg-kb-amber`** + 白色 `#FFFFFF` 圆形滑块 + `shadow-kb-segment` |
| `kit/select` & `kit/combobox` | 10px 触发器 + 16px 实白弹层 | 触发器为 `rounded-full` 玻璃胶囊；弹层为 **`rounded-kb-panel`（26px）`kb-glass-panel`**；条目 hover `bg-kb-well`、`rounded-kb-ribbon`（8px）；已选勾选图标 `text-kb-amber` |
| `kit/dropdown-menu` & `kit/context-menu` | 16px 菜单 + 灰描边 | **`rounded-kb-panel`（26px）`kb-glass-panel`**、`p-1.5`；条目 `rounded-kb-ribbon`（8px）、hover `bg-kb-well`；危险项 `text-kb-danger` |
| `kit/popover` | 16px 实白弹层 | **`rounded-kb-panel`（26px）`kb-glass-panel`** |
| `kit/dialog` | 18px 实白弹窗 | **`rounded-kb-hero-panel`（28px）`kb-glass-panel`**（高密度复杂表单/代码对比可叠加 `bg-kb-reading-surface` 保障可读性），右上关闭按钮为 `32px` 玻璃圆钮；遮罩 `bg-kb-scrim backdrop-blur-(--kb-blur-scrim)` |
| `kit/sheet` | 直角实白抽屉 | 磨砂玻璃面板：`side="bottom"` 顶部 `28px` 圆角 + `36×5px` `bg-kb-ink-3` 拖拽条；`side="left/right"` 暴露侧 `28px` 圆角（桌面浮空或贴边均无硬灰边线） |
| `kit/command` | 16px 实白框 + 2px 赤陶竖条 | **`rounded-kb-hero-panel`（28px）`kb-glass-panel`**，顶部无框玻璃搜索行（16px 放大镜 `text-kb-ink-2`），高亮行 `bg-kb-well` + `text-kb-amber` 图标（取消左侧竖条） |
| `kit/tooltip` | 8px 暗底 | `rounded-full`（单行短提示）或 `rounded-kb-ribbon`（8px），`bg-kb-float-bg text-kb-float-fg` |
| `kit/toast-stack` & `kit/toaster` | 16px 暗底通知条 | **`rounded-full` 胶囊磨砂玻璃通知条**（`kb-glass-panel` + Ink 字 + 裸图标；错误态配 `text-kb-danger` 图标与文字，操作按钮为胶囊） |
| `kit/kbd` | 描边暖灰块 | `rounded-kb-ribbon`（8px），`bg-kb-well text-kb-ink-2 font-kb-mono` 无硬框 |
| `kit/spinner` & `kit/skeleton` | 圆弧转环 / 暖灰骨架 | `Spinner` 保持圆弧几何，轨道 `currentColor/20`、前景 `currentColor`；`Skeleton` 使用 `bg-kb-well`（`rounded-full` / `rounded-kb-ribbon`）微呼吸，降动效静止 |

---

### 5.2 Web 业务界面映射（Phase 1 · 其余 3 切片）

| 业务区域 | 关键文件 | Native 重设计要点 |
| --- | --- | --- |
| **外壳与导航** | `features/shell/app-shell.tsx`, `sidebar.tsx`, `top-bar.tsx`, `area-nav.tsx`, `mobile-nav.tsx`, `account-menu.tsx`, `command-palette.tsx` | 根壳注入 `AtmosphereBackdrop`（首页/登录 `scenic`，其余 `quiet`）；主区与顶栏透明；桌面侧栏 `26px` 悬浮玻璃；品牌区去衬线与红块，改为裸琥珀图标 + 系统字；导航选中态 `bg-kb-well` 胶囊 + 琥珀图标；移动底栏重写为 `62px` 悬浮玻璃胶囊 + 独立 `62px` 圆钮（搜索 / 收集箱 Glow `+`） |
| **工作区首页与活跃度** | `features/workspace/workspace-home.tsx`, `workspace-activity.tsx`, `workspace-activity-day.tsx`, `all-docs-view.tsx` | 首页切为 `scenic` 大气 + 无包裹 Hero Block（眉标、72–96px 500 中等字重主数字 + 40% 灰单位、20px 结论句、15px 副注）；`WorkspaceActivity` 主视觉升级为 `28px` `clear-glass` 面板内的 **Native 琥珀曲线 + 发光白环 now marker + 虚线基线 + 底部三栏 Stamps**（保留 `7天/30天/全部` 胶囊分段切换与按日点击查看 `WorkspaceActivityDay` 弹窗，不再展示多色方格热力图）；下方 4 格 `24px` 快捷操作玻璃瓦片 + `26px` 玻璃列表面板（继续写作 / 最近收集） |
| **文档编辑与富媒体** | `features/workspace/workspace-shell.tsx`, `features/editor/*`, `features/media/*`, `features/diagrams/*`, `features/html/*`, `features/rich-blocks/*`（**严禁改动 `packages/editor/src/browser/rich-blocks.css`**） | 桌面端写作区外包 `28px` `kb-reading-sheet` 实感纸面；选区工具条、表格浮条、查找替换条改为悬浮玻璃胶囊/26px 面板；块选中轮廓改 `var(--kb-amber)`；内嵌块卡片（Callout/Table/HTML/Diagram）升级至 `24px` 圆角；Web 侧 `features/rich-blocks/chart-block.tsx` 采用单色琥珀曲线/柱条 + `tabular-nums`，`mermaid-preview.tsx` 通过 `createMermaidRenderer(...)` 注入 Native 变量（零跨包改动公开博客）；历史审阅、导入导出与冲突对比沿用 `28px` 玻璃/实感 Dialog |
| **收集箱** | `features/captures/**` | `quiet` 大气底 + 移动端 `34px/700` 大标题 + 全宽 `32px` 胶囊分段筛选（`全部 / 星标 / 已归档`）；桌面快速收集区升级为 `26px` 玻璃面板配唯一 Glow 胶囊“收集”按钮；卡片流升级为 `26px` 玻璃面板（单行/多行分组列表或自适应卡片，无灰边框、无 14px 圆角）；右侧详情阅读栏为 `26px` 悬浮玻璃（正文区高可读 `bg-kb-reading-surface`），底部主按钮“用 Agent 整理”采用 Glow 胶囊；多选批量条升级为底部居中悬浮胶囊玻璃条；修复 `capture-workbench.tsx:709`、`quick-capture-bar.tsx:472`、`capture-detail-sections.tsx:559` 危险按钮使用 `bg-kb-danger-solid text-kb-on-danger` |
| **Agent 与 Cuelark** | `features/personal-agent/**`, `cuelark/theme.css` | **`cuelark/theme.css` 全面重映射**：`--background: transparent`、`--card: var(--kb-glass)`、`--primary: var(--kb-glow)`、`--primary-foreground: var(--kb-on-glow)`（仅用于 Cuelark 主按钮，普通前景/边框使用 `--foreground` 与 `--kb-amber`）、`--ring: var(--kb-amber)`、`--signal: var(--kb-amber)`、`--signal-foreground: var(--kb-on-solid)`、`--destructive: var(--kb-danger-solid)`、`--destructive-foreground: var(--kb-on-danger)`、`--success-foreground: var(--kb-on-solid)`、`--warning-foreground: var(--kb-on-solid)`、`--radius: 24px`、`cue-label` 去掉全大写等宽改用 `12px/600` 系统字 `ink-2`。空态使用 `scenic` 大气 + 无衬线 Hero 标题 + `28px` 玻璃 Composer + 玻璃胶囊建议；用户气泡改为 `bg-kb-well` + `text-kb-fg` `24px` 气泡（禁止大块琥珀/黄气泡）；发送主按钮为 Glow 胶囊配 Ink 箭头；思维链采用 `1px --kb-hairline` 竖线 + 琥珀运行点；提案卡/澄清卡/Checkpoint 条/产物画布改用 `26px` 玻璃面板 |
| **设置、站内博客管理、登录与图库** | `features/settings/**`, `features/blog/**`（仅 `/publishing`）, `features/auth/**`, `features/dev/design-system-page.tsx` | 设置页 `SettingsGroup` 升级为 `26px` 玻璃列表面板（54/66px 行、60px 内缩发丝线、去 14px 灰框卡片）；博客管理 `/publishing` 表单与文章列表改用 `26px` 玻璃面板 + 琥珀 underline Tabs + Glow 发布主按钮；登录页采用 `scenic` 大气 + 居中 `28px` 玻璃卡片 + Glow 登录胶囊；`/dev/design-system` 升级为完整 Native 展示画廊（展示 `quiet/scenic` 大气、全部新旧 Token、Glass/Clear/Reading 材质、Hero/Panel/Tile 数字、曲线 now marker、移动端胶囊底栏与 Cuelark 轨迹） |

---

### 5.3 Flutter 原生客户端映射（Phase 2 · `apps/flutter_client`）

| 模块 / 文件 | Native 重设计要点 |
| --- | --- |
| `lib/ui/core/kb_tokens.dart` | 按 §2.2 完整升级 `KbTokens`（Light & Dark），新增 `canvas/well/hairline/ink*/amber/glow*/onGlow/dangerSolid/onDanger/onSolid/mist/haze/dusk/glass*/rim*/readingSurface*/blurGlass/radius*/shadowGlass/shadowSegment` |
| `lib/ui/core/kb_atmosphere.dart` *(新增)* | `KbAtmosphereBackdrop`（`quiet` / `scenic` / `warmScenic` `CustomPainter`）+ `KbAtmosphereScaffold` 便捷壳 |
| `lib/ui/core/kb_glass.dart` *(新增)* | `KbGlassPanel`（`glass` / `clear`）、`KbGlassCapsule`、`KbGlassCircle`（44px 移动 / 40px 桌面）、`KbReadingSheet`（28px 实感纸面）；内置外层 `shadowGlass` + `ClipRRect`/`ContinuousRectangleBorder` + `BackdropFilter(sigma: 24)`（提供 `allowBackdropBlur` 开关，叠加于 WebView 上时强制关闭改用 `readingSurface`）+ `CustomPaint` 0.5px 顶光白边渐变 + `highContrast`/降透明回退 |
| `lib/ui/core/kb_figure.dart` & `kb_list_row.dart` *(新增)* | `KbFigure`（96/64/36px `FontWeight.w500` + 40% `ink2` 基线单位）、`KbListPanel`（26px 玻璃）、`KbListRow`（54/66px、30px 裸图标列、60px 内缩 `0.5px` `hairline`、`isCurrent` 琥珀态）、`KbStatTile`（24px）、`KbStamps` |
| `lib/ui/core/` 既有组件 | `kb_segmented_control.dart`（32px `well` 胶囊轨道 + 白滑块 `shadowSegment`）、`settings_group.dart`（26px 玻璃列表面板）、`kb_status.dart`（胶囊/纯文字语义状态）、`kb_feedback.dart`（胶囊玻璃 Toast 与 28px 玻璃 Dialog）、`kb_motion.dart`（新增 `tab = 250ms`、`panel = 300ms`、`figure = 400ms`、保留 WebView 动画禁令与 `shouldAnimateAmbient`） |
| `lib/app/workspace_theme.dart` | 同步 `ShadThemeData`、`ThemeData`、`kbGptMarkdownTheme`；`primary` 保持 Ink 安全高对比，主按钮显式绑定 `tokens.glow`/`tokens.onGlow`；`destructiveForeground` 与 `onError` 使用 `tokens.onDanger`；全面移除 UI `serifTextStyle` |
| `lib/app/dontskb_app.dart`、`workspace_shell.dart`、`workspace_navigation.dart` 及原生宿主底色 | `DontsKbApp._workspace` 拥有根层 `KbAtmosphereBackdrop`（`homeActive` 时 `scenic`，其余 `quiet`），**绘制于 Android `SafeArea` 之后（背后）**使大气流入边到边状态栏与底部安全区；macOS（`≥680px`）左侧 `WorkspaceSidebarFrame` 改悬浮 `26px` 玻璃侧栏（外边距 16px，折叠后左上悬浮玻璃圆按钮），编辑区置于静态 `28px` `KbReadingSheet`（严禁对 `WKWebView`/`AppKitView` 施加 `BackdropFilter`/opacity/scale/clip 动画，其上浮层使用 `tokens.readingSurface` 免模糊底）；Android（`<680px`）`WorkspaceMobileBottomNav` 重写为底部 `20px` 悬停的 `62px` `glassChrome` 悬浮玻璃胶囊（`首页/收集箱/Agent`，`well` 选中胶囊 + 琥珀图标文字）+ 右侧 `10px` 间隔独立 `62px` 圆钮（搜索玻璃圆 / 收集箱 Glow `+` 圆，保留 `mobile-quick-capture-fab` Key 兼容回归测试）；同步更新 `macos/Runner/MainFlutterWindow.swift`、`macos/Runner/EditorHost.swift`、`android/.../EditorHost.kt`、`android/.../res/values{,-night}/styles.xml` 启动与宿主底色至 `#F6F6F4`/`#0B0B0D` 与 `#FBFBFA`/`#151518` |
| `lib/features/**` | 登录页（`scenic` 大气 + 28px 玻璃卡 + Glow 按钮）、首页（`scenic` + Hero 数字 + `clear` 玻璃 `CustomPainter` 琥珀曲线与发光 now marker + 4 瓦片 + 最近玻璃列表）、收集箱（大标题 + 胶囊分段 + 26px 玻璃卡片与阅读面板）、Agent（**必须同步改造 `features/agent/agent_surface.dart:29-51` 硬编码圆角 8/12/16 与 `Colors.black` 阴影** + `rich_chart_block.dart` 琥珀单色图表 + `agent_workspace_image.dart` 背景色；`well` 用户气泡 + 28px 玻璃 Composer + Glow 发送胶囊 + 1px 思维链与 26px 提案/产物面板）、设置与站内博客管理 |

---

## 6. 分阶段执行与验收矩阵

### 6.1 Phase 1：Web（桌面 + 移动 + Cuelark）与浏览器扩展

#### 并行构建文件归属（经代码审计核实，严格零重叠）
1. **`ui-kit`**：
   - 源码：`packages/ui/src/**`、`apps/web/src/styles/**`、`apps/web/src/ui/**`、`apps/web/src/features/dev/design-system-page.tsx`
   - 测试：`apps/web/tests/unit/{kit/**,ui/**,style-boundaries.test.ts}`、`apps/web/tests/e2e/{soft-glass-surfaces.spec.ts,redesign/design-system.spec.ts}`
2. **`web-shell-home`**：
   - 源码：`apps/web/index.html`、`apps/web/src/{main.tsx,render-app.tsx,vite-env.d.ts}`、`apps/web/src/platform/**`（保持零反向依赖 `features/` 或 `app/`）、`apps/web/src/app/**`、`apps/web/src/features/{shell,workspace,navigation,auth,search,trash}/**`
   - 测试：`apps/web/tests/unit/{app/**,platform/**,features/{shell,workspace,navigation,auth,search,trash}/**}`、`apps/web/tests/e2e/redesign/{shell.spec.ts,remaining-pages.spec.ts}`
3. **`web-editor-captures`**：
   - 源码：`apps/web/src/features/{editor,documents,captures,media,diagrams,html,rich-blocks,imports,exports,assets}/**`（**严禁触碰 `packages/editor/src/browser/rich-blocks.css`** 以防波及公开博客）
   - 测试：`apps/web/tests/unit/features/{editor,documents,captures,media,diagrams,html,rich-blocks,imports,exports,assets}/**`、`apps/web/tests/e2e/{document-review-fidelity.spec.ts,redesign/editor.spec.ts}`
4. **`web-agent-settings-ext`**：
   - 源码：`apps/web/src/features/{personal-agent,settings,blog,tool-plugin}/**`（仅站内 `/publishing`）、`apps/browser-extension/**`
   - 测试：`apps/web/tests/unit/features/{personal-agent,settings,blog,tool-plugin}/**`、`apps/web/tests/e2e/redesign/settings.spec.ts`、`apps/browser-extension/tests/**`

> **依赖顺序**：`ui-kit` 率先落地统一 `--kb-*` Token、`cn.ts` 与 4 个 Native 新原语后，其余 3 路并行推进，最后联合联调与视觉验收。新增共享视觉组件放入 `@dontskb/ui/kit/*` 或 `apps/web/src/ui/`，严禁破坏 `apps/web/feature-boundaries.json`。

#### Phase 1 必跑验证命令（零真实数据库 / 零 Docker）

| 验证维度 | 命令 | 通过标准 |
| --- | --- | --- |
| 代码规范与格式 | `corepack pnpm lint && corepack pnpm format:check` | Biome lint 与格式零报错 |
| 类型检查 | `corepack pnpm --filter @dontskb/ui check && corepack pnpm --filter @dontskb/web check && corepack pnpm --filter @dontskb/browser-extension check` | 零 TS 错误 |
| 单元测试 | `corepack pnpm --filter @dontskb/web test && corepack pnpm --filter @dontskb/browser-extension test` | 全部 Vitest 逻辑与组件测试通过 |
| 产物构建 | `corepack pnpm --filter @dontskb/ui build && corepack pnpm --filter @dontskb/web build && corepack pnpm --filter @dontskb/browser-extension build && corepack pnpm --filter @dontskb/browser-extension test:artifact` | 打包与扩展产物校验通过 |
| 边界与依赖护栏 | `node --test tests/tooling/frontend-feature-boundaries.test.mjs tests/tooling/dependency-boundaries.test.mjs` | 无跨 feature 越界导入、无禁止依赖 |
| 真实浏览器 UI 与视觉核查 | 启动纯前端 Vite（`cd apps/web && corepack pnpm exec vite --port 5174 --strictPort`），检查 `/dev/design-system?theme=light|dark` 及桌面 `1440×900` / 移动 `393×852`，并执行无后端纯 fixture 套件：<br>`E2E_BASE_URL=http://localhost:5174 E2E_LAYOUT_FIXTURE=true corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/redesign/design-system.spec.ts tests/e2e/soft-glass-surfaces.spec.ts tests/e2e/component-system-fixture.spec.ts tests/e2e/redesign/interaction-motion.spec.ts tests/e2e/redesign/leftovers.spec.ts` 及 `corepack pnpm --filter @dontskb/browser-extension test:e2e` | 亮暗双主题、桌面/移动视口、减少透明与减少动效媒体查询均视觉与交互正常，焦点与键盘导航无退化 |
| 差异卫生 | `git diff --check` 且确认 `backend/blog/` 与 `packages/editor/src/browser/rich-blocks.css` 零改动 | 无尾随空白、未越界修改 |

---

### 6.2 Phase 2：内嵌编辑器（`apps/editor-host`）与 Flutter 原生（macOS + Android）

#### 构建顺序与并行归属（严格零重叠）
推荐 **Wave 2A**（`flutter-core-shell` + `editor-host` 并行）→ **Wave 2B**（`flutter-docs-captures` + `flutter-agent-settings` 并行）：
1. **`editor-host`**：`apps/editor-host/**`（含 `public/{editor,code-block,asset-node-view,diagram-block}.css` 与 `tests/document-title.spec.ts` 断言更新；构建后自动刷新 `apps/flutter_client/assets/editor/`）。
2. **`flutter-core-shell`**：`apps/flutter_client/lib/ui/core/**`、`apps/flutter_client/lib/app/**`、`apps/flutter_client/lib/platform/**`、macOS/Android 原生宿主底色（`MainFlutterWindow.swift`, `EditorHost.swift`, `EditorHost.kt`, `values{,-night}/styles.xml`），以及 `test/{ui/**,ui_foundation_probe_test.dart,app/**,platform/**,widget_test.dart}`。
3. **`flutter-docs-captures`**：`apps/flutter_client/lib/features/{documents,captures,tool}/**` 及对应 `test/features/{documents,captures,tool}/**`。
4. **`flutter-agent-settings`**：`apps/flutter_client/lib/features/{agent,settings,blog}/**`（含 `agent_surface.dart` 与 `rich_blocks/**`，仅站内管理）及对应 `test/features/{agent,settings,blog}/**`。

> **关键 SDK 路径要求**：系统默认 `which flutter` 指向 Homebrew 3.44.5（与 `pubspec.yaml` 要求的 `>=3.50.1` 不兼容）。所有 Phase 2 Flutter 命令必须先注入仓库固定版 3.50.1 路径：
> ```sh
> export PATH="/Users/donts/Library/Caches/DontsKb/Flutter/3.50.1/flutter/bin:$PATH"
> ```

#### Phase 2 必跑验证命令

| 验证维度 | 命令 | 通过标准 |
| --- | --- | --- |
| `editor-host` 检查与打包 | `corepack pnpm --filter @dontskb/editor-host check && corepack pnpm --filter @dontskb/editor-host build` | 零错误产出全部内嵌包 |
| `editor-host` 浏览器回归 | `corepack pnpm --filter @dontskb/editor-host test && corepack pnpm --filter @dontskb/editor-host test --browser=webkit` | 选区工具条、查找替换、表格、斜杠菜单在 Chromium/WebKit 全部通过（含 `document-title.spec.ts` 新 Native 断言） |
| Flutter 格式与静态分析 | `export PATH="/Users/donts/Library/Caches/DontsKb/Flutter/3.50.1/flutter/bin:$PATH" && cd apps/flutter_client && dart format --output=none --set-exit-if-changed lib test integration_test pigeons && flutter analyze --no-pub` | 零格式化差异、零 analyzer 警告 |
| Flutter 单元测试 | `cd apps/flutter_client && flutter test --no-pub test` | 全部 78 组 Widget / Token / 壳层测试通过（同步更新 `ui_foundation_probe_test.dart`、`warm_editorial_parity_test.dart`、`mobile_layout_test.dart`、`mobile_overhaul_regression_test.dart`、`captures_screen_test.dart`、`agent_redesign_ui_test.dart` 断言） |
| 平台编译与集成验证 | `flutter build macos --debug --no-pub`（或 `--release --no-pub`）、`flutter test --no-pub integration_test/editor_test.dart -d macos`，以及 Android `./android/gradlew -p android :app:testDebugUnitTest && flutter build apk --debug --target-platform android-arm64` | 原生目标编译与编辑桥集成通过，WebView 宿主无模糊伪影或闪烁回归 |

---

### 6.3 跨端视觉终审 Checklist（对应 `DESIGN.md` §7）

交付前每一端均须逐项核验：
- [ ] **大气存在且通透**：Light `#F6F6F4` / Dark `#0B0B0D` 上清楚呈现左上冷雾 `#DCE5EB`（Dark `#141A20`）与右上局部暖辉 `#F2C97A`，绝不扁平、绝不全屏发黄、绝无旧实色层遮挡状态栏或主列。
- [ ] **零 12–16px 卡片**：全端所有玻璃面板、卡片、浮层、弹窗、抽屉均为 `24 / 26 / 28px` 或 `9999px` 胶囊；行内小元素 ≤ `8px`。
- [ ] **唯一阴影与顶光白边**：玻璃面板具备 0.5px 顶光白边与 24px 模糊；Light 仅使用 `0 10px 30px rgba(17,17,19,0.07)` 柔影，Dark 取消面板阴影由 18%→4% 白边承载立体感。
- [ ] **色相与按钮对比铁律**：每屏 Amber `#B4791F`/`#E9B45C` 标记 ≤ 4 处；每屏至多 1 个 Glow `#F2C97A`/`#F3CB84` 主胶囊按钮且文字恒为 `#111113`；全仓零“白字配黄/琥珀”、零彩色图标方块、零系统蓝或第二强调色。
- [ ] **字体与数字纪律**：全 UI Chrome 为系统字体（无衬线）；主数字为 `500` 中等字重 + 40% `ink-2` 基线单位；列表/时间戳/统计为 `tabular-nums`；长文编辑器保留用户可选衬线字体与高可读实感纸面。
- [ ] **悬浮 Chrome**：桌面侧栏与右栏悬浮于大气之上，顶栏透明；移动端底栏为 `62px` 悬浮玻璃胶囊（`well` 选中胶囊 + 琥珀激活态）+ 独立 `62px` 圆钮（搜索 / 收集箱 Glow `+`）。
- [ ] **无障碍与护栏**：`prefers-reduced-transparency` 回退实色、`forced-colors` 保持高对比轮廓、`prefers-reduced-motion` 关闭循环与位移动画；Flutter `WKWebView` / `AppKitView` / `AndroidViewSurface` 上方零 `BackdropFilter` 与零动态透明度/缩放/裁切动画。
- [ ] **公开博客零改动**：`git status` 与 `git diff` 确认 `backend/blog/` 及共享 `packages/editor/src/browser/rich-blocks.css` 完全未触及。
