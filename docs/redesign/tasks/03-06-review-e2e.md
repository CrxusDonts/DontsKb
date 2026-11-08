# 03-06 历史与冲突审阅、编辑页 E2E 与文档

执行 [子项目 3 计划](../../superpowers/plans/2026-11-08-redesign-03-editor.md) 的 **Task 6**。先通读计划的 Global Constraints、范围边界与文件结构。

- 视觉稿：`docs/redesign/mockups/shell-editor.html`（`.prop .del` / `.add` 的差异配色）。
- `editor.spec.ts` 需要登录：密码只从 `DONTSKB_TEST_PASSWORD` 读取，开发服务器用 5174。

## 已知的全量 E2E 失败（必须在本任务修复）

子项目 6 验收时在含 03-01 的代码上发现以下 fixture E2E 失败，均与“打开即编辑”及编辑器改动有关，属于子项目 3 的范围：

- `tests/e2e/editor-controls-layout.spec.ts:108`（833 / 375 / 667 三个视口）：块操作菜单横向越界。
- `tests/e2e/navigation-fidelity.spec.ts:45`：大纲章节未获得预期的 `aria-current`。
- `tests/e2e/page-creation-layout.spec.ts:8`（两个视口）、`:65`、`:78`：仍查询旧的“原页面” heading（浏览模式已删除，改为“页面标题”textbox）。

先在主线重跑确认，再修实现或把只依赖旧浏览模式的选择器迁移到新结构；行为断言不能删除或放宽。最终回复里逐项写明原因与修法。
