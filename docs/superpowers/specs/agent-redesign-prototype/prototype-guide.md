# Agent 重设计原型指南

本目录是 [DontsKb 通用个人 Agent 重设计](../2026-11-07-agent-redesign-design.md) 的配套设计产物，不是生产应用。

## 打开方式

直接用浏览器打开 `index.html`，或在仓库根目录启动静态服务：

```bash
python3 -m http.server 4178
```

然后访问 `http://localhost:4178/docs/superpowers/specs/agent-redesign-prototype/`。

原型通过相对路径读取 `packages/ui/src/tokens.css`，因此需要保留仓库目录结构。无需安装依赖，不访问模型、数据库或真实 MCP 服务。

可用 URL 参数直接复现指定画面，参数可任意组合：

- `scene`：`simple`、`active`、`queue`、`approval`、`result`、`context`、`capture`、`connections`、`memory`、`empty`、`error`。
- `theme`：`light` 或 `dark`。
- `viewport`：`desktop` 或 `mobile`。

例如 `?scene=approval&theme=dark&viewport=desktop` 会直接打开桌面深色审批场景；无效或缺失参数回退到复杂任务、浅色和桌面。

## 场景

| 场景 | 可检查内容 |
| --- | --- |
| 简单问答 | 无复杂任务头、正文回答、知识引用、追问与空输入提示 |
| 复杂任务执行中 | 目标、计划、当前动作、真实活动、材料与执行详情 |
| 排队与引导 | 默认排队、发送方式菜单、撤销排队、显式引导 |
| 内容修改审批 | 差异、影响范围、拒绝调整、版本冲突与重新读取 |
| 任务结果与回执 | 已执行状态、修改清单、权威回执和文章入口 |
| 文章情境侧栏 | 编辑会话旁的任务流，不复制 Agent 中心状态 |
| 收集箱情境侧栏 | 冻结收集材料、整理任务和来源保留 |
| MCP 与分级授权 | 连接测试、启停、只读/会话/逐次权限和高风险限制 |
| 长期记忆管理 | 添加、删除、来源和更新说明 |
| 空状态 | 三类真实任务入口 |
| 失败与断线恢复 | 外部工具失败、材料保留、快照恢复与事件续传 |

## 原型控制

- 顶栏「场景」切换全部 UX 流程。
- 「桌面 / 移动」切换响应式视口。
- 「深色 / 浅色」切换真实 DontsKb 主题令牌。
- 任务右侧更多按钮打开计划、材料、权限、用量与诊断详情。
- 计划头可展开和折叠；上下文标签可移除。
- 运行中发送默认为排队；发送按钮旁的下拉菜单可切换为引导。
- 停止先显示正在停止，再进入已取消。
- 审批确认模拟执行和回执核实；版本冲突按钮模拟 revision 变化。
- MCP 测试、启停和记忆管理只改变本地原型状态。

## 截图

- [桌面浅色：复杂任务与固定输入区](../agent-redesign-assets/desktop-active-light.png)
- [桌面深色：内容审批与确认操作](../agent-redesign-assets/desktop-approval-dark.png)
- [移动端浅色：任务执行与固定输入区](../agent-redesign-assets/mobile-active-light.png)
- [移动端深色：任务结果](../agent-redesign-assets/mobile-result-dark.png)
- [移动端深色：结果回执、后续操作与输入区](../agent-redesign-assets/mobile-result-actions-dark.png)

## 验证边界

本原型用于确认信息层级、交互和视觉，不验证：

- AgentScope Java 的真实运行、恢复或状态提交。
- 模型流式输出、工具调用兼容性、计费或取消传播。
- 真实文章 revision、幂等写入、SSE 重连和 owner 权限。
- 物理中文输入法、真实移动设备软键盘或屏幕阅读器。

这些行为必须按设计文档的验收矩阵在实现阶段单独验证。原型中的任务、连接和回执数据均为明确的设计样例。
