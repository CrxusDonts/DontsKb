# 新建页面提案验收（任务 09-02）

日期：2026-11-10。工作树：`DontsKb-server-unified`，分支：`agent-unified`。
范围为[任务 09-02](../redesign/tasks/09-02-document-create.md)，仅执行统一 Agent 计划任务2。

## 实现结果

通用 Agent 增加 `prepare_document_create(title, markdown)`，工具目录、ASK 权限、事件分派与正式回执恢复同时接入。
历史编辑任务仍只有原读取/编辑工具，保留原修订检查、编辑预览、提交与回执分支。
标题1到200个 Unicode 码点，正文1到20000个码点；拒绝空白、不可保存的标题、模型指定的操作ID/父级/位置及其他额外参数。
标题首尾空白按保存规则归一化，正文逐行识别空行并构造具体 `ParagraphNode`；单换行、首尾段内空白及 Markdown 符号保留。

提案冻结标题、纯文本正文和服务端稳定操作 UUID，不调用 `KnowledgeEditApi.preview`，不提前创建页面。
操作ID由任务、目标修订和工具调用ID生成，段落ID由该操作和段落顺序生成；相同调用重试的冻结输入保持相同。
复用原冻结/摘要/数量预算、16KiB超限转存、摘要检查、拒绝、过期与重复确认路径。
确认才调用 `KnowledgeApi.createDocument(owner, operationId, title, content, null, null)`，复用页面、导航、初始历史与创建幂等事务。
V34追加 `document_create` 约束，OpenAPI同步提案与回执枚举及目标标识语义。

## 数据库与幂等断言

`UnifiedAgentIT` 使用本次 Testcontainers PostgreSQL 17.6、Redis 7.4.2、SeaweedFS 4.52和随机回环端口的真实JAR。
模型是本次回环脚本夹具，无真实模型密钥；数据库和HTTP请求均真实执行。

| 阶段 | 实际断言 |
| --- | --- |
| 工具准备完成 | HTTP快照为 `waiting_confirmation`，提案类型为 `document_create`；从 `agent_proposals.body` 读取服务端operationId；按可信owner及标题查询 `knowledge_documents`，计数为0 |
| 预览 | 实际HTTP详情中的标题、完整纯文本与输入一致，包含两个段落及单换行/Markdown字面字符 |
| 错误摘要 | 确认/拒绝均返回409；文档计数仍为0 |
| 确认成功 | 回执为 `applied/document_create`；文档计数为1；实际文档HTTP读取验证标题、两个 `paragraph` 及各段精确文本 |
| 重放确认 | 同一客户端确认operationId再次请求，及另一确认operationId请求同一已应用提案，均返回相同正式回执；文档计数仍为1 |
| 重放创建操作 | 将服务端生成的同一创建operationId和已确认标题/正文再次提交公开创建HTTP入口，返回原文档ID；`knowledge_document_creations` 按owner/operationId计数恰为1 |
| 确认后恢复 | 等待任务真正变为 `completed`，证明框架通过正式回执恢复且没有重放创建 |
| 拒绝 | 独立账号场景返回 `rejected`，数据库中该owner的目标文档计数仍为0 |

因此，确认请求的幂等和知识创建入口的operationId幂等分别有实际HTTP与数据库证据。
以上测试同时保留原统一文本回答、收集确认恢复和迁移验证。
输入拒绝的快速测试在调用审批前验证空标题、空正文、超长标题/正文及模型额外参数，不把Mockito结果称为数据库证明。

## 最终验证

使用 Java 25.0.3 与仓库 Maven Wrapper：

| 实际命令 | 结果 |
| --- | --- |
| `./mvnw -pl agent -am test` | 410项，0失败/错误/跳过 |
| `./mvnw -pl backend-app -am test` | 554项，0失败/错误/跳过 |
| `./mvnw -pl backend-app -am verify -Pintegration -Dit.test=UnifiedAgentIT -Dfailsafe.failIfNoSpecifiedTests=false` | 快速回归及5项真实JAR HTTP/数据库/迁移验收通过，0失败/错误/跳过 |
| `./mvnw -pl agent,backend-app spotless:apply` | 格式整理完成 |
| `python3 scripts/check_docs.py` | 本地链接检查通过 |
| `git diff --check` | 通过 |

`DocumentCreateProposalTest` 的5项测试覆盖输入边界、超限转存和稳定操作、标题规范化/不可保存输入、19000个连续换行，以及JSON冻结往返后的段落/身份/Unicode上限。
`UnifiedHarnessTest` 验证目录增加到11个工具、4个写入工具均暂停在ASK、读取直行和历史边界不扩权。

## 审查修复与裁定

独立只读审查发现四个 Important，无 Critical/Minor 或暂不判断事项；全部在本次修复：

- 连续空行在原分段正则中触发 `StackOverflowError`；19000换行测试先失败，改为逐行聚合后通过。
- 原标题可准备但无法正式保存；规范化和控制字符/无效Unicode测试先失败，准备阶段校验后通过。
- 原全局 `strip()` 删除段内首尾空白；精确字符串测试先失败，保留非空行全部文本后通过。
- 回执恢复白名单遗漏新工具；首轮真实HTTP的确认后任务为 `blocked`，补入白名单后5项验收全部通过。

裁定：`ContentEditPlan` 面向已有正修订的编辑，新建使用独立 `CreateProposalContent(operationId,title,markdown)` 冻结输入并确定性构造原生树，避免伪造原文与基准修订。
代价是内部DTO不同于设计第4节的计划命名，公开工具、预览与创建语义保持要求。
提案 `targetId` 暂存创建操作UUID，`baseRevision=0`；实际页面ID来自确认回执，契约已说明。
技能任务脚本无法识别计划中的中文任务标题，按任务文件手动维护执行记录，与任务1处理一致；不影响功能。

只创建并清理本次测试资源，没有重启8080、操作日常数据库/容器、合并或推送。
未执行真实模型、前端适配或生产迁移；这些属于后续独立验收。
