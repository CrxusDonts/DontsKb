# Agent 关系存储拆分

用户已明确授权拆分且无需旧 Agent 数据迁移；现有知识库 0000–0004 与数据不变，尚未发布的 Agent 建表脚本重生，使用全新隔离测试数据库。

## 依据与设计

Pi Core 区分用户/助手/toolResult 消息与流式事件。官方 Session 后端以追加消息、分支游标组织历史，但 SQLite 后端的生命周期依然要求宿主负责单写者，未替本应用提供跨进程租约或审批原子性。

来源：https://github.com/earendil-works/pi/tree/main/packages/agent 与 https://github.com/earendil-works/pi/tree/main/packages/session-backends/sqlite-node 。采用其原则，不宣称存在官方 PostgreSQL 标准 schema。

持久化分为 conversation 元信息/事件序号、messages 用户可见消息、message_contexts 不可变上下文、runs 状态与租约/冻结模型、run_steps 模型和工具步骤、proposals 不可变审批及回执、checkpoint_entries 追加的 Pi 消息节点与 checkpoints 游标、events 短期流事件，保留 asset_references 与独立 operations。

- JSONB 只保存单个消息/上下文/预览/模型绑定等可变内容结构，禁止重新使用整会话 state JSONB。
- 每表有主外键和实际查询所需索引；事件序号/消息序号按会话分配，运行 clientOperationId 按会话唯一，身份范围由会话所有者约束。
- 检查点只新增消息后缀并保存 leaf 指针，不复制全部历史；恢复沿 parent 链读取，支持分叉而不对历史原地覆盖。
- 流事件、续租、检查点用专用仓储命令，不能组装整个历史再写。低频审批及控制状态可复用事务协调，按行差异写入，不更新无变化内容。
- 保留正式文档写入原子性、审批执行中/未知结果和幂等回执。Langfuse 不参与业务状态恢复。

## 任务

- [x] A：新增表与关系存储适配、增量检查点节点、定向热路径方法；存储约束与隔离事务测试。
- [x] B：AgentStore 应用端口及运行服务改用热路径命令；内存实现兼容，现有关键行为测试。
- [x] C：重生未发布 Agent 建表 SQL/快照，创建新专用数据库并实测；文档与架构审查更新。
- [x] D：独立 review，类型/构建/必要单元与真实 PostgreSQL 验证，检查差异与凭据隔离。

本轮公开聊天行为保持不变；完整会话响应仍有既有上限。后续消息级分页可直接按 conversation/sequence 查询，不能以本轮宣称 UI 已提供无限长历史。

## 交付验证

2026-09-09：最终 `0005_internal_agent.sql` 在新专用 PostgreSQL 数据库执行成功，已有 `0000`–`0004` 未改动。Agent/设置单元 62 项、Agent 存储与页面操作及正文变更数据库 19 项、API 构建产物 4 项通过；API 类型检查与最终构建通过。独立审查发现的续租竞态及检查点正文读取已修复并复查，数据库级联删除失败已修复后完整重跑相关 19 项。未提交、未推送、未部署。
