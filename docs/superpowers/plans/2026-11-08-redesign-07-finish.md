# 重写子项目 7：收尾 实施计划

> **For agentic workers:** 本计划由 Codex CLI 按任务逐个执行，执行规则见 [docs/redesign/tasks/README.md](../../redesign/tasks/README.md)。全部任务在主线 `redesign`（`/Users/donts/Desktop/DontsKb-redesign`，端口 5174）执行。步骤使用复选框（`- [ ]`）跟踪。

**Goal:** 把还没换的页面换完，删除旧组件、旧图标库与旧样式，修完前几个子项目留下的问题，更新文档并在所有客户端上通过构建与回归，使 `redesign` 可以合入 main。

**Architecture:** 不加新功能。每个任务只做替换与删除，行为测试保持不变（只迁移选择器）。删除前必须用 `grep` 确认零引用，桌面、Android 壳与浏览器扩展也要查。

**Tech Stack:** `@dontskb/ui/kit/*`、Tailwind `kb-` 名称、lucide-react、Vitest、Playwright。

## Global Constraints

- **规格与视觉基准**
  - 规格：[前端界面重写设计](../specs/2026-11-08-frontend-redesign-design.md) 全文，尤其第 1 节范围：Web 全部界面层、`packages/ui`、桌面与 Android 壳、浏览器扩展。
  - 范围外：`apps/blog`、Java 后端、api-client 的接口形状、`packages/editor` 的数据模型。
  - 视觉稿：`docs/redesign/mockups/` 下全部 HTML。
  - 组件与 token 用法见 [设计系统说明](../../design/design-system.md)。
- **可用颜色类**
  - `bg-kb-surface`、`bg-kb-subtle`、`bg-kb-tint`、`text-kb-tint-fg`、`bg-kb-primary`、`text-kb-on-primary`
  - `text-kb-fg`、`text-kb-fg-muted`、`text-kb-fg-faint`、`border-kb-line`
  - `text-kb-danger`、`bg-kb-danger-tint`、`text-kb-warning`、`bg-kb-warning-tint`、`text-kb-success`、`bg-kb-success-tint`
  - 不存在、不要使用：`kb-accent`、`kb-surface-2`、`kb-fg-subtle`。
- **lucide 图标名**：按已安装版本写，例如 `TriangleExclamationPoint`、`OctagonExclamationPoint`、`MessageSquareExclamationPoint`。名字拿不准时，到 `node_modules/lucide-react` 的类型声明里查。
- **必须保留的行为**：保存与草稿、离开保护、输入法安全的 Enter/Escape、焦点返回、提案只在点击时确认、私有附件鉴权。这些测试只能迁移选择器，不能删除或放宽。
- **删除规则**：只删除断言旧类名或旧像素的测试。行为测试改用角色与名称选择器。
- **不得改动**：Java 后端、`packages/api-client` 生成文件、`packages/editor` 数据模型、`apps/blog`、`.env`。
- **凭据与数据**
  - 不改测试账号偏好；只清理自己创建的测试数据。
  - 测试密码只经环境变量 `DONTSKB_TEST_PASSWORD` 传入。
  - 本地 8080 正在运行，不要重启。

## 文件结构

| 任务 | 主要文件 |
| --- | --- |
| 1 剩余页面换肤 | `features/auth/login-page.tsx`、`.css`；`features/blog/publish-dialog.tsx`、`.css`、`publication-result.tsx`、`publication-summary.tsx`；`features/documents/backlinks-panel.tsx`、`references-panel.tsx`；`features/workspace/theme-toggle.tsx`；`features/auth/logout-button.tsx`；`ui/toast-notice.tsx`、`.css` |
| 2 旧组件与图标 | `apps/web/src/ui/*`、`packages/ui/src/*`（kit 以外）、`packages/ui/src/beui/**`、`apps/web/src/ui/beui/**`、`apps/browser-extension/src/**`、两个 `package.json` |
| 3 旧样式 | `styles/workspace.css`、`features/workspace/workspace-redesign.css`、`navigation-fidelity.css`、`mobile-workspace.css`、`features/editor/editor.css`、`blocks-fidelity.css`、`features/assets/image-controls.css`、`features/captures/capture-workbench.css`、`features/tool-plugin/tool-plugin.css` 等 |
| 4 遗留问题与偶发失败 | 见 Task 4 清单 |
| 5 文档、各客户端构建与全量回归 | `docs/**`、`apps/desktop`、`apps/mobile`、`apps/browser-extension` |

---

### Task 1：剩余页面换肤

**行为要求：**

1. **登录页**
   - 布局：外壳渐变底，居中放一张 360px 宽的白卡，卡内依次是品牌名、账号输入、密码输入、登录按钮和错误提示。
   - 改用 kit 的 Input、Button，删除 `login-page.css`。
   - 行为不变：错误提示、提交中禁用、回车提交、输入法组合期间不提交。
2. **发布对话框**
   - 改用 kit 的 Dialog、Input、Textarea、Switch、Button，删除 `publish-dialog.css`。
   - 行为不变：
     - 发布结果未知时恢复；
     - 撤回需要确认；
     - 预览 iframe（`preview-frame.tsx`）保持原样；
     - 未保存修改的保护。
   - 视觉参照 design-system.html 的对话框与表单部分。
3. **引用与反向链接面板**：在详情栏中，改用 kit 与 Tailwind，lucide 图标。
4. **主题切换、退出按钮、toast 提示**：改用 kit 与 lucide，删除 `toast-notice.css`。toast 改用 kit 已有的提示组件；没有的话用 Tailwind 重写，位置和自动消失的行为不变。
5. **截图**：`login-1280-light.png`、`login-375-light.png`、`publish-dialog-1280-light.png`、`publish-dialog-1280-dark.png`、`details-references-1280-light.png`。

**测试：** 迁移 `login-page`、`publish-dialog`、`references-panel`、`backlinks-panel`、`toast-notice` 相关单测；全量 E2E 中涉及这些页面的用例通过。

### Task 2：旧组件与图标库清理

**行为要求：**

1. **`apps/web/src/ui/` 下的旧组件**
   - 以下组件 kit 有对应物，逐个替换所有调用方后删除：`button`、`checkbox`、`combobox`、`context-menu`、`dialog`、`input`、`menu`、`popover`、`select`、`segmented-control`、`switch`、`tabs`、`textarea`、`toolbar-button`、`tooltip`。
   - 以下组件可以保留，但实现必须只用 kit 与 Tailwind，不再引用 beui 或 `@dontskb/ui` 的非 kit 入口：`confirm-action`、`empty-state`、`field`、`inline-notice`、`loading-placeholder`、`notifications`、`page-paths`、`page-picker`、`status`、`keyboard-shortcuts`。
   - `brand-select.css` 和 `loading-placeholder.css` 转为 Tailwind 后删除。
2. **`packages/ui`**
   - 删除 kit 以外的全部模块（`button`、`checkbox`、`combobox`、`context-menu`、`dialog`、`dialog.css`、`field`、`inline-notice`、`input`、`menu`、`page-paths`、`page-picker`、`popover`、`select`、`status`、`switch`、`tabs`、`textarea`、`toast-stack`、`toolbar-button`、`tooltip`），以及 `src/beui/**` 和 `apps/web/src/ui/beui/**`。
   - 有调用方仍需要的模块（例如 `page-picker`、`page-paths`），移进 kit，或移到 `apps/web/src/ui` 改写。
   - 同步 `package.json` 的 `exports`。
3. **浏览器扩展**（`apps/browser-extension`）
   - `popup` 改用 kit 组件与 Tailwind `kb-` token，删除 `popup.css` 中被取代的规则。
   - 视觉与 Web 保持一致：浅色、鼠尾草绿。
   - 行为不变。
   - 检查 `vite.config.ts` 中对 `@dontskb/ui` 的别名与 CSS 引入。
4. **图标**
   - 全仓库（`apps/web`、`packages/ui`、`apps/browser-extension`、`apps/desktop`、`apps/mobile`）把 `@phosphor-icons/react` 换成 `lucide-react`。
   - 从所有 `package.json` 删除 `@phosphor-icons/react`，并更新 lockfile（`corepack pnpm install`）。
5. **验证**
   - `grep -rn "@phosphor-icons\|beui\|from '@dontskb/ui/[a-z-]*'" apps packages --include=*.ts --include=*.tsx | grep -v "/kit"` 必须为空，`node_modules` 和生成文件除外。
   - 扩展执行 `corepack pnpm --filter <扩展包名> build` 通过。

**测试：** 迁移受影响单测；删除只测旧组件的单测；kit 组件已有的测试保持通过。

### Task 3：旧样式清理

**行为要求：**

1. **逐个检查以下样式文件**：`styles/workspace.css`（951 行）、`features/workspace/workspace-redesign.css`、`navigation-fidelity.css`、`mobile-workspace.css`、`features/editor/editor.css`、`blocks-fidelity.css`、`columns-node-view.css`、`page-preview.css`、`features/assets/image-controls.css`、`features/captures/capture-workbench.css`、`features/tool-plugin/tool-plugin.css`、`features/diagrams/diagram.css`、`styles/html.css`、`styles/desktop.css`、`features/media/image-viewer.css`。
   - 对每条规则，用 `grep` 查它的类名、id 和属性选择器在 `apps/web/src` 中是否还会被渲染。没人用的规则删除。
   - 还在用的规则：
     - 只属于一个组件的，改成该组件上的 Tailwind 类。
     - 正文排版和 ProseMirror 内容样式（标题、列表、表格、代码、选区、占位符、NodeView 内部结构），合并进一个文件 `features/editor/editor-content.css`。
     - 外壳的全局规则（滚动条、`::selection`、桌面窗口拖拽区）合并进 `styles/base.css`。
   - `-fidelity`、`-redesign` 这类过渡文件必须全部消失。
2. **样式的值**
   - 合并后的 CSS 只用 `--kb-*` 变量，不出现硬编码颜色。阴影、圆角、间距也用 token，或 Tailwind 主题里已有的值。
   - 暗色主题下逐页对比截图，确认没有颜色回退。
3. **交付报告要求**：列出每个原文件的处理方式（删除 / 合并到哪里 / 转 Tailwind），以及前后总行数。目标：`apps/web/src` 下 CSS 总行数降到 1500 行以下（现在约 4200 行）。达不到时说明原因。
4. **截图**：编辑页、收集箱、Agent、设置、首页，1280 浅色与暗色各一张，命名 `final-<page>-<theme>.png`。逐张和 Task 3 开始前的同名截图对比，前后差异写进回复。

**测试：** 删除只断言旧类名的测试；全量 fixture E2E 与 `tests/e2e/redesign/` 全部通过。

### Task 4：遗留问题与偶发失败

逐项修复，每项都要有测试或截图证据：

1. **手机正文缩进**：375px 下正文比标题多缩进约 36px，是给块控件留的位置。改为手机上块控件不占位，点按块时以浮层显示 `+` 与拖动柄；正文与标题左对齐。截图 `editor-mobile.png`。
2. **收集箱重复标题**：顶栏已显示整理状态名，列表上方的标题行改为只保留搜索框，与内联快速收集合并为一行或放进顶栏右侧（参照 inbox.html）。截图 `inbox-light.png`。
3. **Agent 面板提案按钮换行**：340px 面板中，文章修改卡片只保留“应用到页面”“查看全文对比”两个按钮，“调整要求”“拒绝”收进一个 `Ellipsis` 次要菜单。完整页宽度足够时四个按钮仍并排。服务操作卡片同理。截图 `agent-panel-proposal-1280-light.png`。
4. **Agent “执行详情”和“停止”**：两者并入执行步骤行的右侧，图标按钮带文字提示，不再是单独一行的 ghost 按钮。截图 `agent-messages-1280-light.png`、`agent-running-1280-light.png`。
5. **服务操作长参数**：展开三角与“展开长值”只保留一个，用 `<details>` 的 summary 文字“展开”或“收起”。
6. **偶发的 E2E 失败**：以下用例在机器负载高时偶发失败：`page-creation-layout:78`、`workspace-drawer-focus:127`、`workspace-mode-controls`（1440px 浅色）、`mobile-foldable:3`、`empty-editor-hint:54`。
   - 逐个查明等待条件，把固定延时和对瞬时状态的断言换成 `expect.poll`，或等待明确的就绪信号。
   - 修完后用 `--repeat-each=5 --workers=4` 运行这几个用例，全部通过。
   - 不允许用 `test.fixme`、`retries` 或放宽断言来掩盖失败。
7. **单测偶发失败**：`document-move-navigation.test.tsx` 首个用例在机器负载高时偶发失败，修正等待条件。

### Task 5：文档、各客户端构建与全量回归

1. **文档**
   - 更新：`docs/design/design-system.md`（以 kit 为唯一组件来源；删除旧组件、beui 与 phosphor 的说明）、`docs/user-guide.md`（全量核对新界面的操作说明）、`docs/development.md`（样式与组件约定、开发服务器与 `VITE_AGENT_PREVIEW`）、`docs/README.md`（导航）。
   - 过时文档：`docs/components.md`、`docs/ui-surfaces.md`、`docs/design/DESIGN.md`、`docs/design/stitch-redesign-plan.md`、`docs/design/ui-redesign-brief.md`、`docs/design/page-by-page-audit.md`、`docs/design/settings-redesign.md`、`docs/design/html-visual-audit.md`、`docs/ui-ux-review-2026-10-06.md`。
     - 内容已被新设计系统取代的：删除，并修正指向它们的链接。
     - 仍有历史价值的：在文首加一行“历史文档，已被[设计系统说明](../../design/design-system.md)取代”。
     - 每个文件的处理方式写进回复。
   - `docs/redesign/tasks/` 与 `docs/redesign/mockups/` 保留。
2. **各客户端构建**（按各包 `package.json` 实际脚本）
   - Web：`build:bundle`。
   - 浏览器扩展：`build`。
   - 桌面（`apps/desktop`）：`shell:check`、`shell:build`、`desktop:check`（cargo）。本机缺 Rust 工具链时，写明缺什么。
   - Android（`apps/mobile`）：`mobile:check`（cargo）。本机没有 Android SDK 时，跳过打包并写明原因。
   - 浏览器扩展：`test`、`check`、`build`。
3. **全量回归**（全部通过）
   ```bash
   corepack pnpm --filter @dontskb/web check
   corepack pnpm --filter @dontskb/web exec vitest run
   corepack pnpm --filter @dontskb/ui check
   E2E_BASE_URL=http://localhost:5174 E2E_LAYOUT_FIXTURE=true corepack pnpm --filter @dontskb/web exec playwright test
   corepack pnpm check:docs
   git diff --check
   ```
   - 全量 E2E 开发服务器以 `VITE_AGENT_PREVIEW=true` 启动，并设置 `DONTSKB_TEST_PASSWORD`，跑一次；之后在默认环境跑 `tests/e2e/redesign/`。
   - 另外运行仓库根目录的测试矩阵入口，以 `docs/testing-and-environments.md` 为准。只因环境缺失而无法运行的，写明缺什么。

## 不在本计划内（由 Claude 完成）

- 整体验收报告。
- 用真实模型对 Agent 做一次验证。需要用户提供模型配置，不进入 Codex 任务。
- 按用户授权，把前端 `redesign` 合入 DontsKb 的 main，后端 `redesign-agent-auto` 合入 DontsKb-server 的 main。推送和部署另行确认。
