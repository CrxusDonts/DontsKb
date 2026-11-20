# 收集箱基础闭环

[文档导航](../README.md) · [收集接口片段](../contracts/capture-openapi.yaml)

`capture` 模块保存原始链接、摘录、想法和私有资源引用；收藏页面仍属于知识导航，二者独立。卡片只读来源和原文，用户可以修改自己的标题与备注。所有接口使用可信
Bearer 账号，统一 `{code,desc,data}` 响应，不返回 owner、对象键、签名地址或内部请求散列。

## 接口

| 接口                                       | 输入                                                                                     | 结果                                          |
|--------------------------------------------|------------------------------------------------------------------------------------------|-----------------------------------------------|
| `POST /api/v1/captures`                    | 必填 `clientOperationId,rawText`，可选 `source,sourceUrl,userTitle,note,assetIds,tags`   | 201，完整初始卡片及 Location                  |
| `GET /api/v1/captures/{id}`                | 本人卡片标识                                                                             | 200，完整材料、标签与关联页面摘要，回收可查   |
| `GET /api/v1/captures`                     | `organizationState,trashed,kind,source,tag,q,page,pageSize`                              | 200，`{items,total,page,pageSize}`            |
| `GET /api/v1/captures/tags`                | 无                                                                                       | 200，本人使用中标签与未回收卡片计数（上限200）|
| `GET /api/v1/captures/{id}/related-documents` | `limit`（1..5，缺省 3）                                                               | 200，站内确定性相关页面建议与同链接重复提示   |
| `PATCH /api/v1/captures/{id}`              | `baseRevision` 及至少一项 `userTitle,note,tags`                                          | 200，缺省保留，标题/备注 null 清空，标签整替  |
| `POST /api/v1/captures/{id}/trash`         | `baseRevision`                                                                    | 200，移入回收站                               |
| `POST /api/v1/captures/{id}/restore`       | `baseRevision`                                                                    | 200，从回收站恢复                             |
| `POST /api/v1/captures/{id}/archive`       | `baseRevision`                                                                    | 200，归档并记录原整理状态                     |
| `POST /api/v1/captures/{id}/unarchive`     | `baseRevision`                                                                    | 200，解除归档，恢复原整理状态                 |
| `PUT /api/v1/captures/{id}/document-links` | `baseRevision,documentIds`，0–50 个唯一 UUID                                      | 200，整集合替换，空数组解除全部               |

`source` 为 `web/cli/extension`，缺省 `web`。原文最多 20000 个 Unicode 码点，标题 300，备注 10000；拒绝 NUL 和孤立
surrogate。来源最多 4096 个 UTF16 单元，必须为无凭据、无原始空白或控制符的 HTTP(S) 地址；不访问该地址。原文恰好为安全 URL
时自动识别为链接，来源与非空原文组合为摘录，仅资源为 image，其他文字为 note。原文、来源及初始资源引用创建后不可替换。

每张卡片至多 20 个不重复私有资源，顺序保留。只通过 AssetApi 一次批量完整校验
owner，不读对象字节；无资源收集在附件功能关闭时仍可使用。引用与卡片同事务写入，owner 复合外键防止跨账号关系；回收和归档保留材料、资源和关联，不提供永久删除。

## 幂等、修订与状态

创建操作号按账号隔离。同一操作号及规范化输入返回第一次成功的完整初始回执，卡片后续编辑或回收不会改变原始回执；同一操作号用于不同输入返回
409 `operation_conflict`。必须保留操作号处理结果未知，不能用新号自动重试。正式材料、资源关系和冻结回执共同提交，任一步失败全部回滚。

标题、备注、生命周期和页面关联均检查 `baseRevision` 并由 SQL CAS 再次比较；陈旧请求返回 409 `revision_conflict`
。其他账号或不存在卡片统一 404；回收卡片不能编辑、归档或关联，必须先恢复。归档与回收相互独立；归档卡片恢复回收状态后仍为归档，解除归档才回到
`archivedFrom` 的原状态。

页面关联只对本次新增目标经 KnowledgeApi 验证完整归属与活动状态，并在事务内持有页面共享锁；已有关系受 owner
复合外键保护，目标回收后仍可保留或解除，不能新加已回收目标。不导入知识模块仓储或内部应用实现。关联不修改任何页面正文、修订和历史；卡片关联非空时置
organized，清空后置 pending。归档卡片需先解除归档。已关联页面回收后仍显示 trashed 摘要，整理状态保留；取消其他关联不能隐式丢弃该引用。

## 查询与搜索

列表页码从 1 开始，默认每页 20，范围 1–50，页码上限 1000000；总数与当前页使用同一数据库快照。默认只读未回收卡片，
`trashed=true` 只读回收站；整理状态、来源、类型和关键词同时过滤，按创建时刻与标识倒序。`q` 最多 200
码点，对标题、备注、原文、原始来源进行忽略大小写的字面子串匹配，百分号与下划线不作通配符。

全局搜索使用 CaptureSearchApi，按实际 owner 和未回收状态返回有界候选；归档材料仍可搜索。标题、备注、原文或来源站点分别为优先级
3、2、1，按 score 倒序、updatedAt 倒序、id 正序，与类型一起形成真正 keyset 边界；最多 101 条包含下一页探测。返回标题最多 300
码点、摘要 180 码点、来源移除 query/fragment，不暴露内部全文或存储参数。卡片详情始终保留原始来源。

整理预览确认、原生页面追加与批处理见[收集工作流](capture-workflows.md)。当前未实现网页元信息预览或 AI 处理，接口不返回虚假的
pending/ready 状态。

`CaptureFlowTest` 和 `CaptureHttpTest` 执行真实领域、业务和严格 MockMvc，仅替换外部存储、身份与公共 API；
`CaptureSearchFlowTest` 核对真实搜索适配与有界公开输出。`CaptureIT` 使用本次专用 PostgreSQL、Redis、S3 及正式
JAR，覆盖并发创建重放、原始回执、CAS/owner、字面分页、归档回收、私有资源、页面关联及注入失败后的事务回滚。真实执行结果由 root
统一记录，编译不冒充 integration 已通过。
