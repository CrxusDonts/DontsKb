# 02-03 把 WorkspaceShell 与 WorkspaceAppFrame 接入新外壳

执行 [子项目 2 计划](../../superpowers/plans/2026-11-08-redesign-02-shell.md) 的 **Task 3**。前置：02-02 已提交。

- 这是本子项目风险最高的任务：`workspace-shell.tsx` 中的保存状态、离开保护、详情栏受控标签、回收站/撤销/快捷键对话框都要保留。动手前先读完整个文件，列出它当前承担的职责，逐项确认去向。
- Step 4 需要登录截图（首页、文章含详情、收集箱、设置；1280 浅色与暗色）。
- 删除旧 CSS 前，用 `grep` 确认类名在 TSX 与测试中已无引用。
