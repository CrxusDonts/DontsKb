# 2026-11-07 Agent 前端与方案 A 设计稿对齐

## 结论

此前生产适配已接通功能，视觉仍偏验收界面，没有完整落实已确认原型。此次直接修改真实React前端，对齐布局与交互，不另起设计、引入UI库或只交付静态页面。生产 `backendCapabilities.agent=false`、`legacyAgentEnabled=false` 均保留。没有提交、推送、合并或部署。

依据：[已确认方案 A](../specs/2026-11-07-agent-redesign-design.md)、[原型指南](../specs/agent-redesign-prototype/prototype-guide.md)，并完整核对其HTML/CSS/JS。原型是目标表达，不把其中样例数据当作产品已实现能力。

## 对照与实际修改

| 设计要求 | 之前偏差 | 本次真实实现 |
| --- | --- | --- |
| 安静、内容优先的桌面中心 | 无窄导航，历史只有长列表按钮 | 56px业务导航、252px历史、58px顶栏、900px外框/824px有效正文；全部使用共享tokens |
| 会话历史可检索 | 最近50会话不能搜索 | 本人最近50会话本地搜索、真实更新时间、当前会话标识；不伪造后端尚未提供的全局任务状态过滤 |
| 简单问答轻量 | 共用验收式状态条 | 用户消息、轻量Agent byline与正文，不强制复杂目标头 |
| 复杂任务突出目标与当前动作 | 目标藏在用户气泡，计划为原始字符串 | 真实目标/目标修订/状态、运行中的真实当前动作、Markdown计划、来源材料、阻塞和回执卡片 |
| 固定而紧凑的输入区 | 五个常驻模式按钮，多行说明挤占手机正文 | 共享Select任务类型、上下文入口、真实模型名称、停止、独立发送方式菜单；默认排队，显式选择才引导 |
| 桌面内容审批内嵌，手机完整面板 | 全部为大弹窗 | 文章/收集完整审批桌面内嵌时间线，手机全屏；MCP服务操作仍使用独立审批Dialog |
| 按需任务详情 | 预算与诊断散在主流折叠文本里 | 原有UI Dialog承载桌面右侧详情、移动全屏；真实目标/材料/权限说明/累计用量/回执/诊断，关闭恢复焦点 |
| 共享视觉系统 | 默认控件堆叠、正文宽度受旧Agent样式限制 | 复用Button、Input、Select、Dialog、AgentResponse/Scroller/Approval与现有图标；特性CSS仅适配布局和既有tokens；显式封闭旧760px全局宽度影响 |

主要文件：`apps/web/src/features/personal-agent/agent-center.tsx`、`agent-composer.tsx`、`personal-agent.css`、`proposal-viewer.tsx`、`connection-settings.tsx`、`memory-settings.tsx`、`capture-permissions.tsx`。同时修正连接设置仍声称“写入禁止”的旧文案，准确说明只读白名单与逐项审批写入。

没有变更后端业务、数据库迁移或公开HTTP契约，因此本轮无需重新生成OpenAPI；模型/任务/审批仍消费既有Java生成类型。没有添加新的运行依赖。

## 安全与交互回归

保持先存草稿、IME组合输入防误发、未知受理UUID恢复、上下文冻结、显式引导revision、文章本地草稿保护和原审批幂等。

独立只读审查发现并修复两项Important：

1. 发送方式控件的CSS误将共享Select的值容器和箭头都隐藏，成为空白按钮。已保留真实箭头，真实浏览器断言SVG可见；移动端相关控件保留44px触达高度。
2. 同任务直接切换内嵌提案，React复用ProposalViewer可能继承另一份pending并跳过新文章的草稿检查。已按proposalId分离实例；回归先观察到“B没有独立确认按钮”的RED，修复后确认B必经B的beforeConfirm，A原UUID仍独立保留。

另外将调整要求输入改为useId，避免多份内嵌审批重复DOM ID。切换桌面内嵌/手机Dialog保留同一个审批操作；关闭预览/详情恢复触发位置。计划中的图片不自动加载远程地址，不把材料内容变成执行权限。

## 本轮实际验证

| 命令 | 结果 |
| --- | --- |
| `corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/personal-agent` | 8文件24项通过；包含菜单/原操作恢复、切断点审批、跨提案草稿保护 |
| `corepack pnpm --filter @dontskb/web test` | 180文件1159项通过 |
| `corepack pnpm --filter @dontskb/web check` | TypeScript通过 |
| `corepack pnpm --filter @dontskb/web build` | 生产构建通过；保留已有大chunk提示 |
| `corepack pnpm exec biome check apps/web/src/features/personal-agent apps/web/tests/unit/features/personal-agent apps/web/scripts/agent-acceptance.mjs` | 26文件通过 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --skip-jdbc`（同级server） | 最终运行 `ea0d7b2076d2` 通过；真实JAR/本次PG、Redis、S3、HTTP/SSE与浏览器，15组浏览器检查、26张截图、0页面异常 |
| `corepack pnpm --filter @dontskb/mobile mobile:build:debug --config src-tauri/tauri.local.conf.json` | debug APK构建通过，未安装或发布 |
| 受影响7份文档链接检查、两仓库 `git diff --check` | 零断链、差异检查通过 |

本轮后端未修改，`--skip-jdbc` 使用已打包JAR，不重跑Java JUnit/29项数据库专项测试；此前结果只在历史报告保留，不当成本轮重跑。脚本仍自建专用数据库并实际迁移/启动，不接日常库、不读取.env；只清理本次资源，禁用trace/HAR。

浏览器验收覆盖：1440/390/320、浅深色及文字token、长回答滚动、固定composer、组合输入事件保护、发送/停止/排队/引导、断线刷新、真实文章冲突、桌面内嵌审批切手机、未知操作恢复、跨登录会话、记忆/连接与本地MCP协议、历史搜索、任务详情侧面板/全屏及键盘焦点恢复。默认composer实测桌面163px，390px和320px均143px，测量原值保存在[浏览器报告](agent-design-alignment-evidence/browser-report.json)。

早期两次浏览器重跑分别暴露旧定位器将更新时间当按钮名，以及旧颜色断言仍要求说明段落为主文字色。前者为历史按钮显式提供标题aria-label，后者改为本轮设计使用的secondary token断言；没有放宽业务回执、冲突、composer位置或操作幂等断言。

## 实测截图

截图从最终真实浏览器运行按字节复制，原目录为 `/Users/donts/Desktop/DontsKb-server/.local/agent-tests/ea0d7b2076d2`；校验见[证据清单](agent-design-alignment-evidence/manifest.json)。画面中的模型/MCP材料均为显式合成验收内容，不是原型，也不是实际外部模型/MCP质量验收。

- [桌面深色：复杂任务目标、计划与正文](agent-design-alignment-evidence/research-desktop-dark.png)
- [手机浅色：任务与紧凑固定输入区](agent-design-alignment-evidence/research-mobile-light.png)
- [桌面浅色：真实内嵌文章审批](agent-design-alignment-evidence/approval-pending-desktop-light.png)
- [桌面深色：任务详情侧面板](agent-design-alignment-evidence/task-details-desktop-dark.png)
- [手机深色：完整任务详情](agent-design-alignment-evidence/task-details-mobile-dark.png)
- [手机：真实最近会话搜索](agent-design-alignment-evidence/history-search-mobile-light.png)
- [320px浅色：正文与输入区](agent-design-alignment-evidence/mobile-compact-light.png)

## 仍保留的边界

这次对齐已实现信息层级与响应式主布局，并非把原型截图逐像素复制。完整前后文和原生结构仍是审批核对依据，当前未添加原型式行级增删diff。计划是实际Markdown，尚不具备逐步状态/耗时契约，因此不显示虚构2/4步骤、活动计时或并行研究。历史仅搜索最近50会话，不宣称全量搜索/归档/状态过滤。

自定义模型管理、任意附件入口及未实现的连接权限类型不会为了原型外观摆进界面。真实模型质量、实际外部MCP、原生真机、物理中文输入法、软键盘及读屏未由浏览器或debug构建证明，延续此前待验收边界。生产入口继续关闭。
