# 重写子项目 3：编辑页 验收报告

- 日期：2026-11-09
- 分支：`redesign`
- 计划：[子项目 3 计划](../plans/2026-11-08-redesign-03-editor.md)
- 结论：**通过**（遗留项见文末）

## 交付内容

| 提交 | 内容 |
| --- | --- |
| `8a5ee3de` | 文章页打开即编辑，去掉阅读/编辑切换。**不兼容变更** |
| `2a0ea957` | 选区工具条（正文/标题切换、粗体、斜体、链接、引用、更多格式）取代常驻格式工具栏。**不兼容变更** |
| `2a1674ff` | 文章“更多”菜单：发布、历史版本、导出此页、移动到、复制链接、查找与替换、快捷键、移入回收站。详情栏重绘 |
| `cfd3f02a` | 媒体与嵌入块重绘：图片、Draw.io、Mermaid、HTML、附件、代码。在并行工作树完成后合入 |
| `a6c5ea07` | 块控件（`+` 与拖动柄）和文本类块重绘：标题、列表、待办、引用、提示块、分隔线、行内样式 |
| `dbd44144` | 历史与冲突审阅换肤，恢复版本保留二次确认；补齐编辑页 E2E，修复 23 项全量 E2E 失败 |
| `f6c511f3` | 合并后接线：回收站与快捷键改为跳转设置分类，删除两个旧对话框；导出对话框清理；旧媒体样式清理 |
| `07d8076f` | 验收时修复：导出列表把无标题页面显示为“未命名页面”，不再留空行 |

实现由 Codex CLI 完成（`gpt-6.1-sol`，reasoning high），最终验收由我负责。

## 验收检查（本人重跑，基于 `07d8076f`）

| 检查 | 结果 |
| --- | --- |
| `@dontskb/web check` | 通过 |
| `@dontskb/web exec vitest run` | 183 个文件、1272 个用例通过 |
| 全量 fixture E2E（5174） | 242 通过、1 失败、27 跳过。失败项 `workspace-mode-controls` 1440px 浅色单独重跑 3/3 通过，属偶发 |
| `tests/e2e/redesign/`（真实后端，默认环境） | 32 通过、4 跳过（Agent 用例，需要开启 Agent 预览） |
| 导出对话框单测 | 11 通过，含新增的无标题页面用例 |
| 测试数据 | 验收时把残留的种子页“外壳验证”“选区工具条验收”移入回收站。另有一个 2026-11-08 创建的无标题页面来源不明，未动 |

全量 fixture E2E 跳过 27 项，是因为我跑全量时没有提供测试账号密码，需要登录的用例都跳过了。登录后的 redesign 套件另外单独跑过，就是上表中的 32 项。

## 视觉对比

对照 [shell-editor.html](../../redesign/mockups/shell-editor.html)，以下几点与视觉稿一致：

- 顶栏只有标题、保存状态、收藏、详情、更多，没有常驻工具栏。
- 选中文字后出现浮动工具条。
- 更多菜单的分组和危险项（移入回收站）的颜色。
- 提示块使用浅色底。
- 三种媒体块的头部标题与块左边缘对齐，之前约 76px 的空白已修复。

截图：

- 编辑页：[浅色](redesign-03-editor-evidence/editor-light.png) · [暗色](redesign-03-editor-evidence/editor-dark.png) · [手机](redesign-03-editor-evidence/editor-mobile.png)
- 菜单：[更多菜单](redesign-03-editor-evidence/editor-more-menu.png) · [`/` 菜单](redesign-03-editor-evidence/editor-slash-menu.png)
- 块：[文本类块](redesign-03-editor-evidence/text-blocks-1280-light.png) · [媒体块头部](redesign-03-editor-evidence/media-headers.png)
- 审阅与导出：[历史审阅](redesign-03-editor-evidence/editor-history-review.png) · [导出](redesign-03-editor-evidence/export-dialog.png)

## 与计划的差异（均已认可）

- 差异底色用计划中的 `kb-tint`（`#edf3ef`），视觉稿是 `#e6f4ec`，差别很小。
- 计划提到 `structure-fidelity.css`，但仓库里没有这个文件，旧规则实际在 `blocks-fidelity.css` 中，已清理。
- kit 的 Segmented 和 Select 实际渲染为 radio 和按钮式 combobox，相关测试断言已迁移，行为断言没有放宽。

## 遗留项（交给子项目 7）

1. **手机正文缩进**：375px 下正文比标题多缩进约 36px，这块空间是给块控件留的，看上去像没对齐。应改为手机上块控件不占位，例如点按块时以浮层显示。
2. **偶发 E2E 失败**：`page-creation-layout:78`、`workspace-drawer-focus:127`、`workspace-mode-controls` 在机器负载高时偶发失败，单独重跑都通过。这几项需要排查等待条件。

## 限制

- 只在 Chromium 自动化中验证，没做 WebKit 和物理中文输入法验收。
- 输入法相关行为只有合成组合事件的证据。
