# 02-06 子项目 2 验收缺陷修复

前置：02-05 已提交。规则与 [子项目 2 计划](../../superpowers/plans/2026-11-08-redesign-02-shell.md) 的 Global Constraints 相同。逐条修复，每条都要有对应的单测或 E2E 断言；全部修完后一次提交 `fix(web): 修复外壳验收缺陷`。

## 缺陷

1. **文章顶栏出现两个“更多”按钮。**
   - 位置：`apps/web/src/features/workspace/workspace-shell.tsx` 约 717–730 行，`WorkspacePageAction`（含“发布”及其自身的“…”）与“更多页面操作” Popover 并排。
   - 期望：顶栏右侧只有：浏览/编辑切换（子项目 3 再移除）、收藏、Agent（启用时）、详情、**一个**“更多”。“发布”及 `WorkspacePageAction` 提供的全部操作放进这个“更多”里（规格第 5 节：发布、导出、历史、移动、复制链接、移到回收站都在“更多”中）。手机端同样只有一个“更多”。
   - 断言：文档页 `getAllByRole('button', { name: /更多/ })` 恰好 1 个；打开后能找到“发布”。

2. **侧栏底部有“打开 HTML”入口。**
   - 位置：`apps/web/src/features/shell/knowledge-sidebar.tsx:46`。
   - 期望：从侧栏移除。改为命令面板“创建”组中的“打开 HTML 文件”命令，行为与原入口相同（含 `setHtmlOpenError` 的错误提示）。
   - 断言：侧栏中不存在“打开 HTML”；命令面板输入“HTML”能找到并执行该命令。

3. **账户行显示“我的账户”。**
   - 位置：`workspace-shell.tsx:517` 写死了 `displayName="我的账户"`；`WorkspaceAppFrame` 同理。
   - 期望：显示 `/api/v1/auth/me` 返回的 `username`。复用 `apps/web/src/features/auth/draft-account.ts` 已有的读取逻辑（如果它适合），用 TanStack Query，key `['auth', 'me']`，`staleTime: Infinity`；加载中或失败时显示“我的账户”。头像取用户名首字母大写。
   - 断言：模拟接口返回 `owner` 时账户行显示 `owner`、头像为 `O`；接口失败时显示“我的账户”。

4. **侧栏在没有上下文内容时仍画分隔线。**
   - 位置：`apps/web/src/features/shell/sidebar.tsx`。
   - 期望：`context` 为 `null`/`undefined` 时不渲染分隔线和空的滚动区（收集箱、Agent、设置页）。
   - 断言：`context={null}` 时侧栏内没有 `role="separator"` 或分隔线元素。

## 验证

- `corepack pnpm --filter @dontskb/web check`、`corepack pnpm --filter @dontskb/web test` 全部通过。
- `tests/e2e/redesign/shell.spec.ts`（登录）通过，并更新 `shell-document-details.png`、`shell-home-light.png` 两张截图。
- 最终回复按 README 格式，列出每条缺陷的修改位置和对应测试名。
