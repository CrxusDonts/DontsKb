# 文档附件关联

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明知识文档手工附件列表的绑定、查询与解绑边界。附件上传与原字节下载见 [私有附件](assets.md)，正文内嵌资源引用与历史保护见 [正文资源](content-assets.md)，回收站隔离规则见 [回收站](trash.md)。

本功能将已上传的私有附件关联到活跃知识文档，构成文档附件列表。附件上传与二进制下载仍由独立 `asset` 模块负责；手工附件关联不写入文档正文，不改变文档 `revision`、`updatedAt` 或历史快照，也不影响正文资源块的引用计数。

## HTTP 契约

全部接口要求 opaque Bearer 会话，服务端以可信身份校验活跃文档与附件归属。成功统一返回 HTTP 200 与 `{code: "success", desc: "成功", data: ...}`。

| 方法与路径 | 输入 | 成功 `data` |
| --- | --- | --- |
| `POST /api/v1/documents/{id}/attachments` | JSON `{assetId: "已上传附件ID"}`；必填非空字符串，拒绝未知字段 | 绑定附件的 `AssetView` 元数据 |
| `GET /api/v1/documents/{id}/attachments` | 文档 ID | 按绑定顺序排列的 `AssetView[]`，无关联时返回 `[]` |
| `DELETE /api/v1/documents/{id}/attachments/{assetId}` | 文档 ID 与附件 ID | 显式 `null`，仅解除关联 |

`AssetView` 复用公开附件元数据 `{id, fileName, contentType, size, sha256, createdAt}`，其中 `createdAt` 为附件上传时间。关联列表按首次绑定的 `created_at, asset_id` 升序排列（绑定时间仅用于排序，不扩展 `AssetView` 字段）。

- 每篇文档最多绑定 100 个唯一附件。重复绑定同一附件幂等返回 200 及附件元数据，不新增记录、不重置绑定时间；已满 100 个时重复绑定已有附件仍成功，再绑新附件返回 400。
- 解绑不存在的关联时，只要文档与附件均归属当前账号且有效，幂等返回 200；解绑后重新绑定记录新的绑定时间。
- 文档不存在、归属他人或已进入回收站，以及附件不存在或归属他人，统一返回 404；`assetId` 缺失、空白、类型错误或超过 100 项上限返回 400。错误响应统一为 `{code, desc, data: null}`。

## 归属、咨询锁与批量读取

- 读取列表先经 `DocumentService.get` 核验文档归属与活跃状态，再按 `owner_id` 与 `document_id` 查询最多 101 条关联 ID（多取 1 条用于检测非法超额），最后通过 `AssetApi.listOwned(ownerId, ids)` 一次批量拉取元数据，避免 N+1 查询，也不触碰对象存储字节。
- `AssetApi.listOwned` 单次接收最多 100 个 ID，去重并保持输入顺序，忽略缺失或非归属项；空列表不访问数据库。工作区批量导入手工附件时汇总全部附件 ID，通过一次 `AssetApi.requireOwned` 校验归属与数量上限。
- 绑定与解绑在单个数据库事务内先调用 `OwnerLockApi.lockOwner("knowledge", ownerId)` 获取账号级事务咨询锁（PostgreSQL `pg_advisory_xact_lock`）并核验账号存在性，与同账号的页面树移动、回收站、标签及导入写操作共享 `knowledge` 串行边界，不跨模块锁定 `identity_accounts` 物理表（见 [ADR 0015](../decisions/0015-architecture-hardening-and-single-track-agent.md)）。锁内复核活跃文档、`AssetApi.get`、数量上限与幂等性后再写入，任一步失败整体回滚，不触发 S3 写入或删除。

## 回收站与附件生命周期

- 文档软删除进入回收站时保留关联记录，但文档附件的查询、绑定与解绑入口统一返回 404；恢复文档后原有附件列表与顺序恢复可见。
- 回收站状态不影响原始附件归属，账号仍可通过 `GET /api/v1/assets/{assetId}` 与 `/content` 访问已拥有的附件。
- `DELETE` 仅删除 `knowledge_document_attachments` 中确切的关联行，绝不删除 `assets` 元数据、对象存储字节或历史引用。
- [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 已包含 `assets(id, owner_id)` 唯一约束与 `knowledge_document_attachments(owner_id, document_id, asset_id, created_at)` 表，主键为 `(document_id, asset_id)`，通过双复合外键分别关联文档与附件，不设级联删除。

## 开关与验证边界

文档附件服务与控制器受 `backend.asset.enabled=true` 控制；关闭时不注册附件关联接口，不影响知识库其他功能启动。

`DocumentAttachmentFlowTest` 使用真实文档与关联用例、Mockito 替换仓储与 `AssetApi`，覆盖归属核验、先锁后读、满额幂等、有界批量读取、回收站拒绝、超额/非法输入与失败传播；真实外键、咨询锁并发与 PostgreSQL / S3 HTTP 链路在 `-Pintegration` 集成测试中验证。
