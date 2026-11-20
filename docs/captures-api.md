# Java 收集卡片 API

[文档导航](README.md) · [唯一 OpenAPI](../packages/api-client/backend-openapi.yaml) · [收集箱](capture-cards.md)

所有业务 JSON 使用 opaque Bearer 与 {code,desc,data}，服务端按 owner 和设备会话校验。请求、响应、HTTP 方法与约束由生成 BackendComponents 固定，不再保留旧 CaptureDto、JWT 或旧 AI 富化/建议协议。

主要流程为：创建/读取卡片与分页目录（支持 `tag` 精确筛选与 `GET /api/v1/captures/tags` 标签计数），按 baseRevision 修改用户标题、备注与标签，归档/恢复/软删除，维护本人页面关联，以及 `GET /api/v1/captures/{id}/related-documents` 读取确定性相关页面建议与同链接重复提示；多条整理采用冻结选择→预览→确认，公开 API 类型和 Java SDK 对应方法见协议镜像。保存返回的真实 id、revision 和预览状态用于后续请求；本地未知写入保留同一 operationId 与原输入重试，不靠重新生成 ID 掩盖结果。

链接创建会产生受控预览任务，pending/ready/unavailable 只描述预览；unavailable 不撤销原始收集。显式重试先核对当前卡片版本，后台抓取不访问私网或携带用户 Cookie。原始字节、URL、备注与上传资产不会被自动 AI 覆盖。

低风险 Agent 文字收集授权、不可变提案及操作回执属于新的 Java Agent 模块，与普通手工整理 API 分开检查，见 [Agent 协议](agent-runtime.md)。旧建议采纳/停止端点已移除，不提供自动回退。
