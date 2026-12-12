# 标签与文档关联

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明个人私有标签管理与文档标签整集合替换的接口及一致性边界。公开契约见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml) 与 [公开契约](../contracts.md)。

标签归个人账号私有，全部入口基于可信 opaque Bearer 会话校验归属；标签不存在或归属其他账号统一返回 404。文档标签关联入口先校验文档归属与活跃状态，回收站中的文档不可读取或修改标签。

## API

所有响应统一为 `{code, desc, data}`：成功返回 `success` / `成功`，错误时 `data` 显式为 `null`。

| 方法与路径 | 输入 | 成功结果 |
| --- | --- | --- |
| `GET /api/v1/tags` | `limit`（默认 50，范围 1..100） | 200，`data` 为标签数组 |
| `GET /api/v1/tags/by-name` | 查询参数 `name`（必填，按规范化名称忽略大小写精确查找） | 200，匹配标签；非法名称 400，不存在或外归属 404 |
| `GET /api/v1/tags/{id}` | 当前账号的标签 ID | 200，标签；不存在或外归属 404 |
| `POST /api/v1/tags` | `{ "name": "阅读" }` | 201，标签；响应头 `Location: /api/v1/tags/{id}` |
| `PUT /api/v1/tags/{id}` | `{ "name": "新名称" }` | 200，改名后的标签 |
| `DELETE /api/v1/tags/{id}` | 无请求体 | 200，`data: null`，同时移除该标签的全部文档关联 |
| `GET /api/v1/documents/{id}/tags` | 无额外参数 | 200，活跃文档的标签数组 |
| `PUT /api/v1/documents/{id}/tags` | `{ "tagIds": ["标签ID"] }` | 200，替换后的完整标签数组 |
| `GET /api/v1/tags/{id}/documents` | `limit`（默认 50，范围 1..100） | 200，匹配的活跃文档摘要数组 |

标签字段固定为 `id`、`ownerId`、`name` 与 `createdAt`（UTC ISO 8601 字符串）；改名保留原 ID、归属与创建时间。文档摘要包含 `id`、`title`、`revision`、`updatedAt`。

## 名称与关联规则

- 名称必填，先执行 `String.strip()` 去除首尾空白，长度须为 1–50 个 Unicode 码点；拒绝 ISO 控制字符、`U+0000` 与孤立 UTF-16 surrogate。同一账号内按 PostgreSQL `lower(name)` 忽略大小写唯一，重名创建或改名返回 `409 tag_exists`；不同账号允许同名标签。大小写折叠遵循数据库 locale，不做拼音、同义词或额外归一化。
- 文档标签替换为整集合操作：`tagIds` 必须显式提供数组，缺省/`null`、空项、重复 ID、超过 20 项或含非法字符均返回 400；传 `[]` 清空关联。任一标签不存在或归属他人整次返回 404，不保留部分集合。返回集合按 `lower(name), id` 稳定排序，不保留请求数组顺序。
- 标签列表与文档标签数组均按 `lower(name), id` 排序；按标签查询文档按 `updatedAt DESC, id ASC` 排序，仅返回活跃文档。无结果返回 `data: []`，列表接口仅返回有界前 N 项，不提供分页游标或总数。

例如，工作区里有 101 个标签。Web「全部文档」先加载前 100 个，直接打开第 101 个标签的名称链接时，客户端会再按名称查询一次。只有查无结果才会显示标签不存在，查询失败可以重试。编辑文档标签时，客户端按 50 个 Unicode 码点限制名称长度，移除一项会保留其余标签的 ID，并刷新相关列表和搜索结果。

## 一致性与存储

- 创建、改名、删除与文档标签替换在事务内先调用 `OwnerLockApi.lockOwner("knowledge", ownerId)` 获取账号级事务咨询锁（PostgreSQL `pg_advisory_xact_lock`）并核验账号存在性，与页面树移动、回收站软删除/恢复及工作区导入共享 `knowledge` 串行边界，不跨模块锁定 `identity_accounts` 物理表（见 [ADR 0015](../decisions/0015-architecture-hardening-and-single-track-agent.md)）。
- 关联替换在同一事务内删除旧关联并写入新集合，SQL 继续限定 `owner_id` 与 `trashed_at IS NULL`；任一步未完整写入则整体回滚。唯一索引作为并发重名创建的最终约束，重复键在持久化适配边界映射为 `tag_exists`。
- [TagService](../../knowledge/src/main/java/com/donts/backend/knowledge/application/tag/TagService.java) 校验归属。[MybatisTags](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/tag/MybatisTags.java) 删除标签时，先在同一事务里清除该账号的文档关联（含回收站里的文档），再删除标签，文章正文保持不变。只把文档移入回收站会保留标签关联，还原后可继续按标签查找。

## 代码与验证边界

实现入口为 [TagService](../../knowledge/src/main/java/com/donts/backend/knowledge/application/tag/TagService.java) 与 [TagMapper](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/tag/TagMapper.java)。

[TagFlowTest](../../knowledge/src/test/java/com/donts/backend/knowledge/tag/TagFlowTest.java) 通过 Mockito 隔离 Mapper 与文档仓储，覆盖名称规范化、冲突映射、归属校验、先锁后读、20 项上限、整集合替换与异常传播；真实数据库唯一约束、咨询锁并发与打包 JAR HTTP 行为在 `-Pintegration` 集成测试中验证。
