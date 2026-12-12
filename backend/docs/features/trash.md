# 回收站

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明知识文档单篇软删除、回收站分页查询与恢复的事务边界。公开契约见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml) 与 [公开契约](../contracts.md)。

回收站只软删除指定的一篇文档，不级联删除子文档，也不提供永久删除。软删除保留原文、搜索投影文本和全部历史快照；删除后常规读取、保存、搜索、页面树及历史入口均隐藏该文档，仅归属账号可通过回收站入口查看或恢复。

## 接口

全部接口要求 opaque Bearer 会话，成功返回 HTTP 200 与统一 `{code: "success", desc: "成功", data: ...}`；失败保留对应 HTTP 状态码与稳定错误码，`data` 为 `null`。

| 接口 | 输入 | 成功 `data` |
| --- | --- | --- |
| `POST /api/v1/documents/{id}/trash` | `{ "baseRevision": 3 }` | 删除后文档快照，修订递增为 4 |
| `GET /api/v1/trash` | `page`（默认 1，范围 1..1000000）、`pageSize`（默认 20，范围 1..100） | `PageResult`：`{ items, total, page, pageSize }`，每项为 `{ id, title, revision, trashedAt }` |
| `POST /api/v1/trash/{id}/restore` | `{ "baseRevision": 4 }` | 恢复后的活跃文档，修订递增为 5 |

- `baseRevision` 必填、非 `null`、整数且至少为 1；拒绝未知 JSON 字段与宽松类型转换。
- 文档归属与 `trashedAt`（UTC ISO 8601 字符串）均由服务端生成，不接受客户端传入。
- 删除接口只接受活跃文档，恢复接口只接受回收站文档；文档不存在、归属其他账号或状态不符统一返回 404。合法状态下修订过期或并发写入抢先成功返回 409。
- 恢复时先检查归属、状态和修订，再在同一账号锁内统计活跃文档。达到[页面树上限](document-tree.md)时返回 HTTP 400 和 `invalid_input`，保留回收站原修订，不改导航与历史。过期修订仍返回 409。
- 回收站分页列表按 `trashedAt` 倒序、同刻按 `id` 升序排列。总条数 `total` 与当前页 `items` 在同一 `REPEATABLE READ` 只读事务快照内读取；越界空页仍返回准确 `total`，恢复后前端重新查询分页。

## 导航、锁与事务

- 删除与恢复在事务内先调用 `OwnerLockApi.lockOwner("knowledge", ownerId)` 获取账号级事务咨询锁（PostgreSQL `pg_advisory_xact_lock`）并校验账号存在性，与该账号的页面树移动、导入等写操作串行，避免跨模块锁定 `identity_accounts` 物理表（见 [ADR 0015](../decisions/0015-architecture-hardening-and-single-track-agent.md)）。
- 状态更新采用条件 SQL，再次核对文档 ID、owner、原状态与 `baseRevision`，阻止并发普通保存被覆盖。
- 每次成功删除或恢复使文档修订加 1、更新 `updatedAt`，并沿用文档保存流程追加同一修订的不可变历史快照；创建时间、标题、正文与搜索文本保持原值。状态变更、导航清理与历史追加位于同一数据库事务，任一步失败整体回滚。
- 删除时清除目标文档及直接子文档的父级和排序位置。[TrashMapper](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/trash/TrashMapper.java) 保留已有的收藏与访问时间。直接子文档提升为新的根节点，按隐式根的 `createdAt, id` 稳定顺序排列，更深后代仍跟随各自父节点；该过程不改动子文档的正文修订或历史。
- 恢复时仅重置目标文档自身的树位置，使其以根节点回到页面树；此前已提升为根的原直接子文档保持现状，不自动重新挂回，也不回退修订或改写历史。
- 文档表可空 `trashed_at` 字段及回收站部分索引已包含在 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 中。

## 验证边界

- `TrashFlowTest` 通过 Mockito 隔离回收站与历史仓储，真实执行文档修订推进与状态流转规则，覆盖归属校验、状态拒绝、陈旧修订、CAS 冲突、锁调用顺序与异常传播。
- `TrashHttpTest` 覆盖统一 JSON 校验、路由映射与分页响应格式。
- 真实 PostgreSQL 事务并发、导航提升、历史回滚、快照一致性分页与打包 JAR HTTP 链路在 `-Pintegration` 隔离集成测试中验证。
