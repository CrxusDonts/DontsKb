# 重写子项目 4：收集箱 验收报告

- 日期：2026-11-09
- 分支：在并行工作树 `redesign-inbox` 完成，已合入 `redesign`（`cf730951`）
- 计划：[子项目 4 计划](../plans/2026-11-08-redesign-04-inbox.md)
- 结论：**通过**（遗留项见文末）

## 交付内容

| 提交 | 内容 |
| --- | --- |
| `be5aeb84` | 侧栏上下文改为整理状态（未整理、已整理、已归档，带计数）、种类与来源筛选、收集回收站入口。`WorkspaceShell` 增加 `sidebarContext` |
| `545993e4` | 收集卡片列表重做，列表顶部新增内联快速收集（文字、链接、附件） |
| `15db6331` | 选中卡片后出现底部批量条（全选已加载、合并成新文章、追加到文章、关联页面、归档）；新增整理对话框，先预览再确认写入 |
| `c6da247f` | 收集详情改为右侧面板，通过 `CollectionPanelPortal` 插槽挂载；窄屏改为整页显示；回收站恢复；收集箱 E2E |
| `f6c511f3`（合并后接线） | 收集箱顶栏显示当前整理状态名，浏览器标题仍为“收集箱” |

实现由 Codex CLI 完成（`gpt-6.1-sol`，reasoning high），最终验收由我负责。

## 验收检查（本人重跑，基于合并后的 `redesign`，`07d8076f`）

| 检查 | 结果 |
| --- | --- |
| `@dontskb/web check` | 通过 |
| `@dontskb/web exec vitest run` | 1272 通过（含收集箱、详情面板插槽、跨断点保留草稿的用例） |
| 全量 fixture E2E | 收集箱相关全部通过。整体结果见 [子项目 3 报告](2026-11-08-redesign-03-editor.md) |
| `tests/e2e/redesign/`（真实后端） | 32 通过、4 跳过（Agent 用例），含 `inbox.spec.ts` |

合并前，收集箱分支自报 11 项全量 E2E 失败，都在编辑页和外壳的用例里。主线的 03-06 已经修过，合并后复跑不再出现。

## 视觉对比

对照 [inbox.html](../../redesign/mockups/inbox.html)，以下几点与视觉稿一致：

- 三栏布局：侧栏状态与筛选、卡片列表、右侧详情。
- 选中的卡片用强调色描边。
- 底部批量条为深色胶囊。
- 详情面板依次是原始内容、备注、关联页面和操作按钮。
- 整理对话框先预览，再确认生成页面。

截图：

- 列表：[浅色](redesign-04-inbox-evidence/inbox-light.png) · [暗色](redesign-04-inbox-evidence/inbox-dark.png) · [批量条](redesign-04-inbox-evidence/inbox-batch-light-1280.png)
- 整理与手机：[整理对话框](redesign-04-inbox-evidence/inbox-merge-dialog.png) · [手机](redesign-04-inbox-evidence/inbox-mobile.png) · [手机详情](redesign-04-inbox-evidence/inbox-mobile-detail.png)

## 与计划的差异（均已认可）

- 创建收集的 API 不接受 `kind`，种类由后端识别。
- 滚动位置恢复改为读取实际滚动容器 `main` 的 `scrollTop`。
- 回收站恢复调用 `restore` 接口。

## 遗留项（交给子项目 7）

1. **“未整理”重复**：顶栏和列表标题都显示“未整理”。顶栏有了状态名之后，列表标题行应去掉标题，只保留搜索框。
2. **列表上方的独立搜索行**：视觉稿里没有这一行，可以和第 1 条一起调整。

## 限制

- 只在 Chromium 自动化中验证，没做物理中文输入法和真机验收。
- 合并、追加这类写入只在 E2E 里用测试种子数据跑过，种子带前缀，测试结束后会清理。
