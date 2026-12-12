# 私有附件 API

[首页](../README.md) / [文档中心](README.md) / 架构与公开契约

你给 [Pi Agent 笔记](examples/pi-agent-loop.md)插入一张日志截图。开发者工具里已经出现一次成功的 `PUT`，手机上却看不到图。先看这个请求发给了谁。

**对象存储收到文件、Java 确认附件、文章保存图片引用，分别有自己的回执。** 停在前两步时，另一台设备读到的正文里还没有这张图。

![客户端申请票据，向对象存储上传文件，回到 Java 确认附件，最后保存带图片的文章。](assets/asset-upload.svg)

## 这张图走到了哪一步

| 已经看到的结果 | 能确定什么 | 下一步 |
| --- | --- | --- |
| 申请票据返回 `data.asset.id` | 这次上传有了固定 ID | 记住 ID。票据是 `pending` 时，按 `url`、`method`、`headers` 上传 |
| 对象存储接受 `PUT` | 文件已送达 | 通知 Java 核验真实大小、类型与 SHA-256 |
| `/complete` 返回附件元数据 | 文件已确认，当前账号可读 | 将 ID 写入图片块，提交[正文保存](document-save.md) |
| 保存响应带回新 `data.revision` | 文章已引用该图 | 其他设备重读这一版。已发布博客需[重新发布](personal-blog.md) |

<details>
<summary>展开申请票据的 JSON 和上传时的请求头规则</summary>

向 `POST /api/v1/assets/uploads` 发送文件描述。下面的文件大小和摘要是示例值，实际上传前要对所选文件的原始字节计算 SHA-256。

<!-- openapi POST /api/v1/assets/uploads -->
```json
{
  "operationId": "00000000-0000-4000-8000-000000000021",
  "fileName": "pi-loop.png",
  "contentType": "image/png",
  "size": 32841,
  "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
}
```

申请、查询、确认和私有下载都向 Java 发送应用 Bearer。直传使用独立请求，只带票据要求的上传头，关闭凭据、重定向和来源页传递。预签名地址只用于本次传输，不能写进日志、正文或恢复记录。

</details>

## 断网后从哪里继续

- **还没收到票据。** 同一个文件选择沿用原 `operationId` 与原始输入重试。重新选文件时生成新的操作号。
- **知道附件 ID，确认响应丢了。** 先用 `GET /api/v1/assets/{id}` 核对文件名、大小和摘要。若已确认，直接复用。返回 404 再查原票据。仍有效就沿用它，已过期或缺失时再申请。鉴权错误和服务故障要先处理原因。
- **重传文件得到 412。** 对象键上已有文件，仍需调用 `/complete` 核验。校验失败时保留本机原件，不覆盖原对象。
- **文章保存返回 409。** 回到文章处理修订冲突，保留已确认的附件 ID。再次上传文件解决不了正文冲突。

[Web 上传入口](../apps/web/src/features/assets/asset-api.ts)调用[共享直传实现](../packages/api-client/src/backend-upload.ts)。可以对照[恢复测试](../packages/api-client/tests/unit/backend-upload.test.ts)和[后端核验](../backend/asset/src/main/java/com/donts/backend/asset/application/upload/DirectUploadService.java)读这一段。

## 端点一览

| 方法与路径 | 用途与语义 |
| --- | --- |
| `POST /api/v1/assets/uploads` | 提交 `{operationId, fileName, contentType, size, sha256}` 预登记元数据并申请 10 分钟直传票据（HTTP 201 + `Location`）；新上传上限 `6 MiB`，同账号最多 20 张未过期 `pending` 票据 |
| `GET /api/v1/assets/uploads/{id}` | 在原 10 分钟窗口内读取同一票据用于断点恢复，不延长原有效期；已完成票据返回 `completed` 且不再返回上传地址 |
| `POST /api/v1/assets/uploads/{id}/complete` | 服务端在数据库事务外核验 S3 真实对象的长度、MIME 与 SHA-256 后确认发布（HTTP 201）；重复确认幂等返回同一元数据 |
| `GET /api/v1/assets/{id}` | 读取已确认的本人附件元数据（`{id, fileName, contentType, size, sha256, createdAt}`） |
| `GET /api/v1/assets/{id}/content` | 校验账号归属与文件完整性后输出原始不可变字节（固定 `Content-Type: application/octet-stream`、`Content-Disposition: attachment`、`Cache-Control: no-store`、`X-Content-Type-Options: nosniff`） |

元数据与上传控制使用 `{code, desc, data}`，原始下载直接返回二进制。完整字段见 [OpenAPI](../backend/backend-app/src/main/resources/static/openapi.yaml)。[媒体引用与清理](media-operations.md)讲删除图片后的保留规则，[后端附件实现](../backend/docs/features/assets.md)讲票据、配额与清理任务。
