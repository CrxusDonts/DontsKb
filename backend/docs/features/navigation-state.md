# 收藏与最近访问

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明个人文档收藏与最近访问状态的读写契约、排序规则与事务咨询锁边界。页面树排序规则见 [页面树](document-tree.md)，回收站联动见 [回收站](trash.md)。

个人导航状态（收藏与最近访问）独立于页面树位置和文档正文保存。收藏或记录访问不会修改文档正文、`revision`、`updatedAt`、搜索投影或不可变历史；接口返回的 `revision` 与 `updatedAt` 均来自文档主表。所有接口要求 opaque Bearer 会话，归属由服务端推导；其他账号、缺失或已进入回收站的文档统一返回 404。

## 接口与排序规则

| 接口 | 输入 | HTTP 200 `data` |
| --- | --- | --- |
| `GET /api/v1/navigation` | 无 | `{favorites: [...], recent: [...]}` |
| `PUT /api/v1/documents/{id}/favorite` | `{ "favorite": true }` | `{documentId, favorite}` |
| `POST /api/v1/documents/{id}/visit` | 无请求体 | `{documentId, visitedAt}` |

- 响应遵循统一 `{code: "success", desc: "成功", data: ...}`。`favorite` 必填且必须为非 `null` 的 JSON 布尔值；未知字段或字符串/数字替代布尔值返回 400。时间戳由服务端生成，为 ISO 8601 UTC 字符串。
- 每条导航项结构固定为 `{id, title, revision, updatedAt, parentId, position, visitedAt}`：根页面的 `parentId` 与未访问页面的 `visitedAt` 显式为 `null`；`position` 为与页面树一致的同级零基位置。读取经单条 SQL 拉取当前账号的活跃文档、树位置与导航状态，并沿用页面树规范化规则处理隐式根；超过页面树 10,000 篇上限时明确拒绝。
- **收藏列表**：按 `favorited_at DESC, id DESC` 返回活跃页面树内的全部收藏；重新收藏刷新收藏时刻。
- **最近访问**：按 `visited_at DESC, id DESC` 最多返回最近 20 篇；未访问过的收藏仅出现在 `favorites`，不出现在 `recent`。

## 咨询锁、回收站联动与存储

- 收藏与访问写入在单个数据库事务内先调用 `OwnerLockApi.lockOwner("knowledge", ownerId)` 获取账号级事务咨询锁（PostgreSQL `pg_advisory_xact_lock`）并核验账号存在性，与页面树移动、回收站软删除/恢复共享 `knowledge` 串行边界，不跨模块锁定 `identity_accounts` 物理表（见 [ADR 0015](../decisions/0015-architecture-hardening-and-single-track-agent.md)）。
- 锁内按文档 ID、归属与活跃状态执行条件 upsert：收藏只更新 `favorited_at`，访问只更新 `visited_at`，互不覆盖。文档移入回收站时保留导航状态但自动隐藏，恢复后原有收藏与访问记录恢复可见（恢复后的树位置服从回收站规则）。
- [NavigationStateMapper](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/navigationstate/NavigationStateMapper.java) 将收藏时间、最近访问时间和树位置保存在同一张 `knowledge_document_navigation` 表。读写时同时校验文档归属和活跃状态。

## 验证边界

- `NavigationStateFlowTest` 覆盖领域规范化、排序、20 条最近访问截断、先锁后写、归属与回收状态拒绝及异常传播。
- `NavigationStateHttpTest` 通过 MockMvc 验证路由、严格 JSON 校验与非法参数拒绝。
- 真实 PostgreSQL 事务并发、咨询锁隔离与重启持久化在 `-Pintegration` 集成测试中验证。
