# 私有附件 API

[首页](../README.md) / [文档中心](README.md) / 架构与公开契约

> [!NOTE]
> 完整字段与错误 Schema 以服务端 [openapi.yaml](../backend/backend-app/src/main/resources/static/openapi.yaml) 和生成的 `@dontskb/api-client`（`BackendComponents`）为准；预签名策略、配额与对象清理细节见[私有附件实现](../backend/docs/features/assets.md)。

上传走三步直传链路：客户端先向 Java 后端申请一张 10 分钟有效的条件 PUT 票据，再用独立请求把文件字节直接送到 S3，最后通知后端核验并发布。这样做既避免大文件字节反复穿过应用进程，也能确保应用凭据永不发往对象存储。

元数据与上传控制接口均使用 opaque Bearer 鉴权并返回 `{code, desc, data}` JSON 包装；原始内容下载（`/content`）直接返回二进制流。

## 端点一览

| 方法与路径（`/api/v1` 前缀） | 用途与语义 |
| --- | --- |
| `POST /assets/uploads` | 提交 `{operationId, fileName, contentType, size, sha256}` 预登记元数据并申请 10 分钟直传票据（HTTP 201 + `Location`）；新上传上限 `6 MiB`，同账号最多 20 张未过期 `pending` 票据 |
| `GET /assets/uploads/{id}` | 在原 10 分钟窗口内读取同一票据用于断点恢复，不延长原有效期；已完成票据返回 `completed` 且不再返回上传地址 |
| `POST /assets/uploads/{id}/complete` | 服务端在数据库事务外核验 S3 真实对象的长度、MIME 与 SHA-256 后确认发布（HTTP 201）；重复确认幂等返回同一元数据 |
| `GET /assets/{id}` | 读取已确认的本人附件元数据（`{id, fileName, contentType, size, sha256, createdAt}`） |
| `GET /assets/{id}/content` | 校验账号归属与文件完整性后输出原始不可变字节（固定 `Content-Type: application/octet-stream`、`Content-Disposition: attachment`、`Cache-Control: no-store`、`X-Content-Type-Options: nosniff`） |

## 直传安全与恢复约束

- **隔离 S3 直传**：客户端使用独立原始 `fetch` 向票据地址发送 `PUT`（`credentials: "omit"`、禁用重定向与 `referrer`），绝不附带应用 `Authorization` 或 `Cookie`，也不把预签名 URL 写入日志或本地恢复文件。Web 端实现见 [asset-api.ts](../apps/web/src/features/assets/asset-api.ts)。
- **不要拿 412 当上传成功**：如果重试 `PUT` 收到对象存储返回 `412`，只能说明目标键已有对象，不能直接视作业务确认成功，必须核实票据并调用 `/complete` 以服务端确认为准。上传失败或取消时保持原 `assetId`，不覆写已有字节。
- **幂等与断点恢复**：客户端拿到 `prepare` 返回后先记住稳定 `assetId` 再传字节（博客封面在选图时即分配 `operationId`，响应丢失沿同一操作号重试；CLI 在 profile 私有目录写 `0600` 权限恢复记录）。准备、传输与确认全过程均受页面离开保护覆盖。
- **跨模块复用边界**：图片、普通附件、HTML 作品和图表都共用这一套私有字节接口；正式正文与历史只保存 `assetId` 和展示属性，不保存票据。正文引用、手工附件列表和运维 CORS/备份规则见[媒体操作与资源生命周期](media-operations.md)与[生产运维手册](operations.md)。
