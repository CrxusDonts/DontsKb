# Agent 可观测性验收与复核

日期：2026-09-10。基于 `ebefdf21`，实现位于 `codex/agent-observability` 独立工作树。用户随后授权提交并合并到本地 main、清理本次工作树；未授权推送或部署。主工作区的前端样式重写不纳入本次提交。

## 实现与架构

- Pi 事件负责轮次、模型与工具生命周期，应用层负责持久化结果、上下文准备和审批；Langfuse 仅通过 AgentObserver 薄适配层接收数据。
- 模型与工具归属同一轮次，保留 toolCallId；所有观测传播 trace name。根成功在事务提交之后记录，区分工具错误、事件落库失败、超时和主动停止。
- 内容采集复用 captureContent，默认关闭。安全投影与字节预算集中实现，根预留 32 KiB、步骤共用 96 KiB；诊断内容不影响模型实际输入。
- 审批复用现有 proposal 事件关联 sourceTraceId、proposalId 和审批 traceId。无新增表、事件总线、遥测 outbox 或 exporter 热切换机制。
- Web 设置提供开关和无正文诊断 ID；执行详情按轮归并步骤，高级诊断合并同次审批的开始与完成。
- 发布脚本通过现有 APP_RELEASE 注入部署 SHA，OpenAPI 已重新生成。

最终只读代码复核未发现主链路阻塞问题，重点复核了事件失败传播、根事务时序、metadata-only 内容边界和预算。安全投影无法识别正文中任意秘密；内容开关说明明确告知文字上传。既有 best-effort exporter 不保证异常退出时遥测必达。

## 自动验证

已执行并通过：

- API Agent 单元/HTTP 与设置单元套件：17 文件 113 用例；随后新增事务提交失败用例，重跑 agent-service 的 36 用例通过。
- Web Agent/设置相关套件 40 用例通过；随后诊断归并和提示调整的执行详情 8 用例通过。
- API 与 Web 类型检查，Web 生产构建通过。构建仍有大 chunk 提示，本轮未调整打包架构。
- API build:types、bundle:server、两个 cleanup bundle，以及 Node 产物测试 4 用例通过。
- 独立 PostgreSQL Agent store 集成测试 8 用例通过。
- 部署脚本定向测试 14 用例通过；Langfuse 诊断与模型探测定向测试 7 用例通过。
- git diff --check 通过。

合并前追加全仓库 test:unit 与 check；未重复完整 verify、认证浏览器矩阵或恢复演练；未改相关边界。真实数据库为新建的专用验收库，未重置或操作生产/日常开发库。

## 真实模型与云端验收

使用隔离服务、合成文章和 DeepSeek 模型。三个场景各运行一次，不断言固定模型措辞。

| 场景 | Trace ID | 结果 |
| --- | --- | --- |
| 普通问答 | `21d9ee8d7781de7ba5dfc471073ea179` | 1 轮，完成；根输入输出可读，2509 Token |
| 长文读取 | `443af90fde1936a65bd5fb7e38e214e2` | 2 轮，读取附加冻结上下文，准确找到文末标记；27035 Token |
| 标题修改 | `5e2f41c48196ca3e46bd28bba147df49` | 3 轮，读取文章并生成提案；45376 Token |
| 确认写入 | `4780f757ebb469a4b4d29f3ca820c079` | 标题实际改为内容接口设计，正文逐值保持一致 |
| 无正文诊断 | `c1dc81aa2159c4355d59a7e5a8ebe072` | 相同 OTel exporter 导出，云端可查 |

Langfuse API 逐条核对：根为 AGENT、所有 observation 的 Trace Name 非空、工具挂在对应 agent_turn 下、toolCallId 和输入输出存在、云端用量与本地记录一致。审批携带正确 proposalId 与 source trace。

用户登录后实际打开 Langfuse trace 和 session 页面检查：树中能看见 context_prepare 与三个轮次，模型/工具位于各自轮次下；问题、最终回答和等待确认状态可读；同一 session 同时包含 agent_run 和 proposal_decision，提案 ID 对应。长模型输入明确显示截断，未将其当作可完整重放的数据。

## 浏览器验收

在隔离本地服务中使用真实 UI：

- 设置 → 观测可切换“记录输入输出”，保存后明确显示设置已保存；测试配置已恢复开启。
- 打开历史标题修改会话，执行详情显示第 1–3 轮、3 次模型调用和 2 次工具调用。
- 高级诊断仅显示一条已应用的确认结果，源请求与审批 ID 对应云端记录。
- 刷新页面后重新打开历史会话，轮次与审批结果一致，没有重复步骤。
- 实际截图检查助手栏及高级诊断，长文滚动下仍可见。此处沿用基础样式，未合入主工作区尚在重写的样式。

生产配置未修改。上线前若已有 captureContent=true，应核实内容上传意愿；旧 trace 不回写修复，新版本行为只体现在新运行中。
