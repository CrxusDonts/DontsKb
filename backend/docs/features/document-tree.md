# 页面树

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明个人知识库页面树的读取、父子调整与同级重排契约。公开接口见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml) 与 [公开契约](../contracts.md)，单篇软删除与导航提升规则见 [回收站](trash.md)。

页面树用于组织当前账号下的全部活跃文档，导航元数据与文档正文分开持久化。支持整树读取、调整父节点和同级排序；移动页面只更新导航元数据，不修改正文修订号、`updatedAt` 或历史快照。

## HTTP 契约

全部接口要求 opaque Bearer 会话，成功返回 HTTP 200 与统一 `{code: "success", desc: "成功", data: [...]}`。每个节点结构为 `{id, title, parentId, position}`：根节点 `parentId` 显式返回 `null`，`position` 为同级从 0 开始的连续整数。响应为广度优先的平铺列表，同级按 `position` 升序排列。

- `GET /api/v1/document-tree`：返回当前账号的全部活跃页面节点，不读取正文，不分页。
- `PUT /api/v1/document-tree/{id}/position`：请求体 `{parentId: null, position: 0}`，成功后返回本次移动后的完整页面树快照。`parentId` 须为当前账号的活跃文档 ID，`null` 或缺省表示移至根节点；`position` 必填且为整数，不接受字符串、小数、布尔值或 `null`。

跨父移动的合法 `position` 范围为 `0..目标父节点原直接子节点数`（末尾表示追加）；同父重排的合法范围为 `0..原同级节点数 - 1`。负数、越界、以自身为父节点、移入自身后代或形成环均返回 400；不存在、已进入回收站或归属其他账号的文档/父节点统一返回 404。拒绝未知 JSON 字段，错误响应统一为 `{code, desc, data: null}`。

单个账号最多组织 10,000 篇活跃文档；超出上限时读取与移动均返回 400 且不写入导航数据。

## 稳定顺序与并发控制

- 尚无导航元数据的活跃文档视为新根节点，排在已有导航顺序的根节点之后，彼此按 `createdAt, id` 稳定排序。全新账号无导航记录时，所有活跃文档按该顺序列为根。读取仅在内存中规范化顺序，不隐式写库；移动时落库完整快照的连续位置。
- 移动操作在单个数据库事务内先调用 `OwnerLockApi.lockOwner("knowledge", ownerId)` 获取账号级事务咨询锁（PostgreSQL `pg_advisory_xact_lock`）并核验账号存在性，再读取最多 10,001 条活跃文档与导航元数据（多取 1 条用于检测超限，避免在截断树上移动）。
- 该咨询锁与同账号的文档创建、回收站软删除/恢复、标签维护、正文编辑及工作区导入共享 `knowledge` 作用域互斥边界，不锁定 `identity_accounts` 物理表，详见 [ADR 0015](../decisions/0015-architecture-hardening-and-single-track-agent.md)。
- 新建文档仅写入正文与初始历史，默认无导航行并自然成为根节点；若新文档在移动快照读取之后提交，后续 `GET /api/v1/document-tree` 会将其追加到根末尾。
- 树读取通过单条限定 `owner_id` 且过滤活跃状态的查询完成，标题直接取自当前文档。移动在校验总量、归属、无环与位置后批量 upsert 导航记录，任一步失败整体回滚。

## 存储与验证边界

[V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 包含 `knowledge_document_navigation` 表：文档与父文档均通过 `(document_id, owner_id)` 复合外键指向文档表，表约束禁止自身为父节点；同账号、父节点与位置的唯一约束配置为延迟至事务提交时校验（`DEFERRABLE INITIALLY DEFERRED`），允许同事务互换位置。跨层防环由领域移动逻辑强制保证。

`knowledge/navigation/NavigationFlowTest` 通过 Mockito 替换导航仓储，覆盖根与子节点移动、同级重排、后代跟随、防环、跨账号拒绝、位置边界、总量超限、先锁后读及写入失败传播；真实 PostgreSQL 事务并发、延迟唯一约束与 HTTP 链路在 `-Pintegration` 集成测试中验证。
