# 03-01 打开即编辑与正文版式

执行 [子项目 3 计划](../../superpowers/plans/2026-11-08-redesign-03-editor.md) 的 **Task 1**。先通读计划的 Global Constraints、范围边界与文件结构。

- 视觉稿：`docs/redesign/mockups/shell-editor.html`（正文区 `.paper`、`.meta`）。
- 先用 `grep -rn viewMode apps/web/src` 列出所有调用处，全部清理后再提交；E2E 辅助 `edit-mode.ts` 有 8 个使用者，逐个检查。
