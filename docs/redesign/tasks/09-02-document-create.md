# 09-02 新建页面提案（DontsKb-server）

**工作树**：`/Users/donts/Desktop/DontsKb-server-unified`，分支 `agent-unified`。前置：09-01 已提交。

执行 [统一 Agent 计划](../../superpowers/plans/2026-11-10-unified-agent.md) 的**任务 2**，并读设计文档第 4 节。

## 要做的事

- `EditTools` 增加 `prepare_document_create(title, markdown)`，并把它加入 `AgentToolCatalog` 与 `HarnessFactory.agent` 的 ASK 规则。
- 校验：标题 1 到 200 字符，正文 1 到 20000 字符。正文按空行拆成段落，每段一个 `EditorNodeType.PARAGRAPH`。
- `operationId` 由服务端生成；父级和位置传 `null`，不接受模型指定。
- 提案 `kind` 为 `document_create`。复用现有提案的冻结、摘要、超限转存；预览阶段不调用 `KnowledgeEditApi.preview`，直接存标题和正文。
- 确认时调用 `KnowledgeApi.createDocument(owner, operationId, title, content, null, null)`。拒绝、重复确认、摘要不匹配沿用现有分支。
- 新迁移 V34：`agent_proposals_kind_check` 增加 `document_create`。同步 `openapi.yaml` 的提案类型枚举。

## 不要做的事

- 不在准备阶段写入知识库。
- 不改旧的 `document_edit` 流程。
- 不重启 8080，不合并，不推送。

## 验收

计划任务 2 列出的四条测试都有对应用例并通过。`./mvnw -pl agent -am test` 与 `./mvnw -pl backend-app -am test` 都通过。

交付报告写明：提案确认前后的数据库断言、幂等是怎么验证的。

**提交信息：** `feat(agent): 支持新建页面提案`
