# 知识与收集搜索

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明统一工作区跨模块检索（知识文档与收集卡片）的查询参数、排序合并与 `pg_trgm` 索引设计。公开契约见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml) 与 [公开契约](../contracts.md)。

`GET /api/v1/search?q=关键词&scope=all&limit=20` 通过可信 opaque Bearer 账号检索活跃知识文档及未回收的收集卡片。`scope` 支持 `documents`、`captures` 或 `all`。查询词中的 `%` 与 `_` 均按字面匹配，不作为 SQL 通配符；空值、纯空白、超过 200 码点、控制字符或孤立 surrogate 直接返回 400。

## 响应与排序分页

响应为 `ApiResponse<{items, nextCursor}>`，单条摘要片段最多 180 码点：

- 文档命中项包含 `type: "document"`、`documentId`、`title`、`snippet`、`matchedBy`、`score`、`updatedAt`，正文命中时附加可定位的 `sourceBlockId`；
- 收集命中项包含 `type: "capture"`、`captureId`、`kind`、`title`、`snippet`、`matchedBy`、`score`、`updatedAt` 及可选来源 URL（展示时剥离 query 与 fragment）。

内部 URL 与资源 ID 不参与正文关键词检索；收集来源站点主机名可被检索。匹配权重与排序规则如下：

- **文档权重**：标题 3、标签 2、正文 1。
- **收集权重**：标题/网页标题 3、追记/标签/AI 摘要/图片说明 2、原文/描述/网页正文/来源站点 1。
- **归并与游标**：两个模块统一按 `score DESC, updatedAt DESC, id ASC, type ASC` 排序；每个模块最多读取 `limit + 1` 条（`limit` 范围 `1..100`），在应用编排层合并截页。`nextCursor` 绑定可信账号、归一化筛选条件与上一页末尾排序边界，尾页显式返回 `null`；跨账号或变更筛选条件后复用旧游标返回 400，不使用 `offset` 拼接跨模块结果。

## 筛选边界

所有筛选条件均下推至实际查询：

- `tag`：完整标签名称，忽略大小写精确匹配。
- `rootDocumentId`：当前账号的活跃页面 ID，限定其完整活跃子树；不存在、已回收或归属他人返回 404。
- `updatedAfter`：ISO 8601 UTC 时间戳，严格筛选晚于该时刻更新的记录。
- `tag` 与 `rootDocumentId` 仅适用于知识文档；`scope=all` 携带这两个参数时排除收集项，`scope=captures` 携带时返回 400。
- 回收站文档与已回收收集均不返回；已归档收集继续参与检索。

## 投影、索引与模块隔离

- [ContentProjection](../../knowledge/src/main/java/com/donts/backend/knowledge/domain/reference/service/ContentProjection.java) 从原生正文提取可定位块文本与内部引用关系。[MybatisDocuments](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/document/MybatisDocuments.java) 在文档 `INSERT` 或 CAS 更新成功后，于同一数据库事务内替换块投影、链接、当前资源引用并追加历史，任一步失败整体回滚；大表格按 1,000 块分批写入以避开数据库参数上限。
- [GlobalSearchService](../../backend-app/src/main/java/com/donts/backend/application/search/GlobalSearchService.java) 位于 `backend-app` 应用编排层，仅组合知识库与收集模块的公开查询 API，不跨模块访问仓储或物理表。
- [SearchMapper](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/search/SearchMapper.java) 与 [CaptureSearchMapper](../../capture/src/main/java/com/donts/backend/capture/infrastructure/search/CaptureSearchMapper.java) 均按 `Locale.ROOT` 将关键词转小写并依次转义 `\`、`%`、`_` 构造 `pattern`，在 `WHERE` 与 lateral 过滤中使用 `lower(...) LIKE #{pattern} ESCAPE '\'`（评分与片段定位保留 `strpos`）。
- 知识库与收集模块所需的 `pg_trgm` 扩展及全部 `gin_trgm_ops` 索引均已统一内置于 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)：
  - 知识库索引：`knowledge_documents`（`lower(title)`、`lower(search_text)`，`WHERE trashed_at IS NULL`）、`knowledge_document_blocks`（`lower(text)`）与 `knowledge_tags`（`lower(name)`）；
  - 收集箱索引：`captures`（`lower(raw_text)`、`lower(COALESCE(title, ''))`、`lower(COALESCE(source_hostname, ''))`，`WHERE trashed_at IS NULL`）、`capture_snapshots`（`title`、`description`、`readable_markdown`）、`capture_enrichments`（`summary`、`image_caption`）、`capture_tags`（`name`）与 `capture_entries`（`body`）。

当前面向个人知识库规模，采用基于 `pg_trgm` 的字面子串检索，不引入外部搜索引擎或中文分词器。

## 验证入口

工作区全局搜索与独立文档搜索共用 `GET /api/v1/search`（按需传 `scope=documents`）。归并排序与游标校验见 [GlobalSearchFlowTest](../../backend-app/src/test/java/com/donts/backend/application/search/GlobalSearchFlowTest.java)，真实 PostgreSQL 查询、块定位、筛选与事务回滚见 [KnowledgeWorkflowIT](../../backend-app/src/test/java/com/donts/backend/integration/KnowledgeWorkflowIT.java)。
