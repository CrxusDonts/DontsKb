# 重写子项目 2：外壳与导航 验收报告

日期：2026-11-08 · 分支：`redesign` · 计划：[子项目 2 计划](../plans/2026-11-08-redesign-02-shell.md) · 结论：**通过**

## 交付内容

| 提交 | 内容 |
| --- | --- |
| `946690f7`、`d152bb44` | 子项目计划；详情面板快捷键由 ⌘I 改为 ⌘⇧I（⌘I 留给编辑器斜体），同步规格、视觉稿与画廊 |
| `2613dcd2` | `AppShell` 布局（≥1180px 右栏并排、768–1179px 模态 Sheet、<768px 手机布局）、`useShellLayout`、全局快捷键（输入法组合时不触发） |
| `aafca19a` | 纵向业务入口侧栏 `Sidebar`/`AreaNav`、`AccountMenu`、收集箱未整理计数 |
| `8f47ca40` | 工作区页面接入新外壳；`WorkspaceAppFrame` 改为薄包装。**不兼容变更**：布局偏好改用新存储键，旧键不迁移 |
| `910853da` | ⌘K 命令面板（页面、卡片、创建与跳转命令）、手机底部导航与左侧抽屉 |
| `9cffd874` | 新首页（问候、新建/导入、继续写），外壳 E2E 与截图 |
| `0592da00`、`8b4d9e3f` | 验收缺陷修复，见下文 |

实现由 Codex CLI（`gpt-6.1-sol`，reasoning high）按任务文件完成，我做最终验收。

## 验收中发现并已修复的缺陷

| 缺陷 | 修复 | 证据 |
| --- | --- | --- |
| 文章顶栏有两个“更多”按钮 | 只保留“更多页面操作”；发布、移入回收站等页面操作通过 `PageActionTrigger` 渲染进该菜单，操作控制器保持常驻，确认框与发布恢复不受影响 | 实测文档页 `/更多/` 按钮 1 个；[菜单截图](redesign-02-shell-evidence/fix-more-menu.png) |
| 侧栏底部有“打开 HTML” | 移出侧栏，改为命令面板“创建”组的“打开 HTML 文件” | 侧栏中“打开 HTML”0 处；[命令面板截图](redesign-02-shell-evidence/fix-palette-html.png) |
| 账户行写死“我的账户” | `useAccountProfile` 读取 `/api/v1/auth/me`（key `['auth','me']`，`staleTime: Infinity`），失败或加载中回退“我的账户”；头像为首字母大写 | 截图中显示 `owner` 与头像 `O` |
| 无上下文时侧栏仍画分隔线 | `context` 为空时不渲染分隔线和滚动区 | 收集箱页 `role=separator` 0 个；[收集箱截图](redesign-02-shell-evidence/fix-inbox.png) |

## 验收检查（本人重跑）

| 检查 | 结果 |
| --- | --- |
| 改动范围：`git diff --name-only main..redesign` | 未触及 `packages/editor`、`packages/api-client`、`apps/blog`、`.env`；新外壳代码不引入 phosphor 图标 |
| `@dontskb/web check` | 通过 |
| `@dontskb/web test` | 165 个文件、1102 个用例通过，0 失败 |
| `tests/e2e/redesign/shell.spec.ts`（登录真实 Java 后端，5174） | 11 个用例通过 |
| E2E fixture 全量（修复前一轮，`E2E_LAYOUT_FIXTURE=true`） | 227 通过、2 flaky、8 跳过（其中 7 个是需要密码的外壳用例，已单独登录运行） |
| `git diff --check main..redesign` | 通过 |
| 凭据 | 测试密码只经环境变量传入；提交与差异中未出现。Codex 曾在一次调试日志中打印密码，该本地日志已脱敏，未进入仓库或测试产物 |

## 视觉对比

与 [shell-layout.html](../../redesign/mockups/shell-layout.html)、[shell-editor.html](../../redesign/mockups/shell-editor.html) 对比：232px 侧栏、业务入口与页面树、账户行、内容卡片圆角与阴影、⌘K 面板、手机抽屉与底部导航一致。

截图：[首页浅色](redesign-02-shell-evidence/shell-home-light.png) · [首页暗色](redesign-02-shell-evidence/shell-home-dark.png) · [文章与详情](redesign-02-shell-evidence/shell-document-details.png) · [命令面板](redesign-02-shell-evidence/shell-command.png) · [手机首页](redesign-02-shell-evidence/shell-mobile-home.png) · [手机抽屉](redesign-02-shell-evidence/shell-mobile-drawer.png)

预期差异（留给后续子项目）：

- 浏览/编辑切换与旧详情面板内容保留，子项目 3（编辑器页）替换。
- “更多”菜单里的“发布”沿用旧按钮样式（带边框、居中），与其他菜单项不一致，子项目 3 重做页面操作时统一。
- 收集箱页面主体仍是旧布局，子项目 4 替换。
- Agent 入口受 `personalAgentEnabled()` 控制，本地关闭，因此截图中不出现。

## 已知问题（非本子项目引入）

- `page-creation-layout.spec.ts:78`（标题回车后焦点进入正文）在 `main` 与 `redesign` 上都会偶发失败（8 次中 2 次），属于既有 flaky。
- `empty-editor-hint-layout.spec.ts:54` 只在全量运行时偶发失败，单独运行通过。

## 限制

- 只在 Chromium 自动化中验证；未做 WebKit、物理中文输入法、屏幕阅读器验收。快捷键的输入法组合保护只由单测覆盖。
- 旧组件与旧样式仍在，按规格在子项目 7 删除。
