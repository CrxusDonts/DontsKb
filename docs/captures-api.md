# 收集卡片 API

[文档导航](README.md) · [生成的 OpenAPI](../packages/api-client/openapi.json)

收集卡片保存原始输入、来源、用户标题、备注和附件引用，独立于正式页面。所有接口使用访问 JWT 的 Bearer 授权，并按当前用户及工作区隔离。link 创建会原子地保存待处理预览任务，应用启动后异步获取 HTML 并生成预览。`pending` 表示卡片已保存、预览尚未完成；`unavailable` 只表示预览不可用，不表示收藏失败，原始输入和来源链接仍然保留。

| 接口 | 行为 |
| --- | --- |
| `POST /api/v1/captures` | 创建为 201，相同操作重放为 200 |
| `GET /api/v1/captures` | 按创建时间和 ID 降序分页 |
| `GET /api/v1/captures/:id` | 返回完整输入、预览元数据、附件 ID 和修订 |
| `PATCH /api/v1/captures/:id` | 使用 `baseRevision` 修改 `userTitle` 或 `note` |
| `POST /api/v1/captures/:id/trash` | 使用 `baseRevision` 放入回收站 |
| `POST /api/v1/captures/:id/restore` | 使用 `baseRevision` 恢复 |

创建必填 `clientOperationId`（UUID）、`rawText`、`source`（`web`、`cli` 或 `extension`）；可选 `sourceUrl`、`userTitle`、`note`、`assetIds` 和 `browserPreview: { title?, description?, siteName? }`。至少提供非空正文、来源 URL 或附件。独立 HTTP(S) URL 分类为 link；带来源 URL 的文字分类为 quote；只有附件的输入分类为 image；其他输入为 note。

长度按 Unicode 码点验证：`rawText` 最多 20,000，`note` 10,000，`userTitle` 和预览标题 300，预览描述 2,000，站点名称 200，URL 4,096。最多 20 个附件 ID，必须属于当前工作区且处于 active 状态。URL 必须为 HTTP(S)，不能含凭据。未知字段和 NUL 字符被拒绝。原始文字原样保留；标题、备注及浏览器预览文字去除两端空白，空字符串保存为 null。

创建回执为 `{ captureId, revision, previewStatus, duplicateUrl, webPath }`。初始 `revision=1`，link 为 `pending`，其他类型为 `ready`，`webPath=/captures/{captureId}`。`duplicateUrl` 在创建事务中判断：相同用户和工作区内是否存在来源 URL 完全相同的正常卡片；它仅作提示，同 URL 仍可再次收藏。

规范化请求按固定字段顺序计算 SHA-256，附件 ID 去重并排序；省略的可选字段采用固定空值。同一工作区、用户和 `clientOperationId` 的相同请求始终返回数据库保存的原始创建回执，包括后续已编辑、回收或预览状态改变的卡片。不同内容复用操作 ID 返回 409 `CAPTURE_OPERATION_CONFLICT`。修改、回收与恢复的回执反映新修订和当前预览状态，同时保留创建时的重复 URL 提示。

列表支持 `organizationState`（`pending` / `organized` / `archived`，省略时不限制整理状态）、`trashed`（默认 false）、`unorganized`（默认 false）、`kind`、`source`、`query`、`cursor`、`limit`（默认 20，最大 50）。`query` 最多 200 码点，仅去除两端空白，保留原始中文标点和 Unicode 字符，对标题、预览标题、备注及原始文字做不区分大小写的字面子串匹配；这不是正式全局搜索接口。返回 `{ items, nextCursor }`，游标绑定用户、工作区及全部筛选条件，修改筛选后须从第一页开始，否则返回 400。详情和列表均不公开请求散列或保存的内部回执。

列表和详情每张卡片返回 `organization`：`linkedDocumentCount` 为当前 active 关联页面数，`generatedDocumentCount` 为这些 active 关联中有匹配成功整理回执的页面数，`trashedDocumentCount` 为已回收但仍保留关联的页面数。生成计数匹配当前卡片、工作区、所有者及文档 ID 的持久化成功回执；手工关联不能推断为已生成。Web 直接使用这些计数，不逐张请求详情补状态。`documentLinks` 仍在详情和关联接口返回，保留 active/trashed 摘要语义。

`unorganized=true` 在服务端对全部符合其他条件的卡片筛选无 active 关联的项，再按原游标分页。此兼容条件按当前关联数量计算。流水线界面使用显式 `organizationState`；页面被回收不会撤销已完成的整理状态，界面仍展示回收结果，解绑不删除页面。列表、计数和筛选保留当前所有者/工作区、卡片回收站与关键词范围。预览元数据补齐状态与整理状态独立。

修改至少传入标题或备注，可用 null 清空。所有变更使用 SQL CAS：仅当前修订匹配时写入并加一；过期修订返回 409 `CAPTURE_REVISION_CONFLICT`。回收和恢复保留附件关系及预览任务，不删除内容。未知或他人卡片均返回 404 `CAPTURE_NOT_FOUND`；附件不可用返回 404 `ASSET_NOT_FOUND`；无会话返回 401。错误采用 `application/problem+json`。


## 异步链接预览

预览任务每批最多领取 5 个，以 60 秒租约和 `FOR UPDATE SKIP LOCKED` 支持并发领取与进程重启恢复。结果回写同时校验任务来源版本、租约所有者、领取次数与到期时间；过期或旧 worker 的结果被忽略。网络和 5xx 错误在 1 分钟、5 分钟、30 分钟后最多重试三次；4xx、非 HTML、超限、受阻地址、过多重定向和解析失败直接结束为 `unavailable`。关闭应用会停止领取、取消网络请求并等待当前批次结束，未完成的租约可由下一进程回收。

第一版来源不可编辑，任务的 `sourceRevision` 固定为 1，独立于标题、备注、回收和恢复递增的卡片 `revision`。生成预览只修改预览列，保留用户标题、备注、原始文字、来源 URL、编辑版本与编辑时间。如果 runner 领取或完成任务时发现卡片已回收，该任务以 `capture_trashed` 终止，恢复后保留 `unavailable`，不自动重新抓取；原始来源仍可打开。已经完成的预览不因普通回收而被清除。

获取仅支持 HTTP/HTTPS。每次重定向重新解析并验证全部 DNS 地址，拒绝私网、环回、链路本地、未指定、组播与其他特殊用途地址；连接固定在已验证地址并保留原 hostname 与 HTTPS SNI。请求不发送 Cookie、Authorization 或 Referer。最多 5 次重定向、HTML 最多 2 MiB、连接含 TLS 握手最多 3 秒、所有跳转及 DNS/正文读取合计最多 15 秒。请求只接受 identity 编码，服务器仍返回压缩内容时预览不可用，不执行脚本或无头浏览器。预览依赖固定 metascraper 5.56.2，以 JavaScript fallback 运行并禁用可选 re2 原生构建。

元数据按 Open Graph → Twitter Card → JSON-LD → HTML title/meta description 回退。标题、描述和站点名清除控制字符并分别限制为 300、2,000、200 个 Unicode 码点。解析器会返回候选图片和 canonical URL，但当前阶段不下载图片、不保存远端图片 URL、不替换用户来源 URL；图片资产处理属于后续能力。日志只使用稳定错误码，不输出原始错误或完整来源 URL。

## 统一搜索

`GET /api/v1/search?q=关键词&scope=all` 在同一次查询中检索页面和未回收卡片。`scope` 支持 `documents|captures|all`；省略时保留旧客户端的 `documents` 行为，Web 搜索和 CLI 显式默认 `all`。空关键词 API 返回空页，Web 继续展示最近访问的页面。

结果通过 `type: document|capture` 区分；页面保留 `documentId/sourceBlockId`，卡片提供 `captureId/kind/sourceUrl` 并打开 `/captures/:captureId`。卡片搜索用户标题、预览标题、备注、原始文字和来源 hostname；查询与字段双边 NFKC 归一化并忽略大小写。卡片摘要和显示标题中的 HTTP(S) URL 去掉 query、fragment 和用户凭据，详情仍保留原始来源。

排序为相关度降序、更新时间降序、类型升序、ID 升序。游标包含结果类型与 ID，并绑定工作区、关键词、scope 及筛选；更换范围须重新查询第一页。升级前的旧游标应丢弃并重新查询。标签与页面子树仅适用于页面，使用它们时卡片不参与结果；更新时间同时约束两类结果。文本直接查询原有字段；hostname 使用可重建的内部投影，不另建搜索服务、不重写来源，普通卡片列表仍维持字面子串搜索语义。


### hostname 投影升级与恢复

`0011_capture_source_hostname` 增量迁移增加 nullable `captures.source_hostname` 与缺失投影的工作区部分索引。新卡片在原来的创建事务内用 WHATWG URL 解析来源并写入 hostname，`sourceUrl`、`rawText`、请求散列及回执仍保留原有语义。无双斜杠、单斜杠、反斜杠、大写协议、IDN 和百分号编码 host 都由同一个解析函数处理；显示标题/摘要同样从完整来源解析 origin/path 后再截断，不把 query/hash/userinfo 的尾部带入显示。

老卡片在工作区第一次混合/卡片搜索前完成应用层回填：每批最多 100 行并锁定目标行，单批事务提交，只修改派生列；不改变 revision、updatedAt 或用户内容。失败时当前批回滚、搜索报错而非返回缺失 hostname 的结果，已完成批次可保留，下一次搜索继续。无来源行保持 NULL；有来源且 NULL 表示待回填；无法解析的旧来源记为空串作为终态，仍可按文本检索。投影不经公开 DTO 输出。旧版应用若仍写入 NULL，新版搜索会在执行查询前补齐。

投影可以在受控数据操作中把选定工作区的 `source_hostname` 置 NULL 后重建（无来源行除外）。这是派生数据修复，仍应遵循数据库操作的备份要求；无需修改原始来源或幂等记录。回滚应用可保留新增列/索引，旧版会忽略它们；不要重写已有迁移。大规模旧数据的首次搜索可能有额外回填延迟，若规模增长，可复用同一批处理在维护窗口预热。

## 自动正文提取与 AI 处理

公开创建请求由服务端绑定当前认证 session ID，与卡片同事务写入 `capture_enrichments`。session ID 不由客户端提供，也不包含访问 JWT。保存回执格式不变，不等待外部服务；同操作重放返回原回执且不重复排队。旧卡片不自动批量入队。

列表和卡片详情新增 `enrichment: { status, title, summary, errorCode } | null`，不包含网页正文、建议全文、内部 session/lease 或模型凭据。`displayTitle` 优先级是用户标题、AI 标题、元信息标题、原始首行、来源 URL。AI 更新不增加卡片 `revision` 或 `updatedAt`，避免与标题/备注编辑产生无意义冲突。

| 接口 | 契约 |
| --- | --- |
| `GET /api/v1/captures/:id/enrichment` | 返回 `{ enrichment }`；尚未入队为 null；存在时含 body/result/updatedAt |
| `POST /api/v1/captures/:id/enrichment/retry` | 严格请求 `{ clientOperationId: UUID }`；当前会话入队，返回当前处理记录 |

`status` 是 `pending`、`extracting`、`summarizing`、`ready`、`unavailable`、`skipped`，与 `organizationState` 无关。仅处理成功且取得本任务有效 JSON draft 才是 ready。`body` 为 `{ text, url, fetchedAt, provider: "tavily", truncated } | null`，正文最多 40,000 字符。`result` 为 `{ title, summary, suggestions, limitations } | null`；标题 300、摘要 2,000、建议 1–5 条且每条 500、限制 1,000 字符。正文截断必须附限制说明。

仅 unavailable 或未入队可发起新重试；相同当前操作号幂等返回，处理中/已完成/已跳过的新操作返回 409。失败保留已经提取的正文；用户重试中断/失败 Agent 时复用原 Task。旧 worker 必须同时匹配处理操作号、租约所有者、租约到期时间及正常卡片，过期或已回收卡片不能接收结果。权限沿用工作区成员及卡片所有者；跨账号读取/重试返回 404。

常见错误码：`network_unconfigured`、`extraction_failed`、`session_revoked`、`interrupted`、`agent_failed`、`missing_result`、`incomplete_result`、`invalid_result`、`agent_unavailable`、`capture_trashed`；图片仅附件为 `skipped/image_unsupported`。回收中的处理任务停止 Agent 后转为 `unavailable/capture_trashed`，不写入 AI 结果，恢复后可重试。网络未配置时不使用搜索片段替代正文。数据库写入成功不会因这些处理错误变成保存失败。

## 关联与整理为页面

| 接口 | 契约 |
| --- | --- |
| `POST /api/v1/captures/:id/document-links` | `documentIds` 至多 50 个；同工作区正常页面整批校验并幂等关联 |
| `DELETE /api/v1/captures/:id/document-links/:documentId` | 只移除关系，可解除已回收页面关系 |
| `POST /api/v1/captures/:id/document-preview` | `baseRevision`、可选 title/parentId；返回冻结正文、来源、digest 和服务端 operation ID |
| `POST /api/v1/captures/:id/create-document` | 提交原 preview 字段、digest 与 operation ID；同事务创建页面及关系，重复请求返回原回执 |

详情返回关联页面摘要与 active/trashed 状态。link/unlink 不改任何页面正文；关系实际改变时递增 capture revision。关联将卡片置为 organized，移除最后一个正常关联后回到 pending；重复关联或重复解绑不产生额外修订。归档卡片先恢复再进行关联或生成。整理成功递增一次。整理预览正文由共享 Markdown codec 从字面原文及明确附件块生成，正文最大 250,000 字符以容纳转义膨胀，原始输入配额不变。提交拒绝改动 preview、过期、修订冲突、失效附件或不属于当前工作区的目标；失败回滚整个页面/投影/历史/关联事务。

未提交 preview 30 天失效；新建 preview 时按当前 actor/workspace 清理至多 50 条过期且 receipt 为空的行，已提交回执长期保留。未知结果必须原 preview 重试；内容后续被编辑或回收不改变已提交请求的原始回执。


## 整理流水线与批量操作

卡片始终返回 `organizationState` 与 `archivedFrom`。新卡片是 pending；关联或生成进入 organized；archive 从 pending/organized 进入 archived 并保存原状态；restore 回到 archivedFrom 后清空它。整理状态、预览状态和回收站独立。0017 增量迁移按已有正常关联回填 organized，并回填生成关系的来源；保留原始材料、历史与回执。

| 接口 | 请求与结果 |
| --- | --- |
| `POST /api/v1/captures/batch` | `{ clientOperationId, items: [{ id, baseRevision }], action: 'archive' \| 'restore' \| 'link', documentId? }`；link 必须提供目标，其他动作不接受目标 |
| `POST /api/v1/captures/merge-preview` | `{ clientOperationId, items, title, parentId }`，返回冻结的相同字段及 markdown/digest |
| `POST /api/v1/captures/merge-confirm` | `{ clientOperationId, digest }`；仅确认持久化的预览，返回 documentId/webPath 及各卡片的新修订与状态 |

items 保留用户排列顺序，1–50 项、不允许重复 ID，修订须在 1–2147483646。批量校验当前用户、工作区、修订、整理状态与正常目标，任一失败则整批回滚。目标链接不改页面正文；合并只创建一个页面，所有卡片关联它并进入 organized。正文、附件/搜索/链接投影、初始不可变版本、卡片关系/状态和成功回执同事务提交。

批量操作的相同 ID 与相同请求恢复原回执，不同请求复用 ID 返回 409。合并预览是服务端冻结的权威载荷，确认不能替换标题、位置、顺序或正文；调整需新预览。未提交预览 30 天失效，已提交回执长期保留。确认结果未知时保留并重试同一 ID/digest；成功后页面或卡片被修改不改变回执。

## AI 整理建议

| 接口 | 行为 |
| --- | --- |
| `POST /api/v1/captures/organization-suggestions` | `{ clientOperationId }` 引用已冻结的合并预览，启动现有 Agent 会话/任务，返回 conversationId/runId/status/markdown |
| `GET /api/v1/captures/organization-suggestions/:id` | 读取绑定任务的状态；完成后返回该任务的 draft 产物，其他任务的草稿不会被采用 |
| `POST /api/v1/captures/organization-suggestions/:id/adopt` | 从已完成任务的草稿生成新合并预览；相同草稿的采用重试得到相同预览 ID |
| `POST /api/v1/captures/organization-suggestions/:id/cancel` | 停止绑定的 Agent 运行，保留已有任务记录 |

AI 复用 Pi Harness、模型设置、持久任务及 `save_task_artifact`，建议阶段没有页面或卡片整理写入。材料按服务器冻结快照提供，限制为 13,000 UTF-16 单元以适配现有 16,000 消息契约；过长时明确要求减少选择，原文合并仍采用页面上限。仅完成且存在本任务 draft 时可采用；采用后的预览追加所有原始资料，再通过同一 merge-confirm 事务写入。任务失败、停止或未产出草稿可在界面重试，不能将模型结束当成整理成功。
