# 附件 API

应用 API 的前缀为 `/api/v1`，以下接口均使用访问 JWT 的 Bearer 请求头，并检查当前会话和工作区。客户端类型由 `packages/api-client/openapi.json` 生成，不能将临时读取地址保存进正文或数据库；正文只保存 `assetId`。

| 接口 | 请求 | 成功响应 |
| --- | --- | --- |
| `GET /assets/config` | 无 | `200 { directUpload: boolean, htmlExcludedOrigins: string[] }` |
| `POST /assets/uploads` | JSON `{ filename, mimeType, size }` | `201 { assetId, uploadUrl, method: "PUT", headers, expiresAt }` |
| `POST /assets/uploads/:id/complete` | 无 | `200 AssetResponseDto`；重复完成返回同一元数据 |
| `POST /assets/access` | JSON `{ assetIds: string[] }`，输入最多 100 个 UUID，响应去重 | `200 { assets: [{ id, url, expiresAt }] }` |
| `POST /assets` | multipart 字段 `file` | `201 AssetResponseDto`，兼容 local 与 s3 |
| `GET /assets/:id` | 无 | `200 AssetResponseDto` |
| `GET /assets/:id/content` | 无 | 受保护的原始文件字节，兼容 local 与 s3 |

能力、直传申请、确认、批量读取响应使用 `Cache-Control: no-store`。local 模式不提供直传申请，返回 `409 ASSET_DIRECT_UPLOAD_UNAVAILABLE`；批量读取返回同源受保护路径，由客户端携带 JWT 获取。s3 模式返回短期 S3 GET 地址。

申请中的 `size` 是 1–20971520 的整数（最多 20 MiB）。直传 PUT 发送原始文件字节，并原样使用返回的 `Content-Type` 和 `If-None-Match: *`。两者均被签名；不要向对象存储发送应用 JWT 或 Cookie。重复 PUT 得到 412 时，应尝试 complete 以确认先前上传结果，不能将 412 直接视为上传成功。

complete 先检查申请的工作区、申请用户与期限，再核对 HEAD 大小/类型，并按 ETag 条件读取实际字节。读取累计限制为 20 MiB；服务端继续校验文件内容签名、UTF-8、JSON 和禁用的活动内容，计算 SHA-256。完成先在短事务内领取 120 秒的持久 claim，再在事务外执行 HEAD 和完整 GET（每次请求含正文读取均有 30 秒超时）；最后在短事务内核对 claim token 和期限，原子写入 active 资产与 completed 状态。过期 claim 可恢复，旧 token 不能激活。并发 complete 在事务外短暂等待同一结果，等待超时返回可重试的 503；pending/completing 资产不能被正文引用或获取读取地址。

错误返回 RFC9457 Problem Details。不存在或其他工作区的资产统一 404；不合法请求/不匹配内容为 400，超限为 413，不支持的类型为 415，对象存储故障为脱敏的 503。批量读取中任一资产不可用时整批失败。

## Web 客户端行为

Web 上传先获取存储能力：local 保留 multipart；s3 依次申请直传、以独立 fetch PUT 原始 File、完成确认。完成确认也属于“上传中”，期间可继续编辑，离开保护和取消操作覆盖整个流程。失败后的用户重试申请新 key；PUT 412 仅触发确认，确认失败不会插入正文。

图片、附件下载和只读历史预览共用读取授权缓存。S3 图片（含历史预览）直接使用跨源 GET 签名 URL，`<img crossorigin="anonymous" referrerpolicy="no-referrer">` 不携带应用凭据；存储端须允许页面 origin 的 CORS。local 图片和同源授权地址仍经受控 fetch 转成 Blob URL；上传预览也继续使用 Blob。附件下载保持 fetch + Blob，以保留原始文件名。相同资源的并发申请去重，缓存仅驻留内存，最迟在签名到期前 10 秒失效；缓存最多保留 256 项。仅服务端返回的精确同源相对 `/api/v1/assets/:id/content` 路径交给鉴权 fetch，附件下载及同源非 local 授权地址的字节请求使用独立 fetch，`credentials: omit`，不携带应用 Authorization，拒绝重定向。跨源图片由浏览器原生加载。

fetch 读取遇到传输失败或失效签名时，最多重新申请一次；401 或取消不重试。原生图片加载失败时丢弃授权缓存并最多自动重试一次；仍失败则显示手动重试入口。浏览器图片 error 事件不提供 HTTP 状态，重新申请授权若失败即停止。即使两次签发返回同一 URL，也会重新创建图片节点以触发加载。退出会清除能力和读取缓存、取消当前认证代次的请求、移除图片 src 并释放 Blob URL，晚到响应不能填回缓存或重现图片。Web 图片临时 HTML 不写裸资源 src，正文仍只保留稳定资产元数据。

## 后端存储配置

`ASSET_STORAGE_DRIVER` 接受 `local` 或 `s3`，未配置时保持 local。local 继续使用 `ASSET_STORAGE_PATH`。s3 必须配置 `S3_ENDPOINT`、`S3_REGION`、`S3_BUCKET`、`S3_ACCESS_KEY_ID` 和 `S3_SECRET_ACCESS_KEY`，缺项拒绝启动，不回退 local。可选 `S3_PREFIX` 为相对路径，`S3_FORCE_PATH_STYLE` 严格接受 `true`/`false`（默认 false）。数据库存储键为 `workspaces/<workspaceId>/assets/YYYY/MM/DD/<assetId>/original.<ext>`；日期取申请上传时的 UTC 日期，扩展名取校验后的 MIME 类型，上传完成后不重新生成路径。multipart 上传采用相同规则。原始文件名仍保存在元数据中，正文继续通过 `assetId` 引用资源。只有 S3 适配器拼接 prefix，不保存桶名、端点或签名地址。开发阶段不兼容旧的纯 UUID 存储键，不执行自动迁移或清理。

端点必须为 HTTPS origin；只有明确 `NODE_ENV=test` 或 `development` 时允许 HTTP loopback。`ASSET_UPLOAD_URL_TTL_SECONDS` 默认 600（10 分钟），范围 60–3600 秒；`ASSET_READ_URL_TTL_SECONDS` 默认 86400（24 小时），范围 60–86400 秒，均要求整数。短期 GET 地址在签名到期前仍有效，退出不会立即撤销已签发的 S3 地址。

multipart（local/S3）也必须先持久化 pending 申请，再以不可覆盖写入保存原始字节，最后核对 claim 激活。数据库提交结果未知时保留登记及对象，不直接补偿删除；已提交的申请可重复确认。multipart 申请保留十分钟恢复窗口。

后端 `AssetService.cleanupExpiredUploads()` 返回 `{ mode, count, failed, limit }`，执行单批最多 100 条。`count` 表示本批成功处理数，`failed` 表示本批失败或未确认数，不表示永久删除申请数。清理只领取过期至少 60 秒且无有效 completing claim 的申请，或到期的 cleaning 重试；先短事务提交 terminal cleaning 状态，再在事务外按精确 key 删除。cleaning 永不重新激活，旧 DELETE 即使晚到也不会删除 active 附件。成功后保留登记，24 小时后可再次清理晚到 PUT；失败一分钟后可重试，进程中断则等待 120 秒 claim 过期。本命令不会自动运行，也不自动退休清理登记。已激活孤儿附件按既有引用检查获准退休时，也保留或补建同样的 cleaning 登记，24 小时后可再次回收晚到 PUT；active 元数据会正常退休，旧申请永不重新激活。

`corepack pnpm --filter @dontskb/api assets:cleanup --dry-run` 与 `--execute` 均支持 local/S3；省略参数只预览。预览没有任何存储写入，执行每次重新选择一条并领取，避免排队时租约过期；失败不会回滚已成功处理对象，有失败时 CLI 非零退出。completed 资产不参与此清理。容器入口和维护窗口见[运维手册](operations.md#explicit-expired-upload-cleanup)。

实际 S3 协议测试通过根 `corepack pnpm test:integration` 运行，需专用 `TEST_DATABASE_URL` 及独立 S3 prefix。未配置 s3 时该套件明确跳过。当前本地 SigV4 服务验证不等于真实 R2 的部署验收；真实 R2 的 CORS、签名和条件写兼容性需另行联调。

## HTML 原文件

`text/html` 仅接受 `.html` / `.htm`、有效非空 UTF-8、最多 5 MiB。原始字节（包括 BOM）保留。HTML 直传对象使用 `application/octet-stream` 和 `Content-Disposition: attachment`；浏览器直传需要 bucket CORS 允许 `Content-Disposition`；若 HTML 直传因 CORS/网络错误失败，Web 先核对上传完成状态，确认未完成后使用鉴权服务器上传，不要求立即修改已有 bucket CORS。`/content` 同样返回下载响应、nosniff、no-store 和限制 CSP；`/access` 对 HTML 始终返回 Bearer 保护路径，不签发可执行 HTML 地址。

`htmlExcludedOrigins` 返回公开对象存储 origin（不包含密钥或签名 URL），预览从允许资源集合排除它们和应用/API origin。Web 在配置就绪前不启动 HTML runtime。

HTML 上传草稿保存直传 assetId 检查点，不保存上传 URL；网络未知时先重试 complete，明确缺失/验证失败后才能申请新上传。确认资产后复用同一引用，成功插入或创建页面才清理对应草稿修订。
