# 03-05 媒体与嵌入块换肤

> 合并后说明：媒体块 notes 已在 03-07 归入[设计系统](../../design/design-system.md#媒体与嵌入块)，原草稿文件已删除。下文保留历史执行边界。

**工作树**：`/Users/donts/Desktop/DontsKb-redesign-editor-media`，分支 `redesign-editor-media`，开发服务器端口 5177（见 README“并行工作树”）。

执行 [子项目 3 计划](../../superpowers/plans/2026-11-08-redesign-03-editor.md) 的 **Task 5**。先通读计划的 Global Constraints、范围边界与文件结构。

- 视觉稿：`docs/redesign/mockups/shell-editor.html`；配色与圆角以 `docs/redesign/mockups/design-system.html` 为准。
- `html-runtime.ts` 与隔离预览的安全逻辑不动。

## 并行边界

本任务与主线的 03-04（文本类块）同时进行。

- 只改计划 Task 5 **Files** 列出的文件，以及对应的单测和 E2E fixture（diagrams、html、html-runtime、图片相关）。
- **不得**改 `apps/web/src/features/editor/` 下除 `mermaid-preview.tsx` 以外的任何文件，尤其是 `editor.css`、`blocks-fidelity.css`、`structure-fidelity.css`、`block-controls.tsx`、`table-toolbar.tsx`；也不改 `features/workspace/**`、`features/documents/**`、`docs/design/design-system.md`、`docs/user-guide.md`。
- 如果媒体块的旧样式写在上述禁止文件里：新样式写在组件内（Tailwind `kb-` 类）或本任务允许的 CSS 文件中，用足够的优先级覆盖旧规则；**不要删除禁止文件中的旧规则**，在最终回复里逐条列出它们的文件与选择器，合并时由 Claude 删除。
- 需要写进设计系统文档的内容写到 `docs/redesign/editor-media-notes.md`。
