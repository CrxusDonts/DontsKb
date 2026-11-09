# BeUI 通用组件接入验收

日期：2026-10-07。起点：架构整改合并 `970f75a0`；分支：`codex/beui-agent-ui`。当前为本地实现，未提交、推送或部署。

## 已接入

| 组件 | BeUI 负责 | 业务保留 |
| --- | --- | --- |
| Tooltip | 延迟显示、真实锚点、描述关联、焦点/指针与浮层定位 | 页面名截断条件、树 ref/拖动入口 |
| Toast Stack | 受控通知栈、布局与关闭表面 | topic 替换、时效、持久错误、重试；撤销回执独立 |
| Combobox | 输入搜索、候选注册、active option 与键盘选择 | ID/未知值、原生表单、目录加载、模型与标签业务 |
| Context Menu | 位置限制、外部关闭、禁用跳过、typeahead 与焦点返回 | 原树引擎、页面命令、离开保护和幂等创建 |

适配层使用已有 Floating UI、Phosphor、Motion、语义 tokens；未引入 HeroUI、Pro、MCP、Radix 或 Preflight。弹层属于最近的原生或 ARIA dialog，保持 modal 的 inert 隔离。Combobox 使用 BeUI 输入式交互；不是旧 Select 复制出的第二套搜索引擎。用户提供的 id、原生 hidden form value、未知选项和组合输入均保留。

来源、取回日期、SHA-256、MIT 许可与适配项见 provenance（`packages/ui/src/beui/provenance.json`，旧目录已移除，历史内容见 Git）、说明（`packages/ui/src/beui/README.md`，旧目录已移除，历史内容见 Git）和 LICENSE（`packages/ui/src/beui/LICENSE`，旧目录已移除，历史内容见 Git）。公开入口在 `@dontskb/ui`，Web 使用薄 re-export。

## 当前证据

- Web 受影响 UI/Agent/workspace/settings/search/tag/publish 批次：50 个文件、248 项通过；随后补充的复制失败 2 项与空值候选 ARIA 1 项通过。没有删除原业务保护断言。
- Chromium / WebKit：组件系统、原生 dialog 选择、侧栏树、Agent 模型弹层与审阅交互有当前通过证据。范围包括 320/375/768/1024/1440/1920px、暗色、reduced-motion、200% 文字、嵌套焦点和触摸命中区。
- 375×480 短视口与展开助手的模型候选可点击、未 inert；输入原生 id 的标签关联通过。
- 扩展：33 项单测通过，当前构建通过，当前产物 2 项通过。轻量 popup JS 未引用 Agent Scroller/Activity 或专用高亮；公共 CSS 仍沿用全 UI 源码扫描机制。
- UI/API 类型检查、Web 类型/构建、Web TypeScript 弃用扫描与本轮 Biome/diff-check 通过；具体命令、记录及共享限制见 [Agent 验收](2026-10-07-beui-agent-ui-acceptance.md)。

独立最终复核发现的模型输入宽度、modal portal、控件 id 问题已修复，均有回归。物理中文输入法、真实手机键盘与 Tauri 实机仍未验收；浏览器的合成输入和触屏模式不能代替它们。
