# 收集整理、原生追加与批处理

[文档导航](../README.md) · [收集基础](captures.md) · [接口片段](../contracts/capture-workflow-openapi.yaml)

收集整理保留原始卡片；用户先预览冻结的正式正文，再显式确认。单张和多张使用同一条流程，材料顺序由请求 `items`
决定。不调用模型、抓取来源或解析用户原文中的 Markdown/HTML 指令；文字按字面保留，换行构造成原生 hardBreak。

## 预览与确认

| 接口                                                   | 请求与结果                                                                                                                                                                         |
|--------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `POST /api/v1/captures/document-previews`              | `clientOperationId,items:[{id,baseRevision}],mode` 及对应模式字段；返回冻结 `{id,mode,title,parentId,position,targetDocumentId,targetBaseRevision,items,content,digest,expiresAt}` |
| `GET /api/v1/captures/document-previews/{id}`          | 只读取本人已冻结预览，不重算当前材料                                                                                                                                               |
| `POST /api/v1/captures/document-previews/{id}/confirm` | 仅 `{digest}`；返回 `{documentId,revision,items:[{id,revision,organizationState,trashedAt}]}`                                                                                      |

所有成功为 HTTP 200，统一 ApiResponse；其他账号或未知预览统一 404，身份始终来自服务端会话。`items` 为 1–50
张有序、唯一的卡片及其当前修订。回收或归档卡片需先恢复；失败不会整理任何卡片。预览包含最终完整原生正文 v4，元数据来自当前
owner 的真实 AssetApi；图片仅将已支持的图片类型构造成 assetImage，其他资源为 attachment。至多 100
个唯一资源，文字／节点／深度继续服从完整原生正文预算，超限拒绝而非截断。

`mode` 缺省为 `create`：要求非空 `title`，最多 200 码点；可选 `parentId` 和 `position`，分别缺省根与末尾。不能提供追加目标字段。

`mode:append`：必填 `targetDocumentId,targetBaseRevision`，不能提供 title、parentId 或 position，显式 null
也拒绝。目标必须为本人活动页面，正文统一为当前原生模型；不存在原型版本目标的业务分支。目标原标题、已有原生树、blockId、marks 与
attrs 原样保留，只在根块集合末尾追加新生成的材料块。原始卡片的标题、原文、备注、资源和来源仍独立保存。

同操作号及相同规范化意图返回最初预览，块身份和摘要保持稳定；操作号复用于不同意图返回 409 operation_conflict。预览从生成时刻起有效
30 分钟，过期未确认返回 400；GET 仍可显示过期预览以说明状态。调整材料、顺序、模式或位置必须创建新操作号与预览。

确认只能提交服务器冻结的摘要，不能替换正文、标题、顺序或位置。确认时检查所有卡片修订与状态；追加还检查目标修订，并复用知识模块真实保存
CAS。材料或目标变化整批 409，缺失或不可用的私有资源返回 404；依赖关闭或失败按既有错误规范返回。新建复用知识模块的幂等创建、导航、资源校验和初始历史。

页面创建或追加、全部卡片修订与关联、成功回执处于同一数据库事务。任一步失败全部回滚，包括已经生成的正文、搜索／关系／资源投影和历史。确认成功把全部卡片关联到该页面并置
organized，不删除原材料。成功回执独立存储且不随预览过期；相同确认重试先返回原始回执，不再检查之后已变化的页面和卡片，不重复新建或追加。

## 批量操作

`POST /api/v1/captures/batch` 接收 `{clientOperationId,items,action,documentIds?}`，`items` 同为 1–50 张有序唯一卡片和当前修订。动作支持
archive、unarchive、trash、restore、link。只有 link 必填 1–50 个唯一 documentIds，其他动作不能提供该字段，包括 null。

link 向每张卡片添加所选目标并保留旧关联，最终每张至多 50
个关联。只校验至少对一张卡片新增的目标是本人活动页面；已经关联且后来回收的页面可以保留，不要求前端静默删除旧关联。若某目标对其中另一张卡片属于新增且已回收，整批
404。每张状态仍服从单篇规则，归档与回收相互独立。

所有卡片的 owner、修订、状态与容量校验成功后才执行第一条写入；任何后续 CAS、引用或回执写入失败也回滚整批。成功返回
`{clientOperationId,action,items:[{id,revision,organizationState,trashedAt}]}`。同操作同输入重放原回执，异输入
409，不能在结果未知时换新操作号自动重复。

当前 [V1 基线](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 包含私有预览与独立成功回执表（原 V15 切片），owner 与页面复合外键维持隔离；整理不改写旧正文或原始材料。整理流程不负责预览清理或AI建议，也不在预览/确认事务内抓取远程网页；普通网页元信息由[独立预览worker](capture-url-preview.md)
处理。整个非Agent基本链路的本地结果见[验收记录](../verification/2026-11-07-java-migration.md)。

`CaptureWorkflowFlowTest` 使用真实冻结、正文构造、append 保留、过期、CAS、批处理与重放规则，只替换外部数据库和模块公共 API；
`CaptureWorkflowHttpTest` 使用严格共享 JSON 与真实 MockMvc，验证模式、路由、响应和禁止字段。`CaptureWorkflowIT` 面向专用
PostgreSQL、Redis、S3 和正式 JAR，核对私有资源、真实新建／追加、后续变化后的重放、批处理全成全败、旧关联保留、注入回执失败后的跨模块事务回滚及过期
HTTP 400。编译和 Mock 回归不冒充这些实际 integration 已通过。
