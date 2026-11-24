# 文档导航

[返回项目首页](../README.md) · [客户端与后端边界](client-backend-boundary.md)

这里是仓库知识的入口。按任务进入对应专题；需要判断产品范围或体验取舍时阅读[产品与工程共识](product.md)，无需为每次修改通读文档。

## 如何解释仓库知识

当前行为依次以代码与公开契约、下方“当前产品与工程”专题、可执行测试为依据。专题文档描述已经交付的行为，内容变化时应与代码一起更新。

`superpowers/specs`、`superpowers/plans` 和 `superpowers/reports` 保存设计背景、实施过程及特定版本的验证证据。它们可以解释某项决定，但不自动代表当前功能，也不能覆盖当前代码、专题文档和本次用户要求。

## 当前产品与工程

| 文档 | 适合查阅的内容 |
| --- | --- |
| [产品与工程共识](product.md) | 产品定位、体验原则、核心对象、范围和取舍顺序 |
| [个人博客](personal-blog.md) | 独立 Pure 风格站点、手动发布、媒体授权与可选部署 |
| [使用指南](user-guide.md) | 打开即编辑、命令面板、收集箱、Agent、设置、发布与登录会话 |
| [收藏、搜索筛选与版本对比](navigation-and-history.md) | 常用页面入口、组合搜索及恢复影响预览 |
| [导入与回收站](imports-and-trash.md) | 批量导入、资源映射、页面子树删除与恢复 |
| [收集卡片](capture-cards.md) | 多端收集、瀑布流与阅读灯箱、安全快照、AI 理解、轻追记与一步转正 |
| [内置助手](internal-agent.md) | 模型与搜索设置、历史上下文、提案确认、Langfuse Cloud 和当前边界 |
| [DontsTool 知识库插件](tool-plugin.md) | 紧凑文章编辑、收集箱、快速收集与 WKWebView bridge |
| [macOS 桌面端](desktop.md) | 本机开发、Keychain、退出保护、打包与签名更新 |
| [Android 客户端](android.md) | 折叠屏布局、系统分享、本地草稿、Keystore 与签名 APK |
| [开发指南](development.md) | Java 联调、协议生成、客户端验证与工作树边界 |
| [架构与数据模型](architecture.md) | 唯一 Java 后端、客户端包职责、保存与资源边界 |
| [测试与环境说明](testing-and-environments.md) | 按影响范围选择测试、数据库与浏览器隔离 |
| [Git 提交规范](commit-convention.md) | 中文提交格式、类型、scope、拆分原则与本地 hook |
| [生产运维手册](operations.md) | 显式 Java 上游、停写联合备份与空目标恢复 |
| [内容定义与分层校验](content-contracts.md) | 共享节点规则、局部校验、结构化错误与投影边界 |
| [媒体操作与生命周期](media-operations.md) | 图片/图表替换、净变更摘要、孤立资源保护 |
| [文档变更 API](content-changes-api.md) | 按块读取、预览、原子提交与幂等重试 |
| [收集卡片 API](captures-api.md) | Java 收集引擎 v2：卡片、视图分页、快照、AI 理解、追记、转正与回收站 |
| [附件 API](assets-api.md) | 上传申请、完成校验、私有读取与错误响应 |
| [浏览器扩展](../apps/browser-extension/README.md) | Chromium 开发者模式安装、设备授权、选区收集与队列 |
| [Node.js SDK](../packages/sdk/README.md) | 认证会话、可恢复变更和附件流程 |
| [鼠尾草设计系统](design/design-system.md) | 唯一公共 kit 组件来源、明暗 token、样式边界与开发画廊 |
| [Agent 运行协议](agent-runtime.md) | Java 问答、研究、文章/收集审批、受控 MCP 与记忆，权威任务、SSE、预算与恢复；旧 Pi 路径永久关闭 |
| [CLI 使用指南](cli.md) | 外部 Agent 命令行客户端：设备授权、读取、原子变更、图片/图表/附件与渲染器 |
| [编码代理协作指南](../AGENTS.md) | 实现边界、验证与交付约定 |

## 设计背景与历史验收

[通用 Agent 会话与执行设计提案（2026-11-24）](superpowers/specs/2026-11-24-agent-conversation-execution-design.md) 描述跨轮引用、任务引导、故障恢复、部分交付与跨业务验收。

实施中：[Agent 工具、执行策略与交互统一改造（2026-11-15）](superpowers/specs/2026-11-15-agent-tools-execution-interaction-design.md)及[实施计划](superpowers/plans/2026-11-15-agent-tools-execution-interaction.md)。方案覆盖能力目录、宽松执行策略、工作集、性能、多模型与设置交互，以及博客一级入口；模型选择按请求边界生效，不锁定整项任务。当前证据见[首批切片](superpowers/reports/2026-11-15-agent-tools-first-slices.md)、[第二批切片](superpowers/reports/2026-11-15-agent-tools-second-slices.md)、[第三批切片](superpowers/reports/2026-11-15-agent-tools-third-slices.md)、[第四批切片](superpowers/reports/2026-11-15-agent-tools-fourth-slices.md)和[官方2.0.5最终验收](superpowers/reports/2026-11-15-agent-tools-official-205.md)，其余仍在实施；不能把目标状态当成当前能力。

- [Agent 当前逻辑收敛与验收](superpowers/reports/2026-11-15-agent-current-only-cleanup.md)

本轮依据：[前端重写规格](superpowers/specs/2026-11-08-frontend-redesign-design.md)、[任务执行规则](redesign/tasks/README.md)、[视觉稿](redesign/mockups/)。操作说明以使用指南为准，组件与样式以鼠尾草设计系统为准。

旧版[公共组件说明](components.md)、[工作区表面](ui-surfaces.md)、[Stitch 规范](design/DESIGN.md)、[改版计划](design/stitch-redesign-plan.md)、[设计任务书](design/ui-redesign-brief.md)、[设置改版](design/settings-redesign.md)、[HTML 视觉核对](design/html-visual-audit.md)和[早期 UI/UX 评审](ui-ux-review-2026-10-06.md)仅保留历史来源与验收背景，均已被设计系统取代。

- [通用个人 Agent 重设计（2026-11-07）](superpowers/specs/2026-11-07-agent-redesign-design.md)：方案 A 的跨端任务控制面、AgentScope Java 2 边界、任务与审批 UX，以及[可交互原型](superpowers/specs/agent-redesign-prototype/index.html)和浅色/深色截图；研究、文章/收集审批、只读 MCP 与确认记忆已有隔离验收；受控远程写入已有协议验收，真实外部服务与原生真机验收仍待完成，完整设计不代表当前能力，实际可用性以部署及账号配置为准。
- [Stitch 设计稿逐页对照（2026-10-11）](design/page-by-page-audit.md)：21 份原稿的独立 HTML、截图、编辑器节点近景、页面取舍与本地验证；公开博客站点不在本轮范围内。
- [个人博客设计（2026-10-06）](superpowers/specs/2026-10-06-personal-blog-design.md)：Pure 独立个人站点、手动发布快照、公共阅读与资源边界；保留最初设计背景，当前实现与使用方式见[个人博客](personal-blog.md)。
- [组件体系统一设计（2026-10-06）](superpowers/specs/2026-10-06-component-system-design.md)：本轮全站盘点、BeUI 来源与适配边界、组件规范和预览；保留盘点与适配方案，当前公共 UI 与主题见[设计系统说明](design/design-system.md)。

[早期产品与架构设计](superpowers/specs/2026-09-05-dontskb-product-architecture-design.md)记录项目起点；[设计目录](superpowers/specs/)与[实施计划](superpowers/plans/)保留各阶段决策。设计和计划可能包含未实现目标，当前行为以代码、公开契约和上方专题文档为准。重新使用旧计划时只提取仍有效的目标和技术约束，不继承当次授权、强制工具安排或停止点。新计划按复杂度记录目标、依赖、验收结果和真正需要用户决定的边界，无需为每个小改动编排固定步骤。

以下报告记录对应版本和环境的验证结果，不代表后续代码已经重跑相同验证。

前端对照：[已确认方案A的生产页面对齐](superpowers/reports/2026-11-07-agent-design-alignment.md)；当前增量：[审批与会话样式落实](superpowers/reports/2026-11-07-agent-design-completion.md)。

最新实现：[受控 MCP 写入、未知结果核实与并发审查](superpowers/reports/2026-11-07-agent-mcp-writes.md)。

| 验收与复核记录 |
| --- |
| [2026-10-07 博客设置与标签管理复核](reviews/2026-10-07-blog-settings-tags.md) |
| [2026-10-07 博客发布向导复核](reviews/2026-10-07-blog-publishing-wizard.md) |
| [2026-10-06 博客富内容阅读复核](reviews/2026-10-06-blog-rich-content.md) |
| [2026-10-06 常用界面 UI / UX 复核](reviews/2026-10-06-ui-ux-polish.md) |
| [2026-10-06-account-preferences](superpowers/reports/2026-10-06-account-preferences.md) |
| [2026-10-06-sidebar-footer-ux](superpowers/reports/2026-10-06-sidebar-footer-ux.md) |
| [2026-10-06-document-topbar-ux](superpowers/reports/2026-10-06-document-topbar-ux.md) |
| [2026-09-11-cli-stage-d-acceptance](superpowers/reports/2026-09-11-cli-stage-d-acceptance.md) |
| [2026-09-11-cli-stage-c-acceptance](superpowers/reports/2026-09-11-cli-stage-c-acceptance.md) |
| [2026-09-11-cli-stage-b-acceptance](superpowers/reports/2026-09-11-cli-stage-b-acceptance.md) |
| [2026-09-08-sidebar](superpowers/reports/2026-09-08-sidebar.md) |
| [2026-09-08-selected-export](superpowers/reports/2026-09-08-selected-export.md) |
| [2026-09-08-rich-media](superpowers/reports/2026-09-08-rich-media.md) |
| [2026-09-08-maintainability-review](superpowers/reports/2026-09-08-maintainability-review.md) |
| [2026-09-08-maintainability-refactor](superpowers/reports/2026-09-08-maintainability-refactor.md) |
| [2026-09-08-main-review](superpowers/reports/2026-09-08-main-review.md) |
| [2026-09-07-writing-tools](superpowers/reports/2026-09-07-writing-tools.md) |
| [2026-09-07-trash-import](superpowers/reports/2026-09-07-trash-import.md) |
| [2026-09-07-sticky-editor-toolbar](superpowers/reports/2026-09-07-sticky-editor-toolbar.md) |
| [2026-09-07-portability-clipboard](superpowers/reports/2026-09-07-portability-clipboard.md) |
| [2026-09-07-editing-tables-and-blocks](superpowers/reports/2026-09-07-editing-tables-and-blocks.md) |
| [2026-09-06-writing-interaction-review](superpowers/reports/2026-09-06-writing-interaction-review.md) |
| [2026-09-06-test-environment-hygiene](superpowers/reports/2026-09-06-test-environment-hygiene.md) |
| [2026-09-06-phase4-r2-local-acceptance](superpowers/reports/2026-09-06-phase4-r2-local-acceptance.md) |
| [2026-09-06-jwt-authentication](superpowers/reports/2026-09-06-jwt-authentication.md) |
| [2026-09-06-development-environment-reset](superpowers/reports/2026-09-06-development-environment-reset.md) |
| [2026-09-05-phase-4-editor-quality](superpowers/reports/2026-09-05-phase-4-editor-quality.md) |
| [2026-09-05-phase-3-assets-and-operations](superpowers/reports/2026-09-05-phase-3-assets-and-operations.md) |
| [2026-09-05-phase-2-knowledge-organization](superpowers/reports/2026-09-05-phase-2-knowledge-organization.md) |

- [内置助手架构审查](internal-agent-architecture-review.md)：状态归属、历史存储与连接绑定的审查修复及规模边界。

- [收集卡片首轮验收](superpowers/reports/2026-09-13-capture-cards-acceptance.md)：本地验证证据及未验证边界。

实施证据：[阶段2研究](superpowers/reports/2026-11-07-agent-stage-two.md)、[阶段3文章审批切片](superpowers/reports/2026-11-07-agent-stage-three-articles.md)。新增[收集、只读 MCP 与记忆切片](superpowers/reports/2026-11-07-agent-stage-four.md)。阶段4完整远程写入与真机验收仍未完成，生产入口关闭。
