# 标签与文档关联

[文档导航](../README.md) · [公开契约](../contracts.md)

标签归个人账号所有，使用可信 Bearer 会话身份。标签不存在或属于其他账号时统一返回
404。文档关联入口先通过既有文档读取用例验证归属和活动状态，回收站中的文档不可读取或修改标签。

## API

所有业务响应统一为 `{code,desc,data}`。成功为 `success/成功`，错误的 `data` 显式为 null。

| 方法与路径                        | 输入                        | 成功结果                                      |
|-----------------------------------|-----------------------------|-----------------------------------------------|
| `GET /api/v1/tags`                | `limit` 默认 50，整数 1–100 | 200，`data` 为标签数组                        |
| `GET /api/v1/tags/{id}`           | 当前用户的标签 ID           | 200，标签；不存在/外归属 404                  |
| `POST /api/v1/tags`               | `{ "name": "阅读" }`        | 201，标签；`Location: /api/v1/tags/{id}`      |
| `PUT /api/v1/tags/{id}`           | `{ "name": "新名称" }`      | 200，改名后的标签                             |
| `DELETE /api/v1/tags/{id}`        | 无请求体                    | 200，`data: null`，同时移除该标签全部文档关联 |
| `GET /api/v1/documents/{id}/tags` | 无额外参数                  | 200，活动文档的标签数组                       |
| `PUT /api/v1/documents/{id}/tags` | `{ "tagIds": ["标签ID"] }`  | 200，替换后的完整标签数组                     |
| `GET /api/v1/tags/{id}/documents` | `limit` 默认 50，整数 1–100 | 200，匹配的活动文档摘要数组                   |

标签字段为 `id`、`ownerId`、`name`、`createdAt`；ID 为不透明字符串，当前使用 UUID，创建时刻为服务端 ISO 8601 UTC 字符串。改名保留
ID、归属与创建时间。文档摘要与既有列表一致，包含 `id`、`title`、`revision`、`updatedAt`。

## 名称与关联规则

名称必填，先按 `String.strip()` 去除首尾空白，剩余为 1–50 个 Unicode 码点；拒绝剩余 ISO 控制字符、U+0000 和孤立 UTF-16
surrogate。同一账号内名称按 PostgreSQL `lower(name)` 忽略大小写唯一；重复创建或改名返回 `409 tag_exists`
，不同账号可以使用同名标签。名称的大小写转换遵循数据库 locale，不提供拼音、同义或规范化合并。

关联替换是整集合操作：`tagIds` 必须显式提供数组，缺省/null、null 或空白项、重复 ID、超过 20 项均为 400；ID 项中的控制字符与孤立
surrogate 同样拒绝。`[]` 清空关联。任一标签缺失或属于其他账号时整次返回 404，不静默保留部分集合。标签集合按
`lower(name), id` 稳定排序，不保持请求的 ID 顺序。

标签列表与文档标签数组按 `lower(name), id` 排序；按标签查文档按 `updatedAt DESC, id ASC` 排序，只返回活动文档。没有结果为
`data: []`；列表只返回有界前 N 项，没有分页游标、总数或全文搜索。

## 一致性与存储

改名、删除和文档标签替换在 application 事务内先对账号行取得 `FOR NO KEY UPDATE`
锁，与页面树移动、文档软删除/恢复使用同一串行边界。替换删除旧关联与插入新集合共同提交；SQL 继续限定归属和
`trashed_at IS NULL`，若未能插入完整集合则失败并回滚，不确认部分成功。名称唯一索引负责并发同名创建，数据库重复键在适配边界映射为
`tag_exists`。

当前 [V1 基线](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 包含标签与关联表（原 V4 切片），通过文档/标签与
owner 的复合外键保证归属一致。删除标签级联移除其关联，包括回收站文档的关联；不删除正文。文档软删除保留关联，恢复为活动状态后重新参与标签检索。标签修改不推进正文修订或新增正文历史。

实现入口为 [TagService](../../knowledge/src/main/java/com/donts/backend/knowledge/application/tag/TagService.java)
和 [TagMapper](../../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/tag/TagMapper.java)。[TagFlowTest](../../knowledge/src/test/java/com/donts/backend/knowledge/tag/TagFlowTest.java)
通过 Mockito 替换 Mapper/文档存储，真实执行领域、标签适配、应用事务编排与文档读取。它覆盖名称、冲突映射、归属、锁后读、20
项边界、整集合替换与失败传播；不能据此宣称真实数据库唯一约束、外键、行锁或事务已验收。真实 JAR/HTTP 与 PostgreSQL
验收由根任务统一执行，本专题不记录未执行的通过结果。
