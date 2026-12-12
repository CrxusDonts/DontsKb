# 文档历史与检查点

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明文档不可变版本历史、手工检查点标记及历史恢复的接口与事务规则。公开契约见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml) 与 [公开契约](../contracts.md)。

文档每次成功创建、保存、移入回收站或从回收站恢复时，都会在同一数据库事务内追加一条不可变历史快照。

[文档持久化映射](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/document/DocumentMapper.java) 用 `INSERT … SELECT` 按账号、文档和修订号复制刚写入的标题、原生正文和更新时间。移入回收站的修订同样参与复制。只有恰好写入一条快照才能追加该版本的资源引用，否则整笔事务回滚。

## 接口与契约

- **`GET /api/v1/documents/{id}/versions?limit=20&cursor=...`**：返回 `ApiResponse<{items, nextCursor}>`，按真实修订号倒序分页（`limit` 范围 `1..100`）。`nextCursor` 为下一个尚未返回的正整数修订号，尾页显式返回 `null`；非法游标返回 400。
  - 列表项包含 `revision`、`title`、`savedAt`、`contentSchemaVersion`；存在手工检查点时附加 `checkpointedAt` 与 `summary`。`revision` 即真实历史标识，不伪造版本 UUID、actor 或变更原因。
- **`GET /api/v1/documents/{id}/versions/{revision}`**：返回该历史修订的原始标题与完整版本化正文（原生 `schemaVersion=4` 编辑器树）。
- **`POST /api/v1/documents/{id}/versions`**：请求体 `{baseRevision, summary?}`，将当前已保存修订标记为手工检查点，成功返回 201 与 `Location`。`summary` 最多 2000 码点，省略视为空。事务内先锁定归属活跃文档并核对修订，再由 [HistoryMapper](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/history/HistoryMapper.java) 给 `knowledge_document_versions` 中对应的行填写 `checkpoint_created_at` 和 `checkpoint_summary`；同一修订重复标记幂等返回首次记录，不覆盖原有说明。该操作不重复保存正文、不推进 `revision`，历史标题和正文保持不变。修订过期返回 409，外归属或回收站文档返回 404。
- **`POST /api/v1/documents/{id}/versions/{revision}/restore`**：请求体 `{baseRevision}`，将指定历史修订的标题与正文提交为新的当前修订，完整执行资源批量归属校验、正文 CAS、块/链接/资源投影及新历史追加。原历史快照永不改写，正文移除资源也不会删除历史引用或存储字节。

## 代码与验证入口

- 核心实现：[HistoryService](../../knowledge/src/main/java/com/donts/backend/knowledge/application/history/HistoryService.java)、[HistoryMapper](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/history/HistoryMapper.java)。
- 单元测试：[HistoryFlowTest](../../knowledge/src/test/java/com/donts/backend/knowledge/history/HistoryFlowTest.java)。
- 集成验收：[KnowledgeWorkflowIT](../../backend-app/src/test/java/com/donts/backend/integration/KnowledgeWorkflowIT.java) 覆盖真实检查点、游标分页、历史恢复与跨账号权限隔离。
