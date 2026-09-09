# Agent 追踪主链路优化计划

> 2026-09-10 根据用户要求重新收敛。本版替代此前整体优化方案；实施时使用 superpowers:executing-plans 按任务推进。已在独立工作树实现并验证，见[验收记录](../reviews/2026-09-10-agent-observability.md)。

**Goal:** 在 Langfuse 中看懂一次请求：模型读了什么、哪一轮调用了什么工具、返回了什么、生成了哪个提案，以及用户确认后是否写入成功。

**Architecture:** 保留 Pi、AgentObserver 薄适配层、现有关系化存储和 Langfuse Cloud。复用 Pi 轮次及工具事件、现有 spanId 和业务标识；补充必要关联和内容，不增加工作流框架、事件总线或审批尝试表。

**Tech Stack:** TypeScript / NestJS / Pi / PostgreSQL / OpenTelemetry / Langfuse。

## 范围与取舍

本轮只做四件事：链路关联清楚、输入输出可读、状态准确、典型场景可验证。

继续保留现有冻结草稿、Markdown 分页、修订检查、不可变提案、确认后事务写入和幂等恢复。这些是业务正确性约束，不因缩减追踪范围而删除。

暂缓：exporter 热切换接力、复杂关闭排空、遥测 outbox、完整丢弃/健康指标、审批尝试表、全量故障注入、自动评估平台、上下文压缩与缓存优化。没有实际需求时，不为遥测增加数据库表或重写旧记录。

不修改 Agent 的能力范围，不根据单条 trace 继续追加提示规则。此前 Pi 异步订阅疑点已通过源码排除：Pi 0.85.1 会等待监听器，无需另造事件队列。

## 目标结构

```text
Session = 知识库对话
├─ Trace: agent_run（一次用户请求）
│  ├─ context_prepare：附加上下文的来源和大小
│  ├─ agent_turn（turnIndex=1）
│  │  ├─ model_request
│  │  └─ read_attached_context
│  └─ agent_turn（turnIndex=2）
│     ├─ model_request
│     └─ prepare_change → proposalId
└─ Trace: proposal_decision
   └─ 确认结果：proposalId / sourceTraceId / outcome
```

模型与工具同属一个轮次，避免把工具执行时间算进模型耗时。审批继续独立 trace，与原请求使用同一 session，并通过 proposalId 和 sourceTraceId 关联。用户等待确认期间不保持活动 span。

名称固定；轮数、模型和 ID 放属性。每条 observation 显式传播 trace name、session、runId、environment、release、policyVersion。根使用 agent 类型，模型使用 generation，工具使用 tool，轮次使用 span。

## 第一步：把调用关系和状态做正确

涉及文件：

- `apps/api/src/modules/agent/application/agent-observer.ts`
- `apps/api/src/modules/agent/application/agent-engine.ts`
- `apps/api/src/modules/agent/application/agent-service.ts`
- `apps/api/src/modules/agent/infrastructure/pi-agent-engine.ts`
- `apps/api/src/modules/agent/infrastructure/langfuse-agent-observer.ts`
- 对应 Agent 单元测试。

任务：

- [x] 为观测和现有步骤 payload 补充 turnIndex、parentSpanId、toolCallId、modelCallIndex；复用 spanId，不引入多套重复身份。
- [x] 使用 Pi turn_start/turn_end 建立轮次；保留原工具调用 ID，让模型决策与工具结果对应。明确一个工具只创建一次观测。
- [x] 统一传播 trace 属性和观测类型；工具参数校验失败也要有可识别的失败记录。
- [x] 根运行在业务事务提交完成后记录成功；工具执行失败与事件落库失败分别归类。
- [x] 已创建的观测在正常结束、失败或用户停止时完成收尾；复用现有生命周期，不建设通用调度器。
- [x] 待审批、用户拒绝、用户停止作为正常业务结果；实际故障才标记错误，超时与主动停止分开。

验收：模拟两轮模型调用与工具结果，检查父子关系、调用 ID 和状态；补充工具失败及事务提交失败两个针对性用例。保留缓存 Token 的现有正确口径。

## 第二步：接通有用的输入输出

涉及文件：

- 新增 `apps/api/src/modules/agent/application/agent-observation-content.ts`，集中处理内容投影、脱敏和裁剪。
- 修改 `agent-observer.ts`、`pi-agent-engine.ts`、`agent-service.ts`、`langfuse-agent-observer.ts`、`agent-observer-registry.ts`。
- 修改设置页 `apps/web/src/features/settings/settings-page.tsx`；沿用现有 `captureContent` 设置。

任务：

- [x] 将 captureContent 从设置传到观测适配器，并提供“记录输入输出”开关；不新增 captureMode。
- [x] 关闭时保留来源 ID、视图、版本、字符数、截断、用量和状态；不上传正文。
- [x] 开启时记录下表内容；默认仍关闭。现有配置若为 true，实施前核实其实际设置，不能把历史无效值当作已经同意上传内容。
- [x] 统一移除认证字段、签名 URL 参数和图片/base64；不记录原始异常。内容本身可能包含敏感文本，设置页明确说明会上传文字内容。
- [x] 初始限制每个输入/输出各 16 KiB，单次运行累计 128 KiB；按完整字段裁剪并标注 originalBytes、capturedBytes、truncated。预算是诊断裁剪，不改变模型真实输入。
- [x] 修改现有无差别 mask，让经过筛选的内容可见，同时保留防止凭据泄漏的保护。

| 位置 | 开启采集后的内容 |
| --- | --- |
| 根请求 | 用户问题、最终可见回答、提案概述 |
| 上下文准备 | 实际提供给模型的 Markdown 片段、来源与截断状态 |
| 模型调用 | 有界的标准化消息输入、可见回答和工具调用参数 |
| 工具调用 | 有界的参数与结果，包含分页状态、目标文档或提案 ID |
| 审批 | 动作、提案 ID、源请求、前后 revision 和最终结果 |

本轮不建设内容去重存储或快照引用系统；超出预算明确标记，不把截断记录当成完整可重放请求。不采集图片字节或模型隐藏推理。知识库删除会话与 Langfuse 云端删除仍是两个独立操作。

验收：开关关闭时无正文，开启时模型和工具输入输出可读；用一组凭据、签名地址、图片和长文本样本验证基本脱敏和长度限制。不追求识别正文中所有可能的秘密。

## 第三步：串起审批并改善查看入口

涉及文件：

- `apps/api/src/modules/agent/application/agent-service.ts`
- `apps/api/src/modules/agent/application/agent-tools.ts`
- 现有事件/步骤存储及 `interfaces/http/agent.dto.ts`（仅按实际需要扩展）。
- `apps/web/src/features/agent/agent-execution-details.tsx` 和现有事件归并代码。

任务：

- [x] prepare_change 等提案工具记录 proposalId；审批观测携带 proposalId、sourceTraceId、runId、action、outcome。
- [x] 将审批 traceId 加入现有 proposal 事件 payload；复用事件查询用于定位，不新增审批记录表或独立 API 体系。业务写入继续使用原有幂等键。
- [x] resume 观测关联原 run/trace；不追求跨进程全部 span 重建。
- [x] Web 执行详情按轮分组，同一 spanId 的开始/结束合并，显示紧凑的工具结果和错误；默认聊天界面不堆诊断字段。
- [x] 高级诊断显示运行、审批的关联 ID。若已有可用的 Langfuse 项目地址，则生成安全跳转；没有则保留复制 ID，本轮不为跳转新增项目配置系统。
- [x] 需要修改公开 DTO 时运行 OpenAPI 生成；只为 payload 内部变化不额外重建接口。

验收：一次“修改标题”请求生成提案，确认后文档标题正确、正文不变；能从同一 session 找到请求与审批，通过 proposalId 明确对应。执行中和刷新后的步骤归并一致。现有恢复保护继续由原测试覆盖，不扩展罕见并发矩阵。

## 第四步：做一次真实验收并交付

任务：

- [x] 复用真实 exporter 发送简单合成诊断，避免设置页仅测 REST ingestion；返回诊断 ID，云端可见性在验收时查询，不做后台轮询健康系统。
- [x] 发布脚本给现有 APP_RELEASE 注入实际提交 SHA；保留 environment 区分，本任务不自动部署。
- [x] 同步 `docs/agent-runtime.md`、`docs/internal-agent.md` 和必要的设置说明。
- [x] 跑受影响的单元/HTTP、类型与构建检查；涉及事件存储时跑定向数据库测试，涉及执行详情时做实际浏览器检查。
- [x] 在隔离环境运行下面三个真实场景；每个场景不要求固定措辞或固定工具调用次数。

| 场景 | 验收重点 |
| --- | --- |
| 普通问答 | 根输入输出清晰，模型用量和状态正确 |
| 长文读取 | 附加 Markdown、分页调用和返回结果可理解，轮次关系完整 |
| 修改与审批 | 提案能对应生成工具，审批独立关联，确认后的真实写入正确 |

另用确定性模拟验证一个常见工具失败：错误可定位、根结果准确、没有重复步骤。真实任务无需反复制造供应商故障或付费调用。

必须实际打开 Langfuse 的 trace/session 视图检查：列表 Trace Name 不再大面积为空，树中可以按轮阅读，输入输出符合采集设置，审批可以找到原请求。只收到 API 200 不算完成展示验收。

## 完成标准

1. 对一次请求，能看清“输入 → 模型 → 工具 → 回答/提案”。
2. 对一次确认，能知道批准了哪个提案、来源是哪次请求、最终写入结果是什么。
3. 正常待确认不会被标成故障；工具失败和记录失败不混淆。
4. 关闭内容采集时保留关联与性能信息；开启时能阅读有界输入输出。
5. 三个真实主场景通过，不改坏既有审批、修订和幂等保护。

按第一步至第四步连续实施即可，不拆成多个长期项目。阶段完成后做一次集中代码 review，重点检查重复埋点、业务/遥测耦合与范围膨胀。提交、推送、生产配置和部署按用户后续授权执行。

## 参考

沿用上一轮已核对的官方设计依据，实施涉及 SDK API 时再核对安装版本：

- [Langfuse 数据模型](https://langfuse.com/docs/observability/data-model)
- [Langfuse 追踪最佳实践](https://langfuse.com/docs/observability/best-practices)
- [Observation 类型](https://langfuse.com/docs/observability/features/observation-types)
