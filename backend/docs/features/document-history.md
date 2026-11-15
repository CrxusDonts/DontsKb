# 文档历史与检查点

[文档导航](../README.md) · [公开契约](../contracts.md)

正文每次成功创建、保存、回收或恢复都在同一事务追加不可变历史。`GET /api/v1/documents/{id}/versions?limit=20&cursor=...`
返回统一响应，data为 `{items,nextCursor}`；按真实修订倒序分页，limit为1..100，nextCursor是首个尚未返回的正整数修订，结束显式null。非法游标400。

列表项包含revision/title/savedAt/contentSchemaVersion；有手工检查点时额外包含checkpointedAt/summary。revision是实际历史标识，不生成虚构的版本UUID、actor、来源或原因。
`GET /versions/{revision}` 返回原始标题与完整版本化正文，原生v4保留完整编辑器树。

`POST /versions {baseRevision,summary?}`
将当前已经保存的快照标记为手工检查点，返回201及Location。说明最多2000码点，省略为空。数据库先锁定归属活动文档并核对修订，再插入独立的knowledge_document_checkpoints；同修订重复请求返回首次标记，原说明不被覆盖。它不保存相同正文、不增加revision、不改写历史快照。旧修订409，其他账号或回收文档404。

`POST /versions/{revision}/restore {baseRevision}`
将历史标题与正文提交为新的当前修订，继续执行资源批量校验、完整正文CAS、块/关系/资源投影和新历史。原快照永远不改写。资源移除不删除历史引用或存储字节。

相关实现：[HistoryService](../../knowledge/src/main/java/com/donts/backend/knowledge/application/history/HistoryService.java)、[HistoryMapper](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/history/HistoryMapper.java)
。Mockito场景见[HistoryFlowTest](../../knowledge/src/test/java/com/donts/backend/knowledge/history/HistoryFlowTest.java)
，真实检查点、分页和权限见[KnowledgeWorkflowIT](../../backend-app/src/test/java/com/donts/backend/integration/KnowledgeWorkflowIT.java)
。集成通过状态以当前报告为准。
