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

单个账号最多有 10,000 篇活跃文档。创建、批量导入和[从回收站恢复](trash.md)共享这一上限。如果本次操作会超限，服务端返回 HTTP 400，整笔事务回滚。已有数据超限时，读取与移动仍返回 400，避免用截断的快照覆盖导航。

## 稳定顺序与并发控制

- 尚无导航元数据的活跃文档视为新根节点，排在已有导航顺序的根节点之后，彼此按 `createdAt, id` 稳定排序。全新账号无导航记录时，所有活跃文档按该顺序列为根。读取仅在内存中规范化顺序。
- 移动操作在单个数据库事务内先调用 `OwnerLockApi.lockOwner("knowledge", ownerId)` 获取账号级事务咨询锁（PostgreSQL `pg_advisory_xact_lock`）并核验账号存在性，再读取最多 10,001 条活跃文档与导航元数据（多取 1 条用于检测超限，避免在截断树上移动）。
- 该咨询锁与同账号的文档创建、回收站软删除/恢复、标签维护、局部编辑计划提交及工作区导入共享 `knowledge` 作用域互斥边界，不锁定 `identity_accounts` 物理表，详见 [ADR 0015](../decisions/0015-architecture-hardening-and-single-track-agent.md)。
- 新建文档在同一事务内写入正文、初始历史与导航位置。创建时未指定父页面表示根节点，未指定位置表示追加到同级末尾。移动已有页面仍须显式提供位置。
- 树读取通过单条限定 `owner_id` 且过滤活跃状态的查询完成，标题直接取自当前文档。创建、导入和移动在校验整树后，按原始存储的父节点和同级序号找出需要写入的行。即使序号相同，换父节点也要写入。隐式根和删除留下的空位在这一步补齐。

## 存储与验证边界

例如，同级的 A、B、C 已有连续位置，交换 A、B 时只更新这两行，返回的快照仍包含 C。重复同一移动不会再次写库。[DocumentTreePersistenceIT](../../backend-app/src/test/java/com/donts/backend/integration/DocumentTreePersistenceIT.java) 用 PostgreSQL 行版本检查追加、移动和原位重试，也覆盖两次恢复竞争最后一个名额。

把页面移到自己的子页面下面会形成环。[DocumentTree](../../knowledge/src/main/java/com/donts/backend/knowledge/domain/tree/service/DocumentTree.java) 在移动前校验父子关系，[导航服务](../../knowledge/src/main/java/com/donts/backend/knowledge/application/navigation/NavigationService.java) 只加载本账号的活动页面。数据库保留 `knowledge_document_navigation` 上按账号、父节点与位置的延迟唯一约束（`DEFERRABLE INITIALLY DEFERRED`），允许同一事务内互换位置，提交时检查唯一性。

`knowledge/navigation/NavigationFlowTest` 通过 Mockito 替换导航仓储，覆盖根与子节点移动、同级重排、后代跟随、防环、跨账号拒绝、位置边界、总量超限、先锁后读及写入失败传播；真实 PostgreSQL 事务并发、延迟唯一约束与 HTTP 链路在 `-Pintegration` 集成测试中验证。
