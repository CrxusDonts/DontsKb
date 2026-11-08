# 设置与博客管理接线记录

## 06-01：设置框架与通用分类

- 分类定义统一在 `apps/web/src/features/settings/settings-categories.ts`。新 slug 为 `general / agent / data / connections / blog / devices / trash / shortcuts`；Agent 关闭时隐藏 `agent` 与 `connections`，深链接回落到通用。
- `section=agent&tab=connections|permissions` 兼容到 `connections`，保留 `tab=permissions` 与 `conversation` 供收集授权定位；`tab=memory` 仍指向 Agent。`devices` 继续展示原有设备列表。`returnTo` 白名单不变。
- 顶栏、190px 导航、≤840px 分类下拉与通用分组已换为 kit 与 `kb-*` token；博客首次访问后继续挂载，路由确认前保持当前分类与滚动位置，确认变化后仅复位内容区滚动。
- 通用仅保留现有主题、正文字体与标准/宽两档正文宽度，偏好 hooks 和账号存储不变。保存状态、重试、加载禁用保留；Android 更新面板复用分组行。
- 当前 kit `Segmented` 的 `options.label` 只接受 `string`，且没有 `disabled` 属性。并行边界禁止修改 kit，因此主题旁显示当前主题 Lucide 图标，使用原生禁用 `fieldset` 保护三个控件；不使用不安全类型断言。
- Agent/连接面板的内部分类与换肤留给 06-02；回收站与快捷键的分类内容、数据管理抽取与外壳接线留给 06-03。本步骤保留旧子面板及其样式依赖。
- `tests/e2e/redesign/settings.spec.ts` 覆盖通用页 1280×800 浅/暗、375×800 浅色截图、分类导航、真实内容区滚动复位及触发器/列表的组合输入 Enter/Escape；禁止偏好写请求。截图只临时设置根元素 `data-theme`，不点击偏好控件，不保存登录状态，不启用 trace/HAR。
- 与视觉稿的预期差异：不提供“窄”及“打开应用时回到上次页面”；展示真实的保存状态。Agent 默认关闭时截图只显示其余六类。移动端沿用现有外壳顶栏和底部导航。
