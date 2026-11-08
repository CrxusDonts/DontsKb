# Java 内容读取与原子编辑

[CLI](cli.md) · [公开 OpenAPI](../packages/api-client/backend-openapi.yaml) · [正文契约](content-contracts.md)

唯一后端为 Java。所有业务 JSON 使用 opaque Bearer 与 {code,desc,data}，不恢复旧 changes/preview、idempotencyKey 或旧 JWT 协议。当前读取、精确块、编辑操作和告警类型以 BackendComponents 为准；CLI 用 schema edits 导出生成的语义操作 schema。

使用 docs read / blocks get 有界读取真实修订和稳定 blockId；修改前以 baseRevision 和稳定 operationId 准备计划，POST /api/v1/documents/{id}/edits/preview 只生成候选与 digest，POST /api/v1/documents/{id}/edits/commit 确认同一候选。内容、历史、资源引用和投影由后端事务提交；冲突不强行覆盖，未知结果核实原操作，不更换 ID 重发。

Java 权威内容为 {schemaVersion:4,editor:...}。本地 Tiptap 模型与传输封装分离，Markdown 只是交换视图；不能拿旧协议块数组、局部截断文本或 Markdown 替代完整原生内容。

命令与 prepared 文件绑定、人工确认、回执和失败恢复的实际用法见 CLI 专题。Agent 的正式文章修改复用同一内容边界，框架完成不等于业务提交，见 [Agent 运行](agent-runtime.md)。
