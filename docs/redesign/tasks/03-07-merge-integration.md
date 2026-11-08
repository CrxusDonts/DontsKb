# 03-07 合并后接线与清理

**工作树**：`/Users/donts/Desktop/DontsKb-redesign`，分支 `redesign`，开发服务器端口 5174。

子项目 4（收集箱）、子项目 6（设置与博客管理）和 03-05（媒体块）已合入主线：

- 合并提交：`e78fb00e`、`cf730951`。
- 媒体块的合并提交在两者之间，用 `git log --merges -3` 查看。

各线的并行边界禁止它们改共享文件，留下以下接线项，本任务逐项完成。先读：

- [子项目 3 计划](../../superpowers/plans/2026-11-08-redesign-03-editor.md)、[子项目 4 计划](../../superpowers/plans/2026-11-08-redesign-04-inbox.md) 与 [子项目 6 计划](../../superpowers/plans/2026-11-08-redesign-06-settings.md) 的 Global Constraints；
- [子项目 6 验收报告](../../superpowers/reports/2026-11-08-redesign-06-settings.md) 末尾的“合并后的接线项”；
- 合并后的说明：[设计系统](../../design/design-system.md)与[用户指南](../../user-guide.md)（原三份 notes 已归入对应章节）。

## 要做的事

1. **回收站与快捷键改为设置分类**：
   - `features/workspace/workspace-shell.tsx` 中，账户菜单的“回收站”“键盘快捷键”、更多菜单的“键盘快捷键”和 ⌘/，都改为导航到 `/settings?section=trash` 与 `/settings?section=shortcuts`，`returnTo` 为当前页面。
   - 用法参考 `features/workspace/workspace-app-frame.tsx` 中已有的跳转。
   - 然后删除 `TrashDialog`（`features/trash/trash-dialog.tsx`、`trash-dialog.css`）和 `ui/keyboard-shortcuts.tsx` 中的 `KeyboardShortcutsDialog`，以及它们在外壳中的挂载与状态。
   - 删除前用 `grep` 确认没有其他引用。
   - 迁移受影响的单测。`document-page-more-menu.test.tsx` 中“关闭快捷键帮助”用例目前失败，改为断言导航到快捷键设置分类。
2. **导出对话框换肤**：
   - 范围：`features/exports/export-dialog.tsx` 与对应 CSS。
   - 改用 `@dontskb/ui/kit/*` 的 Dialog、Checkbox、Input、Button，用 Tailwind `kb-` 名称。
   - `@phosphor-icons/react` 换成 `lucide-react`。
   - 行为不变：仅当前页预选、搜索框聚焦、树形勾选、导出进度与失败重试。
   - 删除被取代的 CSS。
3. **手机上重复的“设置”标题**：
   - 现象：375px 下外壳顶栏和设置页顶栏都显示“设置”。
   - 修复：设置页的顶栏在手机上保留（它含“返回”），外壳顶栏在设置路由不再重复显示标题。
   - 在 `settings.spec.ts` 加断言：375px 下可见的“设置”标题只有一个。
4. **收集箱顶栏标题**：
   - 背景：`inbox-notes.md` 的“待主线处理”。
   - 修复：给 `WorkspaceShell` 的 collection 布局提供顶栏标题接口，收集箱顶栏显示当前状态名（例如“待整理”“已归档”），浏览器标题仍为“收集箱”。
   - 补单测。
5. **旧媒体块样式清理**：
   - 按 `editor-media-notes.md` 的“合并后移除或拆分的旧选择器”删除或拆分 `editor.css`、`blocks-fidelity.css`、`structure-fidelity.css` 中的旧规则。
   - 修复 Draw.io、Mermaid、HTML 块头部标题左侧约 76px 的空白：验收时观察到，很可能来自旧规则。
   - 用截图确认标题与块左边缘对齐。
6. **合并文档**：
   - 把三份 notes 中“待并入 design-system.md / user-guide.md 的文字”与组件约定，并入 `docs/design/design-system.md` 与 `docs/user-guide.md` 的对应位置，不要整段堆在文末。
   - 交付记录与验证日志不并入。
   - 然后删除三份 notes，并修正指向它们的链接。
7. **全量回归**（全部通过；flaky 用例单独重跑 3 次并在回复中列出）：
   ```bash
   corepack pnpm --filter @dontskb/web check
   corepack pnpm --filter @dontskb/web exec vitest run
   corepack pnpm --filter @dontskb/web build:bundle
   E2E_BASE_URL=http://localhost:5174 E2E_LAYOUT_FIXTURE=true corepack pnpm --filter @dontskb/web exec playwright test
   corepack pnpm check:docs
   git diff --check
   ```
   - 另外用真实后端跑 `tests/e2e/redesign/` 下全部用例：开发服务器以 `VITE_AGENT_PREVIEW=true` 启动一次，默认环境再跑一次。
   - 截图：
     - 设置手机：`settings-mobile.png`；
     - 收集箱顶栏：`inbox-light.png`；
     - 导出对话框：`export-dialog.png`；
     - 三种媒体块头部：`media-headers.png`。
     - 全部输出到 `apps/web/test-results/redesign/`。

## 禁止

- 不改 Java 后端与 `packages/api-client`，不改 `features/personal-agent/**`（子项目 5 即将重写）。
- 不改测试账号偏好；只清理自己创建的测试数据。
- 测试密码只经环境变量传入。

按 README 的最终回复格式汇报，按要做的事逐项写明改了什么。
