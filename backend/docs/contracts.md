# HTTP 与正文契约

[首页](../../README.md) / [后端文档](README.md) / 架构与决策

> [!NOTE]
> [服务端 OpenAPI 3.1](../backend-app/src/main/resources/static/openapi.yaml) 定义客户端使用的 HTTP 接口。运行时可读取 `GET /openapi.yaml`。旧分域 YAML 仅供追溯，生成客户端时使用服务端文件。

## 响应包装与协议例外

业务接口统一位于 `/api/v1`。所有业务 JSON Controller 显式返回 `ApiResponse<T>`，结构固定为 `{"code": "...", "desc": "...", "data": ...}`，并保留真实 HTTP 状态码：

- 成功固定为 `code: "success"`、`desc: "成功"`；无数据响应显式输出 `"data": null`。
- 失败使用稳定业务错误码，`"data"` 显式为 `null`，不返回异常类名、SQL 或堆栈。
- 禁止使用 `ResponseEntity`、裸实体/集合或全局隐式包装。

以下五类接口为明确的协议例外，不套 `ApiResponse`：

1. **二进制下载与导出**：私有附件下载（`/api/v1/assets/{id}/content`）、博客预览/公开媒体、工作区 ZIP 导出通过 `void HttpServletResponse` 直接输出字节；出错时仍返回标准错误 JSON。
2. **XML 订阅与站点地图**：公开博客 `feed.xml`、`sitemap.xml` 及分页 sitemap 返回 XML。
3. **认证 SSE 事件流**：`GET /api/v1/agent/conversations/{id}/events` 输出 `text/event-stream`。
4. **服务端渲染页面**包括博客 `/blog/{siteKey}`、预览 `/blog-preview/**` 与单篇分享 `/s/{token}`。
5. **健康检查与静态 OpenAPI**：`/health/ready`、`/health/liveness` 返回 Actuator JSON（成功为 `{"status":"UP"}`，不公开 `show-details`），`/openapi.yaml` 返回静态文件。

请求体上限方面：JSON 请求体由 `RequestBodyLimit` 统一限制为 `8 MiB`（同时校验声明长度与实际读取字节，防止分块传输绕过）；multipart 总请求上限 `8 MiB`，单文件附件直传上限 `6 MiB`，工作区导出 ZIP 上限 `20 MiB`。

## 公开接口总览

完整请求体、响应字段、枚举值与查询参数以 [openapi.yaml](../backend-app/src/main/resources/static/openapi.yaml) 为准。下文按业务域索引常用端点。

### 健康、应用元数据与工作区活动

| 方法与路径 | 成功状态 | 说明 |
| --- | --- | --- |
| `GET /health/ready` | 200 / 503 | 应用、PostgreSQL 与 Redis 就绪状态（不探测 S3 或模型） |
| `GET /health/liveness` | 200 / 503 | 应用进程存活状态 |
| `GET /api/v1/application` | 200 | 读取可信 Web 部署元数据（需鉴权，不暴露中间件配置） |
| `GET /api/v1/workspace/activity` | 200 | 汇总登录账号在指定自然日范围内的写作、收集与 Agent 活动及 Token 小计 |
| `GET /api/v1/workspace/activity/day` | 200 | 分页读取指定自然日有活动且当前可访问的页面、收集与会话明细 |

### 认证、设备授权与账号偏好

| 方法与路径 | 成功状态 | 说明 |
| --- | --- | --- |
| `POST /api/v1/auth/login` | 200 | 用户名与密码登录，返回不透明 Bearer 凭据、过期时刻与用户 |
| `GET /api/v1/auth/me` | 200 | 读取当前用户 `id` 与 `username` |
| `POST /api/v1/auth/logout` | 200 | 撤销当前请求所持会话，`data: null` |
| `POST /api/v1/auth/device/authorize` | 201 | 匿名创建 10 分钟设备授权挑战 |
| `POST /api/v1/auth/device/token` | 200 | 按 5 秒间隔轮询并一次性兑换设备会话 |
| `POST /api/v1/auth/device/inspect` | 200 | 登录后核对设备名称与挑战状态 |
| `POST /api/v1/auth/device/decision` | 200 | 登录后明确允许或拒绝设备授权 |
| `GET /api/v1/auth/devices` | 200 | 分页列出当前账号已授权设备元数据 |
| `POST /api/v1/auth/devices/{id}/revoke` | 200 | 撤销单个设备会话 |
| `GET /api/v1/settings/preferences` | 200 | 读取账号主题、字体与正文宽度偏好（首次默认值不落库） |
| `PATCH /api/v1/settings/preferences` | 200 | 部分更新账号偏好（省略保持，显式 `null` 拒绝） |

### 知识文档、正文操作、组织与交换

| 方法与路径 | 成功状态 | 说明 |
| --- | --- | --- |
| `GET /api/v1/documents` | 200 | 列出本人最近更新的活动文档摘要数组（`limit` 1~100，默认 50） |
| `POST /api/v1/documents` | 201 | 创建文档并可选指定父节点、位置与幂等 `operationId` |
| `GET /api/v1/documents/{id}` | 200 | 读取本人完整活动文档 |
| `PUT /api/v1/documents/{id}` | 200 | 按 `baseRevision` 整篇替换保存标题与正文 |
| `GET /api/v1/documents/{id}/content` | 200 | 同一修订上有界读取正文（默认 `text`/12,000，支持游标续读） |
| `GET /api/v1/documents/{id}/blocks/{blockId}` | 200 | 精确读取单个完整原生块及直接父身份 |
| `POST /api/v1/documents/{id}/edits/preview` | 200 | 语义编辑计划无写入预览，返回候选与 digest |
| `POST /api/v1/documents/{id}/edits/commit` | 200 | 摘要校验、CAS 与持久幂等语义编辑提交 |
| `POST /api/v1/documents/markdown/preview` | 200 | Markdown 转原生 v4 正文与告警（不写库、不访问外网） |
| `GET /api/v1/documents/{id}/markdown` | 200 | 导出活动文档当前修订为 Markdown 与告警 |
| `GET /api/v1/documents/{id}/versions` | 200 | 游标分页读取真实修订倒序历史摘要 |
| `POST /api/v1/documents/{id}/versions` | 201 | 对当前已保存修订标记独立手工检查点（不增加正文修订） |
| `GET /api/v1/documents/{id}/versions/{revision}` | 200 | 读取不可变历史快照 |
| `POST /api/v1/documents/{id}/versions/{revision}/restore` | 200 | 按当前 `baseRevision` 将指定历史快照恢复为新修订 |
| `GET /api/v1/document-tree` | 200 | 读取本人全部活动文档的广度优先平铺页面树（上限 10,000 篇） |
| `PUT /api/v1/document-tree/{id}/position` | 200 | 移动页面并重排同级顺序，返回规范化平铺树 |
| `GET /api/v1/navigation` | 200 | 读取全量收藏与最近 20 篇访问（仅活动文档） |
| `PUT /api/v1/documents/{id}/favorite` | 200 | 更新收藏状态（不改正文修订或历史） |
| `POST /api/v1/documents/{id}/visit` | 200 | 记录最近访问（不改正文修订或历史） |
| `GET /api/v1/documents/{id}/backlinks` | 200 | 读取双端归属活动页面的入站引用 |
| `GET /api/v1/documents/{id}/outbound-links` | 200 | 读取当前正文出站引用（不探测外部目标存在性） |
| `POST /api/v1/documents/{id}/trash` | 200 | 按 `baseRevision` 软删除单篇文档 |
| `GET /api/v1/trash` | 200 | 分页列出回收站（`PageResult`） |
| `POST /api/v1/trash/{id}/restore` | 200 | 按 `baseRevision` 恢复为根文档 |
| `GET /api/v1/tags` / `POST /api/v1/tags` | 200 / 201 | 列出或创建私有标签 |
| `GET /api/v1/tags/by-name` | 200 | 按忽略大小写完整名称精确查询归属标签（无列表截断） |
| `GET/PUT/DELETE /api/v1/tags/{id}` | 200 | 读取、改名或删除标签（删除级联清关联） |
| `GET/PUT /api/v1/documents/{id}/tags` | 200 | 读取或整集合替换文档标签（上限 20 个唯一标签） |
| `GET /api/v1/tags/{id}/documents` | 200 | 列出标签下的活动文档摘要 |
| `GET /api/v1/search` | 200 | 跨文档与收集的有界游标搜索（`scope=all\|documents\|captures`） |
| `POST /api/v1/exchange/imports/preview` | 200 | 多 Markdown/HTML 或单个 ZIP 离线导入预检 |
| `POST /api/v1/exchange/imports/confirm` | 201 | 校验输入摘要后原子批量新建导入页面 |
| `GET /api/v1/exchange/imports/{operationId}` | 200 | 断线后查询本人导入回执 |
| `POST /api/v1/exchange/exports` | 200 | 导出所选活动页面及可选后代为含原生 JSON 与 Markdown 的 ZIP |

### 私有附件与文档附件

需设置 `backend.asset.enabled=true` 并完整配置 S3 后开放：

| 方法与路径 | 成功状态 | 说明 |
| --- | --- | --- |
| `POST /api/v1/assets/uploads` | 201 | 准备短时预签名条件直传票据（10 分钟有效，每账号上限 20 张 pending） |
| `GET /api/v1/assets/uploads/{id}` | 200 | 恢复本人未完成上传票据 |
| `POST /api/v1/assets/uploads/{id}/complete` | 201 | 核验实际 S3 长度与 SHA-256 后原子发布附件元数据 |
| `GET /api/v1/assets/{id}` | 200 | 读取私有附件元数据 |
| `GET /api/v1/assets/{id}/content` | 200 | 下载私有原始字节（非 JSON 包装，`attachment` 下载头） |
| `GET /api/v1/documents/{id}/content-assets` | 200 | 读取当前活动正文引用资源的元数据（首现保序去重） |
| `GET/POST /api/v1/documents/{id}/attachments` | 200 | 列出或幂等绑定文档手工附件（上限 100 个） |
| `DELETE /api/v1/documents/{id}/attachments/{assetId}` | 200 | 解绑手工附件（保留原始字节） |

### 收集箱

| 方法与路径 | 成功状态 | 说明 |
| --- | --- | --- |
| `POST /api/v1/captures` / `GET /api/v1/captures` | 201 / 200 | 幂等创建收集卡片（含扩展 `clientSnapshot`）；按视图游标分页或随机漫步 |
| `GET /api/v1/captures/tags` / `GET /api/v1/captures/stats` | 200 | 列出未回收卡片标签计数与各视图统计 |
| `GET/PATCH/DELETE /api/v1/captures/{id}` | 200 | 读取详情（含主文 Markdown 与全部追记）、局部更新或永久删除已回收卡片 |
| `POST /api/v1/captures/{id}/tags` / `DELETE .../tags/{name}` | 200 | 添加用户标签（覆盖升级同名 `ai` 标签）或移除标签 |
| `POST/PATCH/DELETE /api/v1/captures/{id}/entries*` | 201 / 200 | 新增、编辑或删除卡片轻追记 |
| `POST /api/v1/captures/{id}/trash` / `restore` | 200 | 移入回收站或恢复卡片 |
| `POST /api/v1/captures/{id}/refresh-snapshot` / `re-enrich` | 200 | 重新排队抓取安全网页快照与封面，或重跑 AI 理解（不改 `user` 标签） |
| `POST /api/v1/captures/{id}/promote-document` | 201 | 一步将收集卡片转正为知识库 `schemaVersion=4` 页面 |

### 博客发布管理与公开只读接口

| 方法与路径 | 成功状态 | 说明 |
| --- | --- | --- |
| `GET/PUT /api/v1/publishing/site` | 200 | 读取或保存博客站点配置 |
| `POST /api/v1/publishing/site/previews` / `withdrawals` | 200 | 预览或撤回站点公开状态 |
| `GET /api/v1/publishing/sources/{id}` / `posts` | 200 | 查询源文章发布状态与博客文章列表 |
| `POST /api/v1/publishing/metadata-suggestions` | 200 | 使用账号默认模型建议博客发布资料 |
| `POST /api/v1/publishing/posts/drafts` | 200 | 保存博客文章草稿 |
| `POST /api/v1/publishing/previews` / `GET .../previews/{id}` | 201 / 200 | 创建或读取冻结发布预览 |
| `GET /api/v1/publishing/previews/{id}/media/{key}` | 200 | 读取预览冻结媒体（二进制） |
| `POST /api/v1/publishing/publications` | 201 | 明确确认预览并生成独立不可变公开快照 |
| `POST /api/v1/publishing/posts/{id}/withdrawals` | 200 | 撤回已发布文章 |
| `GET /api/v1/publishing/tags` / `POST .../tags/changes` | 200 | 完整发布标签目录分页与原子 CAS 批量改名/合并/删除 |
| `GET /api/v1/public/blog/{siteKey}/{site,posts,posts/{slug},tags,archive,search,feed}` | 200 | 匿名只读公开博客 JSON 接口 |
| `GET /api/v1/public/blog/{siteKey}/{feed.xml,sitemap.xml,sitemap/{page}.xml}` | 200 | 匿名只读 RSS 与 Sitemap XML |
| `GET /api/v1/public/blog/{siteKey}/media/{versionId}/{key}` | 200 | 仅放行当前公开版本清单中的独立媒体 key（二进制） |

### 单篇分享

管理接口使用账号 Bearer。每篇文章有独立的开关、有效期和修订号。

| 方法与路径 | 行为 |
| --- | --- |
| `GET /api/v1/shares` | 列出本账号的分享记录与源文档状态 |
| `GET /api/v1/shares/documents/{documentId}` | 查询单篇配置，尚未分享时 `data` 为 null |
| `PUT /api/v1/shares/documents/{documentId}` | 开启、关闭或变更有效期。`keep` 仅适用于已有记录，`never` 清除到期时间，`until` 需传入未来的 `expiresAt` |
| `POST /api/v1/shares/documents/{documentId}/rotate` | 更换分享令牌，旧地址失效 |
| `DELETE /api/v1/shares/documents/{documentId}` | 删除分享记录，保留源文档 |

匿名阅读页 `/s/{token}` 按有效令牌读取最新保存内容。无效、过期、关闭或源文档在回收站时均返回 404。分享令牌仅用于公开阅读，切勿将应用会话放入链接。详见[分享服务](../blog/src/main/java/com/donts/backend/blog/application/share/DocumentShareService.java)。

### 个人 Agent 接口

Agent 所有接口位于 `/api/v1/agent`，模型协议仅支持无状态 `responses` 与原生 `gemini`，会话消息与任务统一通过 `/conversations/{id}/messages` 受理。

| 能力分组 | 方法与路径 | 说明 |
| --- | --- | --- |
| 账号设置与模型目录 | `GET/PUT /approval-settings`、`GET/PUT /execution-settings`、`GET/PUT /service-settings/{provider}` | 默认审批模式、执行预算额度、工具服务（Tavily / E2B / Outbound Proxy）设置 |
| 模型服务商与配置 | `GET/POST /model-providers`、`PUT /model-providers/{providerId}`、`POST .../archive`、`GET/POST /model-profiles`、`PUT /model-profiles/{profileId}`、`PUT /model-profiles/default`、`POST .../archive`、`GET/PUT /conversations/{conversation}/model` | 管理 `responses` / `gemini` 服务商、个人模型配置、默认选择与会话级切换 |
| 会话与消息受理 | `GET/POST /conversations`、`PUT /conversations/{id}/title`、`PUT .../approval-mode`、`PUT .../reasoning-effort`、`POST .../compactions`、`POST .../forks`、`GET .../snapshot`、`POST .../messages`、`GET .../references`、`GET .../events` | 会话目录（最近 50 个）、标题/审批模式切换、手动上下文压缩、分支对话、一致快照、统一消息/任务入口、历史引用检索与认证 SSE |
| 任务执行、子任务与队列 | `GET /context-documents`、`GET /tasks/{id}/workspace`、`GET /tasks/{id}/execution-items`、`GET .../execution-items/{itemId}`、`GET /tasks/{id}/delegated/{childId}`、`POST .../delegated/{childId}/cancel`、`GET /tasks/{id}/messages`、`GET /tasks/{id}/materials/{materialId}`、`PATCH /tasks/{id}`、`POST /tasks/{id}/queue-action`、`POST /tasks/{id}/cancel` | 上下文文档候选、任务工作区、执行项时间线、派生子任务按需详情与单停、闭合消息/冻结材料读取、排队编辑/撤回/补入与取消 |
| 审批、确认与回执 | `GET /proposals/{id}`、`POST /proposals/{id}/{confirm,authorize-mcp,reject,respond}`、`GET /operations/{operationId}` | 不可变提案详情、文章/收集确认、MCP 授权批准、拒绝、`ask_user` 用户回复与权威操作回执核实 |
| 定时任务 | `GET /schedules`、`GET /schedules/runs`、`GET /conversations/{id}/schedules`、`POST /conversations/{id}/schedules/{scheduleId}/changes` | 跨会话计划与运行分页查询、会话内计划读取与 CAS 变更 |
| 收集授权与个人记忆 | `GET/POST /conversations/{id}/capture-grants`、`DELETE /capture-grants/{id}`、`GET/DELETE /memories`、`PATCH/DELETE /memories/{id}`、`GET/PUT /memory-settings`、`GET/PUT /embedding-settings`、`POST /embedding-settings/test` | 会话收集授权、个人记忆、记忆回顾与向量检索配置 |
| MCP 连接与 OAuth | `GET /connection-options`、`GET/POST /connections`、`POST /connections/{id}/{probe,oauth/start}`、`DELETE /connections/{id}`、`GET /connections/{id}/grants`、`DELETE /connection-grants/{id}`、`GET /mcp/oauth/callback` | 远程 MCP 目录、探测、OAuth/PKCE 浏览器回调与资源授权管理 |
| 个人技能与沙箱能力 | `GET/POST /skills`、`GET/PUT/DELETE /skills/{id}`、`GET /skills/{id}/files`、`PATCH /skills/{id}/enabled`、`POST /skills/{import,inspect-url,import-url}`、`GET /sandbox/capabilities` | 内置与自定义 `SKILL.md` / `.zip` / URL 导入、按需单文件读取、增量增删更新，以及 E2B 沙箱就绪状态 |

## 身份与会话

无 HTTP 注册、改密或令牌刷新接口，也没有默认账号；账号仅通过本地维护命令初始化。用户名去除首尾空白并转小写后须匹配 `[a-z][a-z0-9_.@-]{2,63}`；初始化密码至少 12 个 Java 字符且 UTF-8 长度不超过 72 字节，使用 BCrypt（cost 12）存储摘要。登录校验未知账号与错误密码统一返回 `401 invalid_credentials`。

登录成功返回随机 64 字符不透明 Sa-Token Bearer 凭据（非 JWT），存储于 Redis（官方 Sa-Token Redisson DAO + Jackson 3）。初始有效期 30 天（`2,592,000` 秒）；在已认证请求剩余有效期不足 15 天时由服务端自动按 30 天滑动续期，并通过 `X-Session-Expires-At` 响应头返回新 UTC 过期时刻。私有请求仅接受 `Authorization: Bearer <token>`，不读取 Cookie 或请求体凭据，并附带 `Cache-Control: no-store`。

登录限流使用 Redisson `RRateLimiter` OVERALL 模式：每直接来源地址 60 次/60 秒（先检查）、每账号 10 次/60 秒（包含成功登录），空闲 5 分钟清理关联键；超限返回 `429 rate_limited` 与 `Retry-After: 60`。设备授权流程见 [设备授权](features/device-authorization.md)。

## 文档保存、页面树与并发控制

### 文档与修订 CAS

创建请求接受 `title`、`content` 及可选 `operationId`、`parentId`、`position`；保存请求接受 `title`、`content` 与必填整数 `baseRevision`（整篇替换，非 PATCH）。标题去除首尾空白后上限 200 个 Unicode 码点，拒绝 ISO 控制字符。创建修订为 1，每次成功保存递增 1；过期或并发不匹配修订返回 `409 revision_conflict`（不附带服务端正文）。

创建与保存均在同一 PostgreSQL 事务内同步写入正文、不可变历史快照、搜索纯文本、块/链接/资源投影及（创建时的）导航与幂等回执。提供 `operationId`（UUID）重试创建时，相同归一化输入返回首次创建的 201 快照，不同输入复用标识返回 `409 operation_conflict`。

### 咨询锁与业务边界

- **跨模块咨询锁**：文档创建、页面树移动、回收站状态转换、标签集合替换、文档附件绑定与导入回执在事务内通过 `OwnerLockApi` 获取 `"knowledge"` 作用域事务级咨询锁（`pg_advisory_xact_lock`），关联记录由[应用事务](architecture.md#删除一个标签谁负责清理关联)维护。
- **页面树**：`GET /api/v1/document-tree` 返回广度优先平铺数组（根节点 `parentId` 显式输出 `null`），单账号上限 10,000 篇活动文档，超过时查询与移动均返回 400。
- **回收站**：列表返回 `PageResult`（`items/total/page/pageSize`，`page` 1~1,000,000，`pageSize` 1~100），总数与当页取自同一 `REPEATABLE_READ` 快照。软删除与恢复均要求 `baseRevision` CAS 并产生新历史修订。
- **标签与附件**：标签按 `(owner_id, lower(name))` 大小写不敏感唯一（冲突返回 `409 tag_exists`），单篇文档上限 20 个标签；手工附件单篇上限 100 个，解绑不删除原始字节。
- **附件直传**：预签名票据 10 分钟有效，每账号最多 20 张未过期 `pending` 票据（超限 429）；签名固定 `Content-Length`、`Content-Type` 与 `If-None-Match` 禁止覆写，S3 请求不携带业务 Bearer。下载统一输出 `application/octet-stream`、`Content-Disposition: attachment`、`Cache-Control: no-store` 与 `X-Content-Type-Options: nosniff`。

## 原生正文 JSON v4

权威正文结构为 `{ "schemaVersion": 4, "editor": ... }`，`editor` 直接承载 Tiptap 原生 JSON；历史原型正文、未知版本与 `root` 字段均直接拒绝。整篇约束为深度 64、50,000 节点、1,048,576 UTF-16 单元、100 个唯一资源与最大 100x100 表格；资源节点（`assetImage`、`attachment`、`htmlEmbed`、`diagram`）在写入与历史恢复时批量校验归属与声明（HTML 上限 `5 MiB` 且仅限 `text/html`，图表源 `text/plain`、预览 `image/png`）。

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

Markdown 预览（`POST /api/v1/documents/markdown/preview`）上限 262,144 UTF-16 单元，不落库也不请求外网；完整规则见 [原生富文本正文](features/rich-content.md) 与 [Markdown 交换](features/markdown.md)。

## 数据表示与错误码

ID 为不透明字符串，修订与分页参数为整数，发生时刻统一为 ISO 8601 UTC 字符串（例如 `2026-11-07T00:00:00Z`），状态枚举使用 OpenAPI 声明的稳定小写字符串 `code`。文本拒绝 `U+0000` 与孤立 UTF-16 surrogate，JSON 严格拒绝未知字段与标量隐式转换。

当前 `common.error.ErrorCode` 定义的全部对外错误码如下：

| HTTP | code | 含义 |
| --- | --- | --- |
| 400 | `invalid_input` | 请求参数、JSON 结构、类型或正文不合法 |
| 400 | `device_authorization_expired` | 设备授权挑战已过期 |
| 400 | `device_authorization_consumed` | 设备授权挑战已兑换，须重新发起 |
| 401 | `unauthenticated` | 缺少、过期或已撤销的会话 |
| 401 | `invalid_credentials` | 用户名或密码错误 |
| 403 | `device_authorization_denied` | 用户已拒绝该设备授权 |
| 404 | `not_found` | 资源不存在、已回收或不属于当前账号 |
| 405 | `method_not_allowed` | 接口不支持该 HTTP 方法，响应附带 `Allow` |
| 409 | `revision_conflict` | 文档或配置修订不匹配，不能覆盖 |
| 409 | `document_revision_conflict` | Agent 目标文章在受理或应用前已更新 |
| 409 | `tag_exists` | 同账号已存在同名标签 |
| 409 | `operation_conflict` | 同一 `operationId` 被用于不同输入或状态冲突 |
| 409 | `preview_mismatch` | 提交计划与已预览摘要不一致，须重新预览 |
| 409 | `device_authorization_decided` | 设备授权请求已有决定，不可覆盖 |
| 409 | `account_exists` | 本地初始化账号已存在（非公开 HTTP 入口） |
| 409 | `agent_document_draft_scope` | 文档草稿候选与受理选定的类型、目标或修订不符 |
| 409 | `agent_vision_required` | 任务包含图片但所选模型不支持图像输入 |
| 409 | `agent_budget_exhausted` | 当前任务或预算轮次额度已用尽 |
| 409 | `agent_lease_lost` | 后台任务执行租约已失效或被接管 |
| 409 | `scope_required` | 上下文可能超出模型窗口，须缩小读取范围 |
| 409 | `agent_resync_required` | SSE 增量事件已超过 7 天保留期，须重拉快照 |
| 410 | `agent_result_expired` | 折叠的大体积只读工具原始结果已过期 |
| 413 | `payload_too_large` | JSON、multipart 请求或单文件超过对应上限 |
| 415 | `unsupported_media_type` | 不支持的请求 `Content-Type` |
| 428 | `authorization_pending` | 设备授权尚待浏览器确认 |
| 429 | `slow_down` | 设备轮询间隔不足 |
| 429 | `rate_limited` | 登录尝试或直传票据配额超限 |
| 500 | `internal_error` | 其余未分类服务端错误 |
| 502 | `publishing_suggestion_failed` | 模型未能生成合法的博客发布资料建议 |
| 503 | `agent_model_unavailable` | 个人模型尚未配置或不可用 |
| 503 | `dependency_unavailable` | 已识别的下游存储或依赖服务暂不可用 |

除明确匿名入口外，未登录访问 `/api/**` 下的任意未知路径也会先返回 `401 unauthenticated`，避免匿名探测端点存在性。

## 衍生客户端同步

修改 `backend/backend-app/src/main/resources/static/openapi.yaml` 后，在仓库根目录运行：

```bash
corepack pnpm --filter @dontskb/api-client backend:generate --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"
```

同步更新 `@dontskb/api-client` 中的 OpenAPI 镜像与生成的 TypeScript 类型声明，禁止手改生成文件。
