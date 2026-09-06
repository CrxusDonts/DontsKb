# R2 私有附件直传设计

日期：2026-09-06。用户已确认采用 R2、S3 协议、后端预签名与浏览器直传/直读，并要求继续开发。暂未提供 R2 Bucket/凭据，当前交付包含代码与本地 S3 协议验证，真实 R2 联调单独列为待验收。

## 范围与约束

保持单用户知识库、Header JWT、稳定 assetId、工作区隔离、历史版本与附件不可变。正文只保存 assetId，签名 URL 只作为短期运行时数据。R2 Bucket 私有，不开启 r2.dev 或公开自定义域名。后端通过 AWS SDK v3 的 S3 API 签名和读写，不引入 Worker。上传签名 600 秒，读取签名 300 秒，可配置且限制在 60–3600 秒。文件类型和 20 MiB 上限沿用当前校验。

保留 local 存储适配器用于不依赖外部账号的开发与回归；部署可显式选择 s3。选择 s3 后缺少必要配置必须拒绝启动，不回退本地。既有本地文件不会自动删除或搬迁，切换非空环境需明确迁移或使用空测试环境。

## 上传

1. 前端携带 JWT POST `/api/v1/assets/uploads`，提交 filename、mimeType、size。后端规范化并校验元数据，创建持久化上传申请，分配随机 assetId/storageKey；key 不接受客户端指定。返回 assetId、method PUT、uploadUrl、headers、expiresAt。
2. 浏览器以独立 fetch 向 R2 发送原始 File，绝不复用会注入 JWT 的业务 fetch。请求签署固定 Content-Type 和 `If-None-Match: *`，保证同一对象只能首次创建，过期前复用签名不能覆盖文件。CORS 允许对应请求头。
3. 前端携带 JWT POST `/api/v1/assets/uploads/:id/complete`。后端验证申请归属/期限，并通过 HEAD 核对大小；以 ETag 条件读取且对流累计字节做 20 MiB 上限保护，调用现有内容签名、UTF-8/JSON 校验并计算服务端 SHA-256，最后将附件记录原子地确认为 active。不能把客户端声明、对象 Content-Type 或 ETag 当作内容校验/SHA-256。
4. 因现有完整 JSON/UTF-8 和 SHA-256 约束，确认阶段需要后端读取一次文件，最大 20 MiB；浏览器上传与日常读取仍直达对象存储。没有声称确认完全不经过后端流量。仅靠 HEAD 不满足原有验证要求。
5. complete 幂等，同一 assetId 的重复完成返回同一附件。并发完成和过期清理通过数据库行锁/事务协调，不能清理已激活对象。上传响应丢失导致重试 PUT 412 时，可尝试 complete，不能直接当成功。失败重试可重新申请新 key。
6. 已过期且未确认的申请允许通过显式清理命令移除；签名尚有效时不删除对象，以免同一链接重新创建。清理只触及已登记并过期的 pending 对象，带安全宽限期；不实现已使用附件自动 GC。对象被删除而 DB 更新失败时重试应可恢复。

R2 官方 S3 兼容表明确支持 PutObject `If-None-Match`。实现和本地验收必须确认该请求头出现在 SignedHeaders，绕过/删改该头签名无效；否则不得宣称不可变保障已完成。

## 读取与客户端

POST `/api/v1/assets/access`，body `{ assetIds: string[] }`，最多 100 个去重 ID。后端验证 JWT/会话及每个对象工作区归属与 active 状态，返回 `{ assets: [{ id, url, expiresAt }] }`。任一未授权/不存在对象统一 404，不泄露其他工作区元数据。响应 Cache-Control no-store。

s3 模式返回 GET 预签名。local 模式返回现有同源受保护内容入口，由统一 authenticated fetch 读取。前端只在同源业务入口携带 JWT，跨源签名请求使用 credentials omit、无 Authorization；禁止将任意服务器返回地址作为发送 JWT 的目标。

沿用 Blob URL 展示与下载，可继续保留退出时取消请求、清空私有界面和 revokeObjectURL。读取地址只在内存短期缓存，到期前重新申请；失败时最多一次重新鉴权签名并重试，不能无限请求。签名刷新遵守取消/卸载/退出。批量接口可用于一页多个附件，先实现正确的缓存与并发去重，不为了批量新增全局状态库。

同一资源的原始内容与历史预览使用相同入口。下载仍保存原文件名和精确字节。旧 `/assets/:id/content` 保留为鉴权后端读取路径以兼容历史客户端及服务端工具，但新的 Web 正常路径使用签名直读。

退出阻止继续申请签名并清理当前 UI，但已经泄露/持有的 GET URL 直到过期仍可使用，这是用户已知并接受的短期授权边界。签名不得写入数据库、正文、分析日志或 Playwright trace/HAR；失败诊断输出状态和脱敏错误。

## 存储与数据

新增 `asset_uploads` 表保存 pending 请求及创建/到期信息；active 元数据继续使用 assets 表。通过增量迁移加入，不重写 main 已完成的 0000_init。所有数据库逻辑保持 DDD 端口方向。存储根配置定义 bucket/prefix；正式 key 在数据库中保持相对稳定标识，客户端只见 assetId。

配置：`ASSET_STORAGE_DRIVER=local|s3`、`S3_ENDPOINT`、`S3_REGION`（R2 为 auto）、`S3_BUCKET`、`S3_ACCESS_KEY_ID`、`S3_SECRET_ACCESS_KEY`、`S3_PREFIX`、`S3_FORCE_PATH_STYLE`（本地兼容服务需要）、`ASSET_UPLOAD_URL_TTL_SECONDS`、`ASSET_READ_URL_TTL_SECONDS`。密钥仅服务端。S3 endpoint 必须 HTTPS；明确 NODE_ENV=test/development 的 localhost 回环测试 endpoint 可 HTTP。

## 运维与验证

现有数据库+附件备份格式应保持可恢复：备份按资产清单读取 S3 对象到离线 archive 的 assets 目录，校验 size/SHA-256；恢复支持 local 或空目标 S3 prefix，先完整验证 archive 和空数据库/目标，再恢复并核对文件。数据库和对象写入跨系统无法全局事务，维护窗口要求继续保留；失败需明确说明部分目标状态，不能覆盖已有对象或谎报成功。运维镜像包含必要 S3 客户端依赖，Compose 传递存储配置。

自动化覆盖权限、签名操作/请求头/TTL、禁止覆盖、错误大小与伪装内容、未上传 complete、重复/并发 complete、到期清理隔离、跨域无 JWT、读取过期/退出取消、历史预览、附件下载和备份恢复。使用真实本地 S3 兼容服务及独立 PostgreSQL/浏览器验证，不把内存 mock 称作 R2 证明。不提供真实 R2 凭据不阻止代码与本地验收；真实 R2 的签名/CORS/条件写行为列为部署前待验证。

## 依据

- https://developers.cloudflare.com/r2/api/s3/presigned-urls/
- https://developers.cloudflare.com/r2/api/s3/api/
- https://developers.cloudflare.com/r2/buckets/cors/
