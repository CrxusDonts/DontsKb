# Tailwind 工作区实施计划

**Goal:** 将已确定的 Tailwind 方案应用到知识库主要界面，并借鉴设计稿提升视觉和交互。
**Architecture:** 语义 Token → Tailwind → 共享控件 → 页面；正文专用 CSS 独立。
**Tech Stack:** React、Vite、Tailwind v4、Phosphor。
**Spec:** ../specs/2026-09-10-tailwind-workspace-design.md

- [x] 备份当前未提交前端改动；接入 tailwindcss/@tailwindcss/vite，layer 统一管理基础与专用样式。
- [x] 将主题映射为 bg-surface/bg-panel/bg-raised/text-foreground/text-muted/border-subtle/bg-accent 等静态工具类；整理共享 Button/Input。
- [x] 设置页：分类导航、标题/保存、表单和错误状态完整迁移，移除 settings.css 广域规则；复用现有保存与诊断行为。
- [x] 助手：精简视觉层级，按轮执行详情可读；逐模块迁移布局，保留浮层、拖拽、滚动与 Markdown 专用规则。
- [x] 工作区：导航、头部和页面详情一致性，正文可读宽度与明暗主题；保留编辑器和保存协调边界。
- [x] 跑相关组件测试、check/build，真实浏览器核对参考方向、明暗与窄屏；集中 review 与文档说明。

执行于用户明确授权的当前目录，不自动提交、推送或部署。设计系统搜索中的营销落地页/超大标题建议不适用，不采用。
