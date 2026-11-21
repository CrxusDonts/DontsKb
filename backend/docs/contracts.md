# HTTP 与正文契约

[文档导航](README.md)

本页描述当前实现。机器可读契约为 [OpenAPI 3.1](../backend-app/src/main/resources/static/openapi.yaml)，运行时通过
`GET /openapi.yaml` 公开；该文件手工维护，不由 Controller 自动生成，也没有 Swagger UI。接口从新系统起步，不兼容旧 DontsKb
的数据或 API，见 [ADR 0005](decisions/0005-knowledge-first-fresh-start.md)。

## HTTP 入口

业务接口前缀为 `/api/v1`。所有业务 JSON 响应统一为 JSON `{ "code": "...", "desc": "...", "data": ... }`，保留原 HTTP
状态语义。成功固定为 `code: "success"`、`desc: "成功"`；失败沿用业务错误码且 `data` 显式为 null。成功无数据也返回
`data: null`，不省略字段。

JSON Controller 显式返回 `ApiResponse<T>`，不返回 `ResponseEntity`、裸实体或框架分页对象，也不使用全局响应拦截器盲目包装。私有附件下载、发布媒体和工作区
ZIP 导出通过 void HttpServletResponse 返回二进制，公开 feed/sitemap 可返回 XML；这些是明确的协议例外，不使用 ResponseEntity
或 base64 JSON。错误仍按业务 JSON 返回。健康/Actuator 与静态 OpenAPI 文件不包装。

| 方法与路径                                                | 成功状态  | 行为                                                                       |
|-----------------------------------------------------------|-----------|----------------------------------------------------------------------------|
| `POST /api/v1/auth/login`                                 | 200       | 用户名、密码登录，返回不透明 Bearer 凭据、到期时刻和用户                   |
| `GET /api/v1/auth/me`                                     | 200       | 当前用户的 `id`、`username`                                                |
| `POST /api/v1/auth/logout`                                | 200       | 撤销本次请求所持会话，`data: null`                                         |
| `POST /api/v1/documents`                                  | 201       | 创建自己的文档与父位置，支持 operationId 幂等重试；`Location` 指向读取路径 |
| `GET /api/v1/documents?limit=50`                          | 200       | 当前用户最近更新的文档摘要数组                                             |
| `GET /api/v1/documents/{id}`                              | 200       | 读取自己的完整文档                                                         |
| `PUT /api/v1/documents/{id}`                              | 200       | 按 `baseRevision` 保存整篇标题与正文                                       |
| `POST /api/v1/documents/markdown/preview`                 | 200       | Markdown转原生v4正文及告警，仅批量读取归属资源元数据，不写文档             |
| `GET /api/v1/documents/{id}/markdown`                     | 200       | 导出活动文档当前修订，JSON包含标题、Markdown与告警                         |
| `GET /api/v1/documents/search?q=...&limit=50`             | 200       | 搜索自己的标题与当前正文投影，返回摘要数组                                 |
| `GET /api/v1/documents/{id}/versions?limit=20&cursor=...` | 200       | data为items/nextCursor，真实修订倒序分页                                   |
| `POST /api/v1/documents/{id}/versions`                    | 201       | 对当前修订建立独立手工检查点；不增加正文修订，返回 Location                |
| `GET /api/v1/documents/{id}/versions/{revision}`          | 200       | 读取指定修订快照                                                           |
| `POST /api/v1/documents/{id}/versions/{revision}/restore` | 200       | 按当前 `baseRevision` 将历史标题与正文恢复为新修订                         |
| `GET /api/v1/document-tree`                               | 200       | 返回当前用户全部页面的平铺树数组                                           |
| `PUT /api/v1/document-tree/{id}/position`                 | 200       | 移动或重排页面，返回完整平铺树                                             |
| `POST /api/v1/documents/{id}/trash`                       | 200       | 按 baseRevision 软删除单篇，返回新修订文档                                 |
| `GET /api/v1/trash?page=1&pageSize=20`                    | 200       | data为items/total/page/pageSize，准确回收站分页                            |
| `POST /api/v1/trash/{id}/restore`                         | 200       | 从回收站恢复为根，返回新修订文档                                           |
| `GET /api/v1/tags?limit=50`                               | 200       | 私有标签数组                                                               |
| `POST /api/v1/tags`                                       | 201       | 创建标签，Location 指向标签资源                                            |
| `GET /api/v1/tags/{id}`                                   | 200       | 读取自己的单个标签                                                         |
| `PUT /api/v1/tags/{id}`                                   | 200       | 改名，返回标签                                                             |
| `DELETE /api/v1/tags/{id}`                                | 200       | 删除标签并清关联，data 为 null                                             |
| `GET /api/v1/documents/{id}/tags`                         | 200       | 活动文档的标签数组                                                         |
| `PUT /api/v1/documents/{id}/tags`                         | 200       | 整集合替换，最多 20 个唯一标签                                             |
| `GET /api/v1/tags/{id}/documents?limit=50`                | 200       | 标签下活动文档摘要                                                         |
| `POST /api/v1/assets/uploads`                                     | 201       | JSON准备直传票据，返回稳定ID与Location                              |
| `GET /api/v1/assets/{id}`                                 | 200       | 私有附件元数据                                                             |
| `GET /api/v1/assets/{id}/content`                         | 200       | 私有原始字节，非 JSON 包装                                                 |
| `GET /api/v1/documents/{id}/attachments`                  | 200       | 当前活动文档的附件元数据数组                                               |
| `GET /api/v1/documents/{id}/content-assets`               | 200       | 当前正文引用资源的元数据数组，首现保序去重                                 |
| `POST /api/v1/documents/{id}/attachments`                 | 200       | 绑定自己的已上传附件，重复绑定幂等                                         |
| `DELETE /api/v1/documents/{id}/attachments/{assetId}`     | 200       | 只解绑，data 为 null                                                       |
| `GET /health/ready`                                       | 200 / 503 | 应用、PostgreSQL 和 Redis 的就绪状态                                       |
| `GET /health/liveness`                                    | 200 / 503 | 应用存活状态                                                               |

健康接口成功为 `{"status":"UP"}`，失败使用 Actuator 健康结构，不套用业务错误结构。健康详情不公开；`env`、`configprops`
等敏感运维入口未暴露。readiness 不探测 S3 对象存储或模型；需用实际业务请求验证其可用性。

## 身份与会话

没有 HTTP 注册、刷新、改密或找回密码接口，也没有默认账号。账号通过本地维护命令初始化；用户名先去除首尾空白并转小写，再满足
`[a-z][a-z0-9_.@-]{2,63}`，可使用含 `@` 的登录名；这只是用户名字符规则，不提供邮箱注册、验证或邮件能力。初始化密码至少 12 个 Java 字符且 UTF-8 长度最多 72 字节，已有账号不会被覆盖。摘要为 BCrypt，cost
12；具体启动入口见[开发指南](development.md)。

登录输入为 `{"username":"owner","password":"..."}`。登录密码只要求非空且 UTF-8 长度不超过 72 字节；未知账号和密码错误都返回
`401 invalid_credentials`，不披露账号是否存在。未知输入字段拒绝。

成功响应例如：

```json
{
  "code": "success",
  "desc": "成功",
  "data": {
    "id": "an-opaque-user-id",
    "username": "owner"
  }
}
```

上述为当前用户接口；登录成功结果的 `data` 包含 `token`、固定为 `Bearer` 的 `tokenType`、`expiresAt` 和 `user`。凭据由
Sa-Token 生成，为随机 64 字符的不透明值，并非 JWT。初始有效期为 2,592,000 秒（30 天），会话存储在
Redis；没有单独的续期接口，但在已认证请求的剩余有效期不足 15 天时由服务端自动按 30 天滑动续期，并通过 `X-Session-Expires-At` 响应头返回新的 UTC 过期时间。每次登录创建独立凭据，允许同时存在多个会话；注销撤销当前凭据。应用进程重启后，只要 Redis
会话仍存在且未过期，凭据仍可使用。

私有业务请求通过 `Authorization: Bearer <token>` 提交身份，不从 Cookie 或请求体读取会话凭据。登录、设备授权挑战/轮询以及
`/api/v1/public/blog/**` 的 GET/HEAD 是明确匿名入口；健康与静态文档不要求登录，`GET /application`
仍需鉴权。用户与文档归属由服务器会话确定，不接受客户端提供 `ownerId`。对外传输使用 HTTPS；登录及受保护 API 响应设置
`Cache-Control: no-store`。客户端不得将凭据放入 URL 或日志。

会话使用官方 Sa-Token Redisson DAO 与 Jackson3 插件，单一 RedissonClient 同时提供共享限流和健康探测。登录限流使用 Redisson
RRateLimiter OVERALL：每个账号 10 次/60 秒、每个直接连接地址 60 次/60 秒尝试，包括成功登录；空闲 5
分钟清理限流器相关键。地址配额先检查，地址已被拒绝时不继续消耗账号配额。该行为按 Redisson 的共享额度实现，不再使用旧 Lua
固定窗口。超限返回 `429 rate_limited` 与 `Retry-After: 60`，该值不是精确剩余等待秒数。地址取 Servlet
的直接远端地址，不解析客户端自报的转发头；反向代理部署应单独确认地址与代理信任配置。

设备授权使用 `POST /api/v1/auth/device/authorize` 创建挑战，`POST /auth/device/token` 在请求体提交一次性 deviceCode
轮询；浏览器登录后通过 inspect/decision 明确允许或拒绝。`GET /auth/devices` 分页读取自己的设备会话，
`POST /auth/devices/{id}/revoke`
只撤销指定设备；既有浏览器会话不受影响。挑战、轮询间隔、到期和一次性消费规则见[设备授权](features/device-authorization.md)。

## 文档与保存

创建请求包含 `title` 和 `content`，可选 `operationId`、`parentId`、`position`；保存包含 `title`、`content` 和 `baseRevision`
，不接受创建专用字段。正文必需，标题缺省或 null 归一为 `""`，去除首尾空白后最多 200 个 Unicode 码点，禁止 ISO
控制字符。保存是整篇替换，标题缺省同样会清空，并非 PATCH。

完整文档响应 `data` 的字段为 `id`、`ownerId`、`title`、`content`、`revision`、`createdAt`、`updatedAt`；Controller 显式用
`ApiResponse<Document>` 承载。列表 `data` 为摘要数组，项仅包含 `id`、`title`、`revision`、`updatedAt`。ID 是不透明字符串，当前生成
UUID；调用方不根据 ID 推断权限。

列表 `limit` 默认 50，范围 1–100；按 `updatedAt DESC, id ASC` 排序。返回空结果为 `data: []`。此文档列表只返回活动文档的前 N
项，没有游标、页码或总数；回收站、收集和发布等分页接口使用 `PageResult` 的 `items / total / page / pageSize`
，历史及全局搜索使用各自的游标页。

创建修订为 1。每次成功保存都增加 1，即使提交内容没有变化；客户端必须提交自己读取的 `baseRevision`。应用先检查当前修订，数据库更新再次以归属、ID
和修订号为条件，防止读取后的并发覆盖。过期或不匹配修订返回 `409 revision_conflict`，不携带服务端正文或当前修订；客户端重新读取后决定如何处理。
`baseRevision` 必填，缺省或 null 为 400。

创建/保存与对应历史快照、纯文本及块/链接/资源投影在同一 PostgreSQL 事务中完成，任一写入失败整体回滚。创建还在同一事务保存父位置与幂等回执：
`operationId` 为可选完整 UUID，同账号相同标识和归一化输入重试返回首次创建的不可变文档快照，仍为 201；不同输入复用标识返回
`409 operation_conflict`。省略标识不去重。客户端应先持久化 operationId 并在网络重试时复用，不能因超时生成新标识。

创建的 `parentId` 缺省/null 为根，指定时须为自己的活动文档；`position` 缺省/null
为目标同级末尾，提供时必须是合法非负插入位置。创建与同账号导航修改共享行锁；父节点、位置或树容量不合法时，正文、历史和回执均不提交。普通保存仍以正文
CAS 保护，没有保存幂等键；超时后应读取当前状态核对。每个成功修订保存一个不可变快照，当前没有历史删除或保留期清理接口。无权限、不存在或已回收的文档都返回
`404 not_found`。

## 搜索

`GET /api/v1/documents/search` 的 `q` 必填，先按 Java `String.strip()` 去除首尾空白，余下为 1–200 个 Unicode 码点；拒绝剩余
ISO 控制字符、U+0000 与孤立 UTF-16 surrogate。`limit` 默认 50，范围 1–100。

标题或当前正文纯文本投影任一包含查询词即匹配。使用 PostgreSQL `strpos(lower(...), lower(q))` 做字面子串匹配，中文可以匹配，英文忽略大小写；
`%`、`_`、反斜杠没有通配含义。按 `updatedAt DESC, id ASC` 返回摘要，不返回正文；归属与活动状态条件始终参与 SQL，无结果为
`data: []`
。没有分词、模糊搜索、排名或历史正文搜索；当前扫描成本随个人文档集合增加，未声称高容量性能。详见[基础搜索](features/search.md)。

## 历史与恢复

历史摘要 `data` 为 `{items,nextCursor}`，按真实 `revision DESC` 分页，`limit` 默认 20、范围 1–100。每项包含
`revision,title,savedAt,contentSchemaVersion`，标记后额外包含 `checkpointedAt,summary`；不是裸数组。`nextCursor`
为首个尚未返回的正整数修订字符串，结束时显式为 null；调用方原样提交后继续读取，非法游标为 400。按修订读取时，`data` 为
`{documentId,revision,title,content,savedAt}`；路径 `revision` 必须是至少 1 的整数。不存在/他人/已回收文档或缺失快照均为
404。

`POST /documents/{id}/versions {baseRevision,summary?}` 标记当前已保存快照，成功 201 并提供 Location。summary strip 后最多
2000 码点，省略为空说明；同修订重复标记返回首次结果，不覆盖原说明，不增加正文修订或修改历史正文。过期修订为 409。检查点由 V12
独立表保存。

恢复请求体为 `{ "baseRevision": 3 }`，字段必填、整数且至少为 1。该值表示已经读取的**当前文档**
修订，不是目标历史修订。恢复复用普通文档保存，返回恢复后的完整 `Document`，例如当前第 3 版恢复第 1 版后产生第 4 版；原快照、文档
ID、归属、创建时间不变。恢复当前版本也增加修订。标题、正文、纯文本投影和新增历史在同一事务中写入，失败回滚；CAS 冲突为
409，不覆盖新内容。

恢复继续重新校验资源归属/用途，当前及新历史的资源引用随正文共同提交。当前没有服务端差异比较、历史删除或清理接口；详见[文档历史与恢复](features/document-history.md)。

## 页面树

`GET /api/v1/document-tree` 的 `data` 是全部当前账号活动文档的平铺数组，每项为 `{id,title,parentId,position}`；根节点的
`parentId` **显式输出 null**，`position` 是从 0 开始的同级连续位置。数组按广度优先输出，同级按位置升序。未组织的新文档自动作为末尾根节点，彼此按
`createdAt ASC, id ASC` 排列；读取不额外写入导航数据。

移动请求为 `{ "parentId": null, "position": 0 }`：`parentId` 为当前账号某文档 ID，缺省或 null 表示根；`position` 必填、整数且不小于
0，表示移除当前节点后在目标同级中的插入位置。跨父可取 0 到目标已有子节点数，同父可取 0 到同级总数减 1；不自动截断越界位置。

移动成功返回本次移动读取快照内的整棵规范化平铺数组，移动节点的后代继续跟随。自身或后代作为父节点、负数/越界位置返回
400；目标文档或父节点不存在/属于其他账号均为 404。同一账号移动在数据库事务中通过账号行锁串行执行，完整导航保存失败则整体回滚；没有客户端树版本或
409 乐观并发协议，后续操作在获得锁后的当前树上重新校验。文档创建、移动及生命周期/关系写入使用同一账号行 `FOR NO KEY UPDATE`
锁串行协调，移动响应基于获得锁后读取的树快照。

当前树入口最多支持每账号 10,000 篇活动文档；查询多取一条检测超额，超过时读取和移动均返回
400，不能截断后组织页面。文档创建同样检查该上限，超额整体回滚；回收站恢复当前不以树上限拒绝恢复。无分页或独立目录；删除/恢复通过下节回收站接口完成。移动不改正文、正文修订、文档修改时间或历史。导航由增量迁移
V2 独立存储，详见[页面树](features/document-tree.md)。

## 回收站

`POST /documents/{id}/trash` 与 `POST /trash/{id}/restore` 均要求 `{ "baseRevision": 当前修订 }`，必填、非 null、整数且至少为
1。前者只接受活动文档，后者只接受已回收文档；不存在、他人或状态不符均为 404。合法状态下陈旧修订或数据库 CAS 失败为 409。

每次成功转换都使 revision 加 1、更新 updatedAt 并追加历史，返回完整
Document；标题、正文、创建时间和搜索文本不变。状态、导航和新快照在同一事务提交。软删除只针对单篇，清除目标与直接孩子的导航，直接孩子成为末尾隐式根、更深后代继续跟随；恢复目标作为根，不重新挂回原孩子。

回收站列表 `data` 为 `{items,total,page,pageSize}`，items 为 `{id,title,revision,trashedAt}` 数组，按
`trashedAt DESC, id ASC`；page 默认 1、范围 1–1000000，pageSize 默认 20、范围 1–100。总量和当前页来自同一 REPEATABLE_READ
快照，空页仍返回准确 total。软删除保留标签与附件关联，正常文档/历史/标签/附件列表入口隐藏它，恢复后重新可见。V3 增加 nullable
trashed_at 和索引，无永久删除或定时清理。详见[回收站](features/trash.md)。

## 标签

标签为 `{id,ownerId,name,createdAt}`，名称 strip 后为 1–50 个 Unicode 码点，拒绝剩余 ISO 控制字符、NUL 和孤立
surrogate。同账号按 PostgreSQL lower(name) 大小写不敏感唯一，重复创建或改名为 `409 tag_exists`
。改名保留标识与创建时间；删除标签只级联清除关联，不删除文档。

文档标签替换体为 `{ "tagIds": ["标签ID"] }`，最多 20 个唯一标签。字段缺省/null、null/空白项、重复或超过上限为 400，`[]`
清空。任一标签缺失或外归属整次为 404，不保存部分集合。文档必须活动且属于当前账号；SQL 继续限定 owner 和
active，替换在账号锁事务内共同删除/插入，失败回滚。

标签数组按 `lower(name), id`；普通标签列表 limit 默认 50、范围 1–100。按标签查文档只返回活动文档摘要，按
`updatedAt DESC, id ASC`，同样默认 50、范围 1–100。无结果为空数组，没有分页。V4
为标签和关联建立复合归属外键。详见[标签](features/tags.md)。

## 私有附件与文档附件列表

附件默认关闭，启用 `backend.asset.enabled=true` 并完整配置私有S3后开放。正常文件上传通过JSON准备票据、客户端原始PUT直达S3、后端确认三步完成：`POST /api/v1/assets/uploads` 返回201；`GET /api/v1/assets/uploads/{id}` 恢复本人票据；`POST /api/v1/assets/uploads/{id}/complete` 返回201附件元数据。准备输入为operationId/fileName/contentType/size/sha256，票据为asset/status/method/url/headers/expiresAt。completed时method/url显式null，不再提供上传能力。

新文件0..6MiB，票据10分钟、每owner20张未过期pending；同操作不同输入409，超额429。SDK签名固定长度、类型和If-None-Match，禁止覆写；S3请求不携带业务Bearer。确认前assets不可见，HEAD和有界实际SHA核验后原子发布；完整规则见[附件](features/assets.md)。multipart请求仍限8MiB供导入，JSON限8MiB，导出ZIP独立20MiB。旧POST/assets代理上传已删除。

元数据 `data` 为 `{id,fileName,contentType,size,sha256,createdAt}`，size 为字节数，sha256 为 64 位小写十六进制 SHA-256。不公开
owner、状态、桶、对象键或访问 URL。文件名最多 255 个码点，不能全为空白，禁止路径分隔符、控制字符、NUL、孤立 surrogate
和单独的 . / ..。媒体类型缺省为 application/octet-stream；提供时只能是无参数的 type/subtype，规范化为小写。

下载始终为 application/octet-stream，附 Content-Disposition: attachment（UTF-8 名称）、Cache-Control:
no-store、X-Content-Type-Options: nosniff，不按上传者媒体类型内联执行。先检查归属，再有界读取并校验长度与
SHA-256，成功才输出字节；依赖访问失败为 503，已有元数据对应对象缺失/损坏为 500。错误继续为业务 JSON。当前使用有界内存缓冲，没有
Range、ETag 条件缓存或预签名下载。

每次上传使用新随机对象键，同名或相同内容也生成新附件；客户端不能指定键。S3 条件新建避免覆盖，SDK 单次尝试。远程 PUT
在数据库事务外，元数据失败先复查是否已经提交，再补偿本次确认新建且未发布的对象；结果不明时可能留下孤立对象，不清理已有文件。V5
保存元数据，字节不进入 PostgreSQL。

文档附件列表与正文分开：POST 体 `{ "assetId": "已上传附件ID" }`，assetId 必填非空白且最多 36 个 UTF-16
单元；文档和附件均须属于当前账号，文档须活动；GET 返回完整元数据数组，按绑定 createdAt、assetId 排序。每篇最多 100
个唯一附件，重复绑定幂等成功，即使已经到上限；到上限再绑新附件为 400。DELETE 只解绑自己的有效附件，关联不存在也幂等
200，不删除字节。缺失/他人附件、他人/已回收文档为 404。

关系写入使用同一账号锁，SQL 继续校验 owner/active，V6
以复合外键保护文档与附件归属。绑定/解绑不改正文修订、修改时间或历史；回收站保留关系，恢复后列表重新可见。通用附件下载只校验附件归属，不依赖文档是否活动。当前唯一原生编辑器协议支持图片、附件、HTML
与图表资源节点，不再解释原型资源块。工作区交换会独立保留手工附件列表；发布模块仅通过当前公开快照清单授权媒体，不开放通用私有
assetId。当前不提供附件永久删除或 GC。详见[私有附件](features/assets.md)
与[文档附件列表](features/document-attachments.md)。

## 当前正文 JSON v4

正式客户端权威正文为 `{ "schemaVersion": 4, "editor": ... }`
，editor直接使用当前Tiptap原生JSON；root字段已删除，即使值为null也拒绝。所有节点、marks与属性按实际编辑器白名单校验并保留显式null/默认值。v4最多64深、50000节点、1048576
UTF-16文本及属性文字、100唯一资源；表格最多100×100且几何完整。正文不接受Markdown字符串或任意未知编辑器JSON。v4 的 marks 是带
type/attrs 的对象，资源节点包括 assetImage、attachment、htmlEmbed、diagram；链接仍为原生 mark 或 internalLink 节点。原生树、属性与显式
null/default 无需经旧版 root 转译，详情见[富文本正文](features/rich-content.md)。保存重新批量验证真实资源归属、filename/MIME/size
声明及用途；HTML 仅接受 text/html 且最多 5 MiB，图表源为 text/plain、预览为 image/png。资源原始字节仍须经过私有附件鉴权。

### 正文请求示例

```json
{
  "title": "第一篇文档",
  "content": {
    "schemaVersion": 4,
    "editor": {
      "type": "doc",
      "content": [
        {
          "type": "paragraph",
          "attrs": {
            "blockId": "paragraph-1"
          },
          "content": [
            {
              "type": "text",
              "text": "正文",
              "marks": [
                {
                  "type": "bold"
                }
              ]
            }
          ]
        }
      ]
    }
  }
}
```

原型版本1–3、未知版本、root字段与字符串marks均不再接受。创建、整篇保存、历史恢复、收集、Markdown与工作区交换只处理同一原生格式；历史功能保留，但不再包含旧格式解释器。V19在当前文档和历史快照上收紧数据库约束，原型数据会使迁移明确失败，不自动转换或删除。

### Markdown 交换

`POST /documents/markdown/preview` 接受 `{markdown}`，必填非 null、允许空串，最多 262144 UTF-16 单元；返回
`{content,warnings}`，content 为原生 v4。预览不写文档、附件或操作记录，不读取 S3 字节或请求远程地址；遇到私有资源 URI 时，按登录
owner 一次批量读取真实元数据，缺失/他人 404，附件能力不可用 503。确认仍通过普通创建或带 baseRevision 的保存重新校验，预览不是写入授权。

`GET /documents/{id}/markdown` 返回 `{documentId,title,revision,markdown,warnings}`，复用活动文档归属检查，不修改修订或历史。两者均套
ApiResponse 并 no-store。CommonMark 及官方删除线、GFM 表格和任务扩展负责实际语法；不执行
HTML、不下载图片，无法无损表示的布局、颜色、HTML/图表状态等保留可读投影并返回固定告警。Markdown 不保留 blockId，精确往返应使用工作区
ZIP 的原生 JSON manifest。详细行为见[Markdown 交换](features/markdown.md)。

## 数据表示与错误

ID 为字符串；修订与 `limit` 为整数，布尔值使用 JSON 布尔值，集合为空时为 `[]`。标题和正文文本拒绝 U+0000 与孤立 UTF-16
surrogate，避免无效 Unicode 进入 PostgreSQL。发生时刻（如 `createdAt`、`updatedAt`、`savedAt`、`trashedAt`、`expiresAt`、
`checkpointedAt`）通过统一 JsonUtils 配置输出 ISO 8601 UTC 字符串，例如 `2026-11-07T00:00:00Z`。收集、发布与设备状态等枚举使用各自
OpenAPI 声明的稳定字符串 code，不依赖 Java 枚举名或中文说明。

未知 JSON 字段被拒绝。JSON 类型严格校验：不接受浮点数转整数、字符串转数字、数字或布尔值转字符串，也不接受基础整数类型的
null。业务错误统一为以下结构，不包含异常类名、请求原文、SQL 或堆栈；`desc` 用于阅读，客户端按稳定 `code` 分支。

```json
{ "code": "revision_conflict", "desc": "文档已更新，请重新读取后保存", "data": null }
```

| HTTP | code                     | 含义                                   |
|------|--------------------------|----------------------------------------|
| 400  | `invalid_input`          | 请求参数、JSON、类型或正文不合法       |
| 401  | `unauthenticated`        | 缺少、过期或已撤销的会话               |
| 401  | `invalid_credentials`    | 用户名或密码错误                       |
| 404  | `not_found`              | 资源不存在或不可访问                   |
| 405  | `method_not_allowed`     | 接口不支持该方法，附 `Allow`           |
| 409  | `revision_conflict`      | 修订不匹配，不能覆盖                   |
| 409  | `tag_exists`             | 同账号标签名称已存在                   |
| 409  | `operation_conflict`     | 相同操作标识已用于不同输入             |
| 428  | `authorization_pending`  | 设备授权尚待浏览器确认                 |
| 429  | `slow_down`              | 设备轮询间隔不足                       |
| 413  | `payload_too_large`      | JSON、multipart 请求或文件超过对应上限 |
| 415  | `unsupported_media_type` | 不支持的请求格式                       |
| 429  | `rate_limited`           | 登录尝试超限                           |
| 503  | `dependency_unavailable` | 被识别为资源访问失败的依赖异常         |
| 500  | `internal_error`         | 其余未处理错误                         |

表中为常见业务码；设备拒绝、到期、已兑换及已决定状态另有明确编码，见 OpenAPI 与设备专题。`account_exists` 是本地初始化用例的
409 业务编码，没有公开 HTTP 初始化接口。依赖故障尚未逐类映射为 503，其他底层异常可能返回 500。除明确匿名入口外，未登录请求
`/api/**` 未知路径也先经过鉴权；有登录态后再由路由返回相应错误，不据匿名路径探测结果推断 API 是否存在。

## 当前边界

现有 Web
已接入原生编辑器与本地草稿、认证/设备、知识导航与全局搜索、历史检查点、资源、收集整理、博客发布及工作区交换。后端的各项边界见下节与功能专题，实际验收以[测试说明](testing.md)
和当次执行报告为准。Agent 协议见[运行说明](agent-runtime.md)；多人协作与附件自动 GC 延后；没有实现任意 Tiptap schema 或任意
Markdown 扩展。OpenAPI 与正文约束继续随实现同步。

## 原生工作区与跨业务接口

完整机器契约见[OpenAPI](../backend-app/src/main/resources/static/openapi.yaml)，端点、字段和错误均需同步真实序列化。

- `GET /navigation` 返回favorites/recent，`PUT /documents/{id}/favorite {favorite}`与`POST /documents/{id}/visit`
  不改变正文revision或历史。
- `GET/PATCH /settings/preferences` 读取/部分更新theme、documentFont、documentWidth；首次默认值不写库，省略保持、显式null拒绝。
- `GET /tags/by-name?name=...` 精确忽略大小写查归属标签，无列表截断；用于并发创建同名冲突后真正取得ID。
- `GET /documents/{id}/backlinks` 返回当前双端归属活动引用及真实源块/上下文；`GET /documents/{id}/outbound-links`
  返回正文原有目标，不探测外部归属存在性。
- `GET /search` 支持文档/收集、标签、子树、时间、实际块定位及跨业务keyset分页，见[搜索](features/search.md)。
- 收集引擎 v2 接口位于 `/api/v1/captures/**`：支持幂等创建（含浏览器扩展 DOM 快照直传与附件尺寸解码）、`view` 视图游标分页/随机漫步、局部即时更新、`user`/`ai` 双源标签、flomo 式时间线轻追记、回收/恢复/永久删除、安全网页快照与封面转存刷新（`/refresh-snapshot`）、异步 AI 理解重跑（`/re-enrich`）及一步转正 `schemaVersion=4` 页面（`/promote-document`），完整契约见[收集引擎 v2](features/captures.md)与[收集接口片段](contracts/capture-openapi.yaml)。
- 发布管理位于 `/publishing/**`：保存站点/文章草稿不公开；预览冻结来源与资料，
  `POST /publishing/publications {previewId,operationId}` 明确确认后生成独立不可变快照，私人原文后续变更不自动同步。站点与文章均有带
  CAS/幂等的 withdrawals；私有标签目录分页，tags/changes 对明确文章集合执行原子 CAS
  改名、合并或删除。见[发布](features/publishing.md)。
- 匿名 GET/HEAD 仅开放 `/public/blog/{siteKey}/**`：站点、文章、标签、归档、搜索与 JSON feed 使用统一响应；feed.xml 与 sitemap
  使用 XML。媒体路径 `/media/{versionId}/{key}` 只授权当前公开快照清单的独立 key，不能用私有 assetId 替代；撤回文章、关闭站点或替换版本后旧媒体
  404。
- `/exchange/imports/preview` 对多 Markdown/HTML 或一个 ZIP 进行无写入预检；`/exchange/imports/confirm` 以相同文件、digest
  与 operationId 确认。资源在事务外上传，页面、历史、投影、层级、标签、手工附件和完成回执同事务提交。上传中/失败不自动重跑，断线通过
  `/exchange/imports/{operationId}` 核对；已上传私有对象可能保留。`POST /exchange/exports` 仅导出明确选页与可选后代，ZIP v2
  manifest 保留完整原生
  JSON、层级、标签、手工附件和资源，导入重建标识与内部链接，不覆盖同名页面。见[工作区交换](features/exchange.md)。

## 对外内容操作

已提供有界内容读取、精确原生块、语义计划预览与CAS/持久幂等提交，完整规则见[对外内容操作](features/content-operations.md)
。同一接口供SDK、CLI和未来Agent使用，不恢复旧compile/changes协议。

## Agent 自动判断类型

Agent 公开接口以 [Agent 运行说明](agent-runtime.md) 与 [OpenAPI](../backend-app/src/main/resources/static/openapi.yaml) 为准。
`POST /api/v1/agent/conversations/{id}/tasks` 的 `kind` 接受 `auto/answer/research/edit/collect/action`，省略仍为 `answer`。
`auto` 的页面和收集卡片可选，去重合计最多5个；`answer` 不接受上下文。

任务快照新增必填字符串 `requestedKind`，取上述六种稳定编码，保留最初提交类型并用于 `operationId` 幂等比较。
`kind` 是当前执行类型：未判断时可为 `auto`，首次执行判断并持久化后为具体类型；后续引导、恢复不重新判断。
SSE 的新事件 `kind_resolved` 沿用既有 envelope、sequence 与重同步规则，其 `payload` 为
`{"kind":"edit","reason":"用户要求修改文章","fallback":false}`。
`kind` 只取五种具体类型，`reason` 为1–200个Unicode码点，`fallback` 为布尔值，表示约束或调用失败时使用回退。

判断请求占用一次模型预算；有上下文不能选择 `answer`，没有已冻结的操作工具不能选择 `action`。
失败、超时或无效输出按“有上下文 → research，否则 answer”回退。类型解析不扩大权限，写入仍遵守原有提案确认与收集授权规则。

### Agent 模型绑定协议

`GET /api/v1/agent/models` 的 `data` 列表项包含 `id`、`name`、`version`、`available` 与必填 `apiStyle`。
`apiStyle` 是字符串枚举 `chat` / `responses`，来自服务端部署配置，不接受客户端按任务覆盖。
切换协议会改变绑定版本指纹；缺省 chat 保留原有指纹。接口不返回密钥、base URL 或 SDK 内部对象。
Responses 每次发送完整上下文并固定 store=false，无 previous_response_id 或托管工具，任务、审批与 SSE 事件语义保持一致。
