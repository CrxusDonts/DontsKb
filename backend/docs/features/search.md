# 知识与收集搜索

[文档导航](../README.md) · [公开契约](../contracts.md)

`GET /api/v1/search?q=关键词&scope=all&limit=20` 通过可信 Bearer 账号搜索文档及未回收的收集内容。`scope` 为 `documents`、
`captures` 或 `all`。百分号和下划线均按字面匹配，不扩展为 SQL 通配符；空值、空白、超过200码点、控制字符及孤立 surrogate 拒绝。

返回 `ApiResponse<{items,nextCursor}>`。文档项包含 `type:document`
、documentId/title/snippet/matchedBy/score/updatedAt，以及正文实际命中时的 sourceBlockId；收集项包含 `type:capture`
、captureId/kind/title/snippet/matchedBy/score/updatedAt
和可选来源URL。片段最多180码点。内部URL或资源标识不作为正文关键词；收集来源站点可检索，展示URL去掉query/fragment。

文档优先级为标题3、标签2、正文1；收集优先级为标题/网页标题3、追记/标签/AI摘要/图片说明2、原文/描述/网页正文/来源站点1。两个模块统一按score倒序、updatedAt倒序、真实id正序、type正序，每个模块最多读取limit+1，再合并截页。limit为1..100。nextCursor绑定可信账号和归一化筛选，包含上条排序边界；结束显式null。不同账号或改变查询后复用游标为400，不使用offset拼接跨业务结果。

筛选均真实进入查询：

- `tag` 为完整标签名称，忽略大小写。
- `rootDocumentId` 为归属活动页面，包含其完整活动子树，外来或不存在404。
- `updatedAfter` 为ISO8601 UTC时刻，严格筛选之后更新的结果。
- tag和子树只属于文档；all带它们时排除收集项，captures带它们为400。
- 回收文档和收集材料不返回；归档收集仍可检索。

[ContentProjection](../../knowledge/src/main/java/com/donts/backend/knowledge/domain/reference/service/ContentProjection.java)
从实际正文生成可定位块和内部关系。[MybatisDocuments](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/document/MybatisDocuments.java)
在正文INSERT/CAS成功后，同一事务替换块和链接、当前资源及历史。CAS或任何投影写入失败整体回滚。大表格按1000块批量写入，避免数据库参数上限。

[GlobalSearchService](../../backend-app/src/main/java/com/donts/backend/application/search/GlobalSearchService.java) 位于
backend-app 的 application.search，HTTP入口在
http.search；只组合知识与收集的公开查询API，不导入其他模块仓储或执行跨模块SQL。[SearchMapper](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/search/SearchMapper.java)
与 [CaptureSearchMapper](../../capture/src/main/java/com/donts/backend/capture/infrastructure/search/CaptureSearchMapper.java)
均先按 `Locale.ROOT` 转小写并依次转义 `\`、`%`、`_` 构造 `pattern`，在 `WHERE` 与 lateral 过滤中使用 `lower(...) LIKE #{pattern} ESCAPE '\'`（仅评分与片段偏移保留 `strpos`），知识库部分由 `V1__initial_schema.sql` 启用 `pg_trgm` 并为 `knowledge_documents`（`lower(title)`、`lower(search_text)`，`WHERE trashed_at IS NULL`）、`knowledge_document_blocks`（`lower(text)`）、`knowledge_tags`（`lower((name)::text)`）建立 `gin_trgm_ops` 索引；收集引擎 v2 由 `V12__capture_engine_v2.sql` 为 `captures`（`lower(raw_text)`、`lower(COALESCE(title, ''))`、`lower(COALESCE(source_hostname, ''))`，`WHERE trashed_at IS NULL`）、`capture_snapshots`（`title`/`description`/`readable_markdown`）、`capture_enrichments`（`summary`/`image_caption`）、`capture_tags`（`name`）与 `capture_entries`（`body`）建立匹配的 `gin_trgm_ops` 索引。当前个人规模仍基于字面子串过滤，没有中文分词或高容量性能验收声明。

保留的 `GET /api/v1/documents/search?q=...&limit=50`
是仅返回有界文档摘要的基础查询；完整工作区使用上述统一入口。功能回归见[合并与游标测试](../../backend-app/src/test/java/com/donts/backend/application/search/GlobalSearchFlowTest.java)
，真实SQL/HTTP、块定位、筛选和回滚见[知识流程集成场景](../../backend-app/src/test/java/com/donts/backend/integration/KnowledgeWorkflowIT.java)
。是否通过以当次执行报告为准。
