# 附件 API

应用 API 的前缀为 `/api/v1`，以下接口均使用访问 JWT 的 Bearer 请求头，并检查当前会话和工作区。客户端类型由 `packages/api-client/openapi.json` 生成，不能将临时读取地址保存进正文或数据库；正文只保存 `assetId`。

| 接口 | 请求 | 成功响应 |
| --- | --- | --- |
| `GET /assets/config` | 无 | `200 { directUpload: boolean }` |
| `POST /assets/uploads` | JSON `{ filename, mimeType, size }` | `201 { assetId, uploadUrl, method: "PUT", headers, expiresAt }` |
| `POST /assets/uploads/:id/complete` | 无 | `200 AssetResponseDto`；重复完成返回同一元数据 |
| `POST /assets/access` | JSON `{ assetIds: string[] }`，输入最多 100 个 UUID，响应去重 | `200 { assets: [{ id, url, expiresAt }] }` |
| `POST /assets` | multipart 字段 `file` | `201 AssetResponseDto`，兼容 local 与 s3 |
| `GET /assets/:id` | 无 | `200 AssetResponseDto` |
| `GET /assets/:id/content` | 无 | 受保护的原始文件字节，兼容 local 与 s3 |

能力、直传申请、确认、批量读取响应使用 `Cache-Control: no-store`。local 模式不提供直传申请，返回 `409 ASSET_DIRECT_UPLOAD_UNAVAILABLE`；批量读取返回同源受保护路径，由客户端携带 JWT 获取。s3 模式返回短期 S3 GET 地址。

申请中的 `size` 是 1–20971520 的整数（最多 20 MiB）。直传 PUT 发送原始文件字节，并原样使用返回的 `Content-Type` 和 `If-None-Match: *`。两者均被签名；不要向对象存储发送应用 JWT 或 Cookie。重复 PUT 得到 412 时，应尝试 complete 以确认先前上传结果，不能将 412 直接视为上传成功。

complete 先检查申请的工作区、申请用户与期限，再核对 HEAD 大小/类型，并按 ETag 条件读取实际字节。读取累计限制为 20 MiB；服务端继续校验文件内容签名、UTF-8、JSON 和禁用的活动内容，计算 SHA-256。通过验证后才在数据库事务内写入 active 资产，并标记申请 completed。并发完成和过期清理共享申请行锁，pending 资产不能被正文引用或获取读取地址。

错误返回 RFC9457 Problem Details。不存在或其他工作区的资产统一 404；不合法请求/不匹配内容为 400，超限为 413，不支持的类型为 415，对象存储故障为脱敏的 503。批量读取中任一资产不可用时整批失败。

## Web 客户端行为

Web 上传先获取存储能力：local 保留 multipart；s3 依次申请直传、以独立 fetch PUT 原始 File、完成确认。完成确认也属于“上传中”，期间可继续编辑，离开保护和取消操作覆盖整个流程。失败后的用户重试申请新 key；PUT 412 仅触发确认，确认失败不会插入正文。

图片、附件下载和只读历史预览共用读取地址缓存与 Blob URL。相同资源的并发申请去重，缓存仅驻留内存，最迟在签名到期前 10 秒失效；缓存最多保留 256 项。仅服务端返回的精确同源相对 `/api/v1/assets/:id/content` 路径交给鉴权 fetch，其余 HTTP(S) 地址使用独立 fetch，`credentials: omit`，不携带应用 Authorization，拒绝重定向。

读取遇到传输失败或失效签名时，最多重新申请一次；401 或取消不重试。退出会清除能力和读取缓存、取消当前认证代次的请求并释放 Blob URL，晚到响应不能填回缓存或重现图片。Web 图片临时 HTML 不写裸资源 src，正文仍只保留稳定资产元数据。

## 后端存储配置

`ASSET_STORAGE_DRIVER` 接受 `local` 或 `s3`，未配置时保持 local。local 继续使用 `ASSET_STORAGE_PATH`。s3 必须配置 `S3_ENDPOINT`、`S3_REGION`、`S3_BUCKET`、`S3_ACCESS_KEY_ID` 和 `S3_SECRET_ACCESS_KEY`，缺项拒绝启动，不回退 local。可选 `S3_PREFIX` 为相对路径，`S3_FORCE_PATH_STYLE` 严格接受 `true`/`false`（默认 false）。数据库存储键保持 UUID；只有适配器拼接 prefix，不保存桶名、端点或签名地址。

端点必须为 HTTPS origin；只有明确 `NODE_ENV=test` 或 `development` 时允许 HTTP loopback。`ASSET_UPLOAD_URL_TTL_SECONDS` 默认 600、`ASSET_READ_URL_TTL_SECONDS` 默认 300，均限制为 60–3600 的整数。短期 GET 地址在签名到期前仍有效，退出不会立即撤销已签发的 S3 地址。

后端 `AssetService.cleanupExpiredUploads(): Promise<number>` 仅处理过期至少 60 秒的 pending 申请，单批最多 100 条，返回实际提交删除的申请数。该调用执行删除，没有 dry-run 语义。已提供 `corepack pnpm --filter @dontskb/api assets:cleanup --dry-run` 与 `--execute`，省略参数也只预览；预览通过独立只读查询计数，执行重新加锁选择目标，不能用空删除回调模拟预览。completed 资产不参与清理；容器入口和维护窗口见[运维手册](operations.md#explicit-expired-upload-cleanup)。

实际 S3 协议测试通过根 `corepack pnpm test:integration` 运行，需专用 `TEST_DATABASE_URL` 及独立 S3 prefix。未配置 s3 时该套件明确跳过。当前本地 SigV4 服务验证不等于真实 R2 的部署验收；真实 R2 的 CORS、签名和条件写兼容性需另行联调。
