# 文档附件关联

[文档导航](../README.md) · [私有附件](assets.md) · [回收站](trash.md)

本功能把已经上传的私有附件绑定到知识文档，形成文档附件列表。附件上传与原始字节下载继续使用独立 `asset` 模块；关联不写入正文，不改变文档
`revision`、`updatedAt` 或历史。手工关联不修改正文资源块，正文引用与历史保护见[正文资源](content-assets.md)、图片渲染、永久删除或垃圾回收。

## HTTP 契约

所有接口需要 Bearer 会话，以服务端身份校验当前活动文档与附件归属。成功均为 HTTP 200，返回统一
`{code:"success",desc:"成功",data:...}`。

| 方法与路径                                            | 输入                                                                    | data                                              |
|-------------------------------------------------------|-------------------------------------------------------------------------|---------------------------------------------------|
| `POST /api/v1/documents/{id}/attachments`             | JSON `{assetId:"已上传附件ID"}`；assetId 必填非空字符串，不接受额外字段 | 绑定附件的 `AssetView` 元数据                     |
| `GET /api/v1/documents/{id}/attachments`              | 文档 ID                                                                 | 按绑定顺序排列的 `AssetView[]`，没有关联时为 `[]` |
| `DELETE /api/v1/documents/{id}/attachments/{assetId}` | 文档与附件 ID                                                           | 显式 `null`，只解绑                               |

`AssetView` 复用公开附件字段 `{id,fileName,contentType,size,sha256,createdAt}`。其中 `createdAt`
是附件上传时刻；绑定时间仅用于关联排序，不在该响应中增加额外字段。关联列表按首次绑定的 `created_at,asset_id` 升序排列，时间相同则按附件
ID 稳定排序，不按附件原上传时间排序。

每篇文档最多绑定 100 个唯一附件。重复绑定幂等返回 200 和附件元数据，不新增关联，不重置绑定时间；已有 100
个附件时重复绑定仍成功，再新增其他附件返回 400。解绑已经不存在的关联时，只要文档与附件仍属于当前账号并有效，仍幂等返回
200。解绑后再次绑定会产生新的绑定时间。

外归属或不存在的文档、回收站文档、外归属或不存在的附件返回 404；assetId 缺失、null、空白、非法 JSON 类型或超出关联上限返回
400。错误均为 `{code,desc,data:null}`，不暴露另一账号的资源。

## 归属、事务与批量读取

读入口先调用 `DocumentService.get`，复用活动状态与文档归属检查，然后按明确 owner/document 条件读取最多 101 个关联
ID；多取一条仅用于检测不合法超额。附件元数据通过一次 `AssetApi.listOwned(ownerId, ids)` 批量获取，不逐个调用 get，不读取原始对象，避免
N+1 查询。

`AssetApi.listOwned` 接受最多 100 个输入 ID，去重后保留输入顺序，忽略缺失或非归属附件。底层使用单条按 `owner_id` 与有界
`IN (...)` 条件查询；空输入不访问数据库。文档关联表的双复合外键保证正常数据中每个关联始终指向同一 owner 的真实文档和真实附件。

工作区导入批量绑定手工附件时，按输入顺序汇总所有涉及的附件，调用一次 `AssetApi.requireOwned`。超过 100 个唯一附件或任一附件不属于当前账号时，绑定事务失败。

绑定和解绑均在单个数据库事务中先锁定确切账号行 `FOR NO KEY UPDATE`，再检查活动文档和 `AssetApi.get(ownerId, assetId)`
。这个锁与页面组织、回收站写入共享账号互斥边界，同时兼容文档创建外键校验的 `KEY SHARE`。在锁内检查唯一附件数量、幂等重复与归属后才写入，避免并发绕过
100 个上限；失败回滚本次关联操作，不调用 S3 PUT 或删除原始资源。

## 回收站与原始附件生命周期

文档进入回收站时保留所有关联，但正常文档附件列表、绑定和解绑入口均返回 404。恢复文档后原有附件列表重新可见，排序不变。回收站状态不改变原始附件归属：资源
owner 仍可直接使用 `GET /api/v1/assets/{assetId}` 和 `/content`，下载入口始终独立检查 owner。

`DELETE` 只删除确切 owner/document/asset 的关联行，绝不删除附件元数据、对象或正文。重复上传、未绑定文件、历史引用及后续 GC
的生命周期不在本批处理，不通过文档关联接口推断可以清理原始数据。

当前 [V1 基线](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 包含 `assets` 的 `(id,owner_id)`
唯一约束与 `knowledge_document_attachments(owner_id,document_id,asset_id,created_at)`（原 V6 切片）；主键为 `(document_id,asset_id)`
，文档与附件分别使用携带相同 owner 的复合外键，没有级联删除规则。

## 开关与验证边界

文档附件服务和 HTTP 控制器沿用 `backend.asset.enabled=true` 开关。关闭时不提供关联接口，知识文档其他功能不因缺少 AssetApi
Bean 而启动失败。

`DocumentAttachmentFlowTest` 使用真实文档用例与真实关联用例，仅替换文档存储、关联存储和跨模块 AssetApi
边界，覆盖归属检查、锁后读取、正常绑定、100 个附件下的重复幂等、有界批量列表、回收站/不可访问文档、附件归属、超额与非法输入、精确解绑和写入失败传播。Asset
模块另补批量保序/去重/有界查询测试。功能测试不宣称已验证实际 FK、SQL 或事务行锁；真实 HTTP 与 PostgreSQL/S3 兼容服务验收由
app integration 执行，结果以当前实际执行为准。
