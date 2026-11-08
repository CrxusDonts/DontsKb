# 私有附件预签名直传

用户已确定正常文件上传由后端签名、前端直传S3；当前文件上限6MiB。沿用私有桶、不可变原始字节和可信owner，不保留旧HTTP代理上传兼容路径。Agent和导入等服务端内部字节写入继续使用AssetApi。

## 协议与边界

1. `POST /api/v1/assets/uploads` 接收 `{operationId,fileName,contentType,size,sha256}`，服务端校验0..6291456字节、文件名、媒体类型和小写SHA-256后，先持久化稳定随机assetId/对象键及预期元数据，再返回201和上传票据。
2. `GET /api/v1/assets/uploads/{id}` 仅本人可读，重签仍在同一10分钟会话有效期内，不能延长有效期。已完成票据不再返回上传URL。
3. 票据为 `{asset,status,method,url,headers,expiresAt}`：asset为现有公开附件元数据，status为pending/completed；pending时method=PUT、url为短时能力URL，headers为签名所要求的头，completed时method/url为null、headers为空。所有JSON仍用ApiResponse，时间为显式ISO8601 UTC。
4. 客户端以独立原始fetch执行PUT，`credentials: omit`、禁止重定向和referrer，绝不复用后端Bearer授权头。SDK签名绑定随机键、Content-Type、Content-Length、If-None-Match:*；浏览器由Blob自动提供Content-Length/Host，不能手工设置受限头。签名和头绝不进入日志/toString。
5. `POST /api/v1/assets/uploads/{id}/complete` 返回201与现有Asset及Location。后端先确认owner、会话状态及有效期，再HEAD和有界读取S3，校验类型、长度和真实SHA-256，最后在短事务内原子插入assets并完成票据。确认前assets不可见、不可绑定；S3 I/O不占数据库事务。重复确认、提交结果不明后的重试返回同一asset。
6. If-None-Match必须参与签名，防止上传URL重放覆盖已确认字节。客户端PUT遇412只能继续后端确认，不能将412直接当作成功。旧POST /assets代理上传移除；私有下载仍经当前归属与完整性入口。
7. 同一owner+operationId输入不一致409；未到达S3、内容不一致、过期/正在清理的票据409；他人及不存在404；单owner最多20个未过期pending票据，超限429。已完成票据不因过期而失效。
8. 过期超过1小时后，后台每60秒最多认领20个未完成票据，标记deleting后只删除它们自己的随机对象键，再删票据；失败幂等重试。完成与清理使用事务行锁互斥，完成票据不清理。停止应用会停止该工作，测试只清理本次资源。
9. 新上传6MiB与已存对象读取20MiB分离；multipart8MiB继续服务导入，导出20MiB保持独立。

## 实现接口

- domain.model.SignedUpload(URI url, Map<String,String> headers)，toString脱敏；UploadedObject(long size,String contentType)。
- domain.storage.DirectUploadStorage：`SignedUpload sign(Asset asset, Duration validity)`；`Optional<UploadedObject> inspect(String objectKey)`。
- domain.model.Asset 增加 `prepare(String owner,String fileName,String mediaType,long size,String sha256,Instant now)`，与create共享校验和稳定随机标识生成，不分配假文件字节。
- application.upload.dto.AssetUploadInput(operationId,fileName,contentType,Long size,sha256)。
- application.upload.dto.AssetUploadTicket(AssetApi.AssetView asset,String status,String method,URI url,Map<String,String> headers,Instant expiresAt)，使用Builder并脱敏。
- 新建上传会话仓储和V31增量迁移；prepared元数据不可变，status仅pending/completed/deleting，资产插入与完成票据同事务。已有V1–V30不改。
- AWS SDK S3Presigner使用显式凭据/区域/路径式端点；可配置独立浏览器可达upload-endpoint，默认现有endpoint。私有桶不改为公开。SDK配置不自行实现签名。
- Web与Java SDK共用api-client的`uploadBackendAsset`实现。prepare后先await onUploadStarted(asset.id)记录稳定ID，再传字节；已有HTML/分享草稿和CLI机制持久化该ID，普通editor仅在既有内存entry保存并支持本会话重试，不新增正文草稿表或改变离页/刷新后的插入位置。恢复先查已提交metadata，未提交则读取本人票据并重传/确认，过期会话创建新票据，保留既有本机文件。
- 本地开发/隔离测试显式配置S3 CORS：只允许受控Web origin和PUT所需头；生产文档给出配置，应用启动不擅自改远端桶策略。

## 验证

用Mockito验证完整准备/确认/过期/清理与未知提交场景；真实PG/Redis/SeaweedFS+JAR验证先准备不发布、原始PUT、反重放、完整性与跨owner、幂等、过期清理以及6MiB。真实浏览器记录API仅JSON、字节仅到S3，S3请求无Bearer，CORS/取消/恢复可用；CLI/SDK沿用同一协议。结束后重新扫描Sonar，BLOG_PATH_PREFIX（`/blog/`）按用户要求仍不改、不标记。

官方依据：[AWS SDK预签名](https://docs.aws.amazon.com/sdk-for-java/latest/developer-guide/examples-s3-presign.html)、[S3条件写入](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html)。具体SDK签名头和SeaweedFS兼容性以本轮真实验收为准。
