# Blog Publishing Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking. 当前用户已授权设计与实现，不等待额外设计审批；提交与生产变更按当前授权另行执行。

**Goal:** 根据 Stitch 导出完整改版文章发布流程，修复大弹窗、左偏完成态和不清晰的范围检查。

**Architecture:** 保留 PublishAction / PublishFlow 的保存、预览与幂等确认边界。提取只负责展示的卡片与回执组件，发布专用 CSS 管理分阶段布局，复用共享控件与真实 iframe。

**Tech Stack:** React、严格 TypeScript、现有工作区 UI 包、Stitch、Vitest、Playwright。

**Spec:** [博客文章发布流程改版](../../design/blog-publishing-redesign.md)

## Global Constraints

- 不增加依赖或修改 HTTP 契约。
- 步骤切换不写入；预览渲染确认后才允许公开；未知结果重试原 operationId。
- 桌面表单 940px、预览 1080px、终态 520px；手机触控区至少 44px。
- 只使用内存 API / 隔离浏览器夹具，不操作真实文章、日常数据库或生产。

## Review Focus

- 长 URL 与标题不能挤破窄屏卡片；浏览器断言横向溢出及完整 URL 可复制。
- 320px 与 560px 短屏须保留可见关闭/行动；独立滚动断言。
- 复制权限失败只能影响复制反馈；单元测试保留成功回执与完成按钮。
- 发布响应丢失及刷新恢复仍使用原操作；既有真实浏览器用例。
- AI、封面失败和更新网址固定须保留；既有测试和更新态浏览器检查。

### Task 1: 设计导出与表单/范围呈现

**Files:** `.stitch/designs/publishing/`、`.stitch/publishing-metadata.json`、`apps/web/src/features/blog/publication-summary.tsx`、`publish-dialog.tsx`、`publish-dialog.css`。

**Interfaces:** `PublicationSummary({metadata: BlogMetadata, origin: string | null, attachments: number, confirmation?: boolean})` 只展示当前输入，不发请求。

- [x] 导出并检查 B02–B05 HTML 与截图，记录设计及取舍。
- [x] 实现紧凑标题、步骤条、实时文章卡片、封面、附件权限与更多选项布局。
- [x] 保留表单、AI 手动输入保护、保存与旧预览失效机制。
- [x] 运行发布单元测试与 Web 类型检查。

### Task 2: 真实预览与终态

**Files:** `publish-dialog.tsx`、`publication-result.tsx`、`publish-dialog.css`、`apps/web/tests/unit/features/blog/publish-dialog.test.tsx`。

**Interfaces:** `PublicationResult({url: string, isUpdate: boolean})` 展示权威回执并复制 URL；不发布或查询来源。

- [x] 补充复制成功与权限失败用例，确认发布成功不受复制影响。
- [x] 实现宽预览、就绪反馈与许可核对，保持 PreviewFrame 协议。
- [x] 实现紧凑成功、正在确认及待确认面板，保留离开保护和原请求重试。
- [x] 运行发布控制器、表单和相关博客设置单元测试。

### Task 3: 浏览器对标与文档

**Files:** `apps/blog/tests/publishing.acceptance.mjs`、`publishing-wizard.acceptance.mjs`、`.stitch/publishing-comparison.html`、`docs/testing-and-environments.md`、`docs/design/stitch-redesign-acceptance.md`。

**Interfaces:** 复用 `publishingWizardAcceptance(page, webBase, origin, output)`，独立启动只属于本次测试的 SSR 与浏览器。

- [x] 增加聚焦发布验收入口，复用现有内存夹具和实际 iframe。
- [x] Chromium / WebKit 验证窄屏、短屏、深色、实时卡片、完整回执、未知恢复与更新。
- [x] 保存设计/实现对照页面，检查实际浏览器截图，修正偏差。
- [x] 同步说明，运行受影响检查和 `git diff --check`，按 review 技能请独立 reviewer 检查最终差异。
