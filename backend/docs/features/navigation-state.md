# 收藏与最近访问

[文档导航](../README.md) · [页面树](document-tree.md) · [回收站](trash.md)

个人导航状态与页面树位置、正文分别保存。收藏或访问不修改正文、正文修订、更新时间、搜索投影和不可变历史；接口的 `revision` 与
`updatedAt` 始终来自实际文档。所有请求要求 Bearer 会话，归属使用服务端账号，其他账号、缺失或已回收文档的写入统一返回 404。

| 接口                                  | 输入                   | HTTP 200 的 data                    |
|---------------------------------------|------------------------|-------------------------------------|
| `GET /api/v1/navigation`              | 无                     | `{favorites: [...], recent: [...]}` |
| `PUT /api/v1/documents/{id}/favorite` | `{ "favorite": true }` | `{documentId, favorite}`            |
| `POST /api/v1/documents/{id}/visit`   | 无请求体               | `{documentId, visitedAt}`           |

响应统一为 `{code:"success",desc:"成功",data:...}`。`favorite` 必填，且必须为非 null 的 JSON 布尔值；未知字段、字符串及数字代替布尔值返回
400。时刻由服务端生成，格式为 ISO 8601 UTC 字符串。

导航条目固定为 `{id,title,revision,updatedAt,parentId,position,visitedAt}`；根页面的 `parentId` 和未访问页面的
`visitedAt` 固定显式为 null。`position` 是与页面树相同的同级零基位置，不是收藏或访问列表的序号。读取使用单条 SQL
同时获取当前账号活动文档、树位置及导航状态，再复用树规范化规则处理隐式根；超过页面树 10000 篇上限时明确拒绝，不能在截断列表上伪造位置。

收藏按收藏时刻倒序、同刻按文档标识倒序，返回有界页面树中的全部收藏；重新收藏会更新收藏时刻。最近访问按访问时刻倒序、同刻按文档标识倒序，只返回最近
20 篇。未访问的收藏可出现在收藏列表，但不会出现在最近访问。

写入在同一事务中先锁定所属账号，与页面移动、回收和恢复串行，再按实际文档 owner、ID、活动状态执行条件 upsert。收藏只修改
`favorited_at`，访问只修改 `visited_at`，不会互相覆盖。回收不删除导航状态，因此页面在回收时隐藏，恢复后原收藏和访问状态重新出现；恢复后的父位置仍服从回收站规则。

当前 [V1 基线](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 包含独立状态表及 owner/doc 复合外键（原 V9 切片），与正文及页面位置表分别保存。

`NavigationStateFlowTest` 执行真实用例和领域规范化，覆盖排序、20 条最近访问、账号锁顺序、归属或状态拒绝、存储失败以及统一
JSON；`NavigationStateHttpTest` 使用真实 MockMvc、共享严格 JSON 和真实用例检查三个路由与非法参数。数据库隔离、真实事务和重启持久化由
app integration 统一验收，快速测试不能替代该证据。
