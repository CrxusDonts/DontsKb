# 块级尺寸实现计划

**Goal:** 用户能够拖动整个特殊块的外框，保存宽高并获得真实正文重排。
**Architecture:** 复用排版容器与现有 NodeView，尺寸状态只有预览和已提交两层；持久化共享布局属性由版本化 editor 契约统一验证。
**Tech Stack:** React、Tiptap、Floating UI、TypeScript、Vitest、Playwright、Stitch。
**Spec:** `docs/superpowers/specs/2026-10-11-block-frame-resize.md`
**Global Constraints:** 保留资源安全与输入焦点；不改历史正文或环境凭据；只更改本次相关路径；提交、推送与部署按当前用户授权执行。
**Review Focus:** 整个外框是否改变占位、手势单次提交、格式升级兼容、窄块可操作和可访问性。

## Task 1: 版本化布局契约

在 `packages/editor/src/content-schema-version.ts`、`tiptap/image-presentation.ts`、`create-content-extensions.ts`、资源节点解析与 Markdown codec 增加 format 10 的 `blockHeight`。同步 API/CLI/SDK/读取端的显式版本上限与公开契约，生成 OpenAPI，更新 `docs/content-contracts.md`。先写验证拒绝旧版本和无效值、往返/资源替换保留的测试，再实现并运行 editor 与受影响消费者测试。

## Task 2: 外框与手柄

修改 `apps/web/src/features/assets/image-controls.tsx`、`image-controls.css`、`media-resize-handle.tsx`，增加双轴角落手柄。外框持有宽高，子内容采用固定高度 flex 布局，设置面板支持自动高度。移动按钮与手柄属于同一外框。

## Task 3: NodeView 接入

修改 image、diagram、html、code-block NodeView 与 `blocks-fidelity.css`。把所有可视内容移入外框，保留 Mermaid 的 NodeSelection 防焦点误切源码处理，HTML 原 sandbox 不变。只读渲染与当前版本一致。

## Task 4: 浏览器与设计验收

扩展 `apps/web/tests/e2e/media-adjustment.spec.ts`：先跑外框几何/高度失败证明，再修复。覆盖真实宽高占位、角落、取消、撤销、重新加载、窄屏、只读、交互 HTML。运行 Chromium/WebKit 相关媒体及 HTML 测试、类型/构建，逐项对照 Stitch 的 HTML 与截图。保存设计元数据，独立子 Agent review 并修复重要问题，检查 diff 与必要文档。

## 执行与验证记录

四项任务已实现。Stitch 初稿及浏览器校准稿的 HTML、截图、元数据保存在 `.stitch/designs/block-layout/` 和 `.stitch/block-layout-metadata.json`；`.stitch/block-layout-comparison.html` 对照校准稿与真实编辑器截图。

- Web 单测：154 个文件、1095 项通过。
- Chromium/WebKit 的媒体调整、选择、HTML、富媒体相关回归：108 项通过；随后针对角落、最小宽度、图注与触摸操作补验 18 项通过。触摸 Draw.io 编辑入口加入回归后，双引擎 2 项再次通过。
- 全工作区类型检查 12 项任务通过，构建 10 项任务通过；最后的 CSS 调整后 Web 类型检查、构建、全仓 lint、format 和 `git diff --check` 再次通过。
- 独立复核确认最小尺寸的图注可真实输入、Draw.io 编辑入口和 HTML/代码菜单可操作，375px 触摸视口无横向溢出。手柄热区以块边线为中心，避免挡住块内操作。
- 读取端聚焦 Chromium 验收：390/1440px 视口下，图片、Draw.io、代码和 Mermaid 的最小 20% × 160px 及原固定高度共 16 个整框尺寸检查通过；复制入口保持 44px 点击区，完整源码复制、滚动、媒体放大与 Mermaid 源码展开正常，无横向溢出。局部修复后 Blog 构建、51 文件检查和相关路径格式检查通过。

浏览器证据来自公开内存夹具，不涉及日常数据库、生产部署或物理中文输入法验收。后续交付以 Git、Actions 和部署版本的实际记录为准。

公开博客全量浏览器套件另有既存的设置标题断言失败（测试期望“通用”，页面标题为“外观与阅读”），与块尺寸无关；块尺寸验收单独运行，不将该全量套件报告为通过。
