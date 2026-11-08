# 重写子项目 6：设置与博客管理 验收报告

日期：2026-11-09 · 分支：`redesign-settings`（并行工作树，待合入 `redesign`）· 计划：[子项目 6 计划](../plans/2026-11-08-redesign-06-settings.md) · 结论：**通过**（合并后还有接线项，见文末）

## 交付内容

| 提交 | 内容 |
| --- | --- |
| `3f375968` | 设置改为 8 个分类：190px 分类导航（≤840px 为顶部下拉）、`SettingsGroup`/`SettingsRow`、通用分类。**不兼容变更**：分类 slug 调整，旧链接自动映射 |
| `9996c94f` | Agent 分类只保留长期记忆；服务连接与收集授权移入“连接与授权”；设备列表移入“设备与会话” |
| `7f96ef6f` | 数据管理分类；回收站与快捷键成为设置分类（抽出 `TrashBrowser`、导出 `shortcutGroups`）；`WorkspaceAppFrame` 中的回收站、快捷键入口改为跳转设置分类 |
| `71acfbe1` | 博客管理（站点资料、文章管理、标签管理）换肤；删除 `settings-page.css`、`blog-management.css`；设置 E2E |

实现由 Codex CLI（`gpt-6.1-sol`，reasoning high）在并行工作树中完成，我做最终验收。

## 验收检查（本人重跑）

| 检查 | 结果 |
| --- | --- |
| 改动范围：`git diff --name-only cb409dc3..redesign-settings` | 全部在并行边界内；未改 `workspace-shell.tsx`、`features/shell/**`、`export-dialog.tsx`、`publish-dialog.tsx`；改过的源文件中无 `@phosphor-icons/react` |
| `@dontskb/web check` | 通过 |
| `@dontskb/web test` | 171 个文件、1152 个用例通过，0 失败 |
| `settings.spec.ts` + `shell.spec.ts`（登录真实后端，5176，`VITE_AGENT_PREVIEW=true`） | 15 通过 |
| `settings.spec.ts`（Agent 关闭的默认环境） | 3 通过、1 跳过（Agent 分类用例） |
| `git diff --check` | 通过 |
| 凭据与测试数据 | 密码只经环境变量传入；E2E 拦截所有写请求，未保存或发布博客资料，未改账号偏好，未撤销设备 |

验收中我修了一处测试缺陷：Agent 分类的 E2E 用例默认假设 Agent 已启用，在默认环境下会失败。现在 Agent 不可用时会跳过并说明原因。

## 视觉对比

与 [agent-settings.html](../../redesign/mockups/agent-settings.html) 的设置部分对比，以下几项与视觉稿一致：

- 顶栏“设置 ✕ 返回”
- 190px 分类导航，当前项用浅色底
- 内容区最大 640px，分类标题下有一句说明
- 分组卡片，每行左侧标题与说明、右侧控件，主题、字体、宽度用分段控件
- 暗色下层次清楚

375px 下分类改为顶部下拉。

截图：[通用](redesign-06-settings-evidence/settings-general.png) · [通用暗色](redesign-06-settings-evidence/settings-general-dark.png) · [博客](redesign-06-settings-evidence/settings-blog.png) · [数据管理](redesign-06-settings-evidence/settings-data-1280-light.png) · [设备与会话](redesign-06-settings-evidence/settings-devices.png) · [回收站](redesign-06-settings-evidence/settings-trash.png) · [快捷键](redesign-06-settings-evidence/settings-shortcuts.png) · [手机](redesign-06-settings-evidence/settings-mobile.png)

暗色截图只临时修改了根元素的 `data-theme`，没有写入账号偏好，所以截图里的主题控件仍选中“浅色”。

## 与计划的差异（均已认可）

- kit `Segmented` 只支持文字选项、没有禁用状态，所以主题图标放在分段控件左侧，禁用状态由外层 `fieldset` 提供。
- 设备接口只有名称、创建时间和到期时间，没有设备类型和最近使用时间。因此统一用 `Monitor` 图标，只显示授权和到期时间，不根据设备名去猜类型。
- 视觉稿里的“窄”宽度、“打开应用时回到上次的页面”、AI 模型配置都没有后端支持，按规格不实现。
- 计划外改了 `tests/e2e/redesign/shell.spec.ts`：旧的“原页面”标题选择器改为“页面标题”输入框，种子标题加上前缀。

## 已知问题（不属于本子项目）

- 默认环境下全量 fixture E2E 有 8 项失败，分别是块操作菜单越界 3 项、大纲当前位置 1 项、页面创建的旧标题断言 4 项。它们来自子项目 3 的 03-01（打开即编辑），已写进主线 03-06 的任务要求修复。
- `document-move-navigation.test.tsx` 在机器负载很高时首个用例偶发失败，单独重跑 10/10 通过，本次验收全量重跑也通过了。

## 合并后的接线项（由 Claude 在 `redesign` 上完成）

1. 文档页外壳（`workspace-shell.tsx`）的“回收站”“键盘快捷键”与 ⌘/ 改为跳转设置分类，然后删除 `TrashDialog` 和 `KeyboardShortcutsDialog`。
2. 导出对话框换肤（子项目 3 在改同一文件）。
3. 手机上外壳顶栏和设置页顶栏都显示“设置”，去掉重复的那个。
4. 设置 notes 草稿已在 03-07 归入[设计系统](../../design/design-system.md#设置与博客管理)和[使用指南](../../user-guide.md#设置)，原草稿文件已删除。

## 限制

- 只在 Chromium 自动化中验证；未做 WebKit、物理中文输入法、屏幕阅读器、Android 真机验收。
- 服务连接的新建与撤销、设备撤销、博客保存与发布只由单测覆盖，避免改动共享测试账号的数据。
