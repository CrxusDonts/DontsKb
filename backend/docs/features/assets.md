# 私有附件：预签名直传与确认

[文档导航](../README.md) · [HTTP契约](../contracts.md)

附件原始字节保存在私有S3兼容桶，PostgreSQL保存可信归属、完整性元数据和上传会话。正常客户端上传只向后端发送JSON，由官方AWS SDK生成短时条件PUT地址；客户端直接把文件送到S3。后端确认时从S3有界读取核验，不接收HTTP上传文件体。旧 `POST /api/v1/assets` 代理入口已删除。

跨模块批量读取元数据时，`AssetApi.listOwned` 返回当前账号可见的附件，`AssetApi.requireOwned` 要求每个标识都命中，任一缺失或属于其他账号即返回 `NOT_FOUND`。两者最多接受 100 个输入标识，去重后保留首现顺序，空集合无需查询。正文保存与 Markdown 预览、手工附件批量绑定、博客发布、收集附件写入、工作区导出与 Agent 输入附件准入使用严格查询，再按各自用途校验 MIME、文件大小或下载角色。

## 上传流程

| 方法与路径 | 作用与结果 |
| --- | --- |
| `POST /api/v1/assets/uploads` | `{operationId,fileName,contentType,size,sha256}`，201返回稳定票据与Location |
| `GET /api/v1/assets/uploads/{id}` | 本人恢复；200返回同一对象的票据，不延长原有效期 |
| `POST /api/v1/assets/uploads/{id}/complete` | 后端校验真实S3对象后201返回附件元数据；重复确认同一结果 |
| `GET /api/v1/assets/{id}` | 200返回已确认的本人元数据 |
| `GET /api/v1/assets/{id}/content` | 归属和完整性检查后返回原始字节，非JSON例外 |

准备返回 `{asset,status,method,url,headers,expiresAt}`，仍放在ApiResponse的data中。asset为预期公开元数据 `{id,fileName,contentType,size,sha256,createdAt}`，准备阶段不能据此读取或绑定资源。pending时method为PUT、url为能力地址；completed时method/url显式null、headers为空。时刻为ISO8601 UTC，原始大小按字节，小写SHA-256为64位十六进制。

同一owner+operationId绑定规范化文件名/类型/长度/摘要，重复准备保持id、随机对象键和期限；输入不同409。文件名1..255码点，不接受路径、控制符或孤立代理；类型为无参数type/subtype，空类型按既有规则规范为octet-stream。单文件新上传0..6MiB（6291456字节），包括空文件。每账号最多20张未过期pending票据，超额429；完成核验每进程最多8个并发，超额立即429，所有失败释放名额。

票据固定10分钟；恢复只能在原窗口内重签，剩不足一个可签秒时409。已完成票据不受过期影响，不再产生能力URL。他人与不存在统一404；未到达S3、类型/长度/摘要不符、过期或正在清理均409。

## 原始字节、事务与恢复

签名绑定服务端随机对象键、准确Content-Length、Content-Type及 `If-None-Match:*`。浏览器由Blob自动提供Host/Content-Length，其余签名头由票据给出。PUT必须使用独立原始fetch，credentials=omit、禁止重定向和referrer，绝不带应用Bearer、Cookie或认证客户端中间件。能力URL仅用于本次PUT，不记录、缓存或写入本机恢复记录；SigV4按协议携带访问标识与派生签名，不包含S3 secret-key。

S3 PUT重放412只能进入后端确认，不能直接视为上传成功。后端先核对owner与状态，在数据库事务外HEAD及有界读取，检查类型、实际长度和真实SHA-256，再以短事务行锁复核期限并原子插入assets/完成票据。S3 I/O不占数据库事务；确认失败不误删可能已成功的对象，未知提交只按原票据核实。已发布原始字节不可覆盖。

客户端prepare成功后先记录稳定assetId再传字节。普通编辑器将其保存在既有内存entry供同会话重试，不改变离页取消或刷新后File/插入位置的原有边界；HTML/分享沿用本机草稿，CLI在原profile私有目录按server/owner/文件指纹保存600权限的checkpoint。恢复先查已确认元数据并比对文件，再恢复票据；过期票据可新建会话，原本机文件保留。

过期超过1小时的未完成票据由后台每60秒最多认领20个，以deleting状态和租约重试删除自己的随机对象键。行锁与确认互斥；completed永不进入此清理，失败删除保留票据后续重试。该工作随应用停止；备份仍需停止全部应用写入和资源清理。相关表与约束已纳入当前 [V1 基线](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)；原 V31、V46 为历史切片编号。

内部Agent/导入仍可使用AssetApi上传已在服务端持有的字节，其SDK条件写入与失败核实保持。新上传6MiB与已存对象的20MiB有界读取预算分开；收紧入口不会使已提交附件失效。下载始终octet-stream、attachment、no-store、nosniff；长度/摘要损坏500，存储依赖失败503。

对于仅限内部模块受控调用的只读直连场景（当前用于开启 `allowInternet=true` 的 E2B 沙箱直连拉取技能 `bundle.zip` 与工作区恢复归档），`AssetApi.presignRead`（`AssetService`）与 `AssetMaintenanceApi.presignTemporaryRead`（`TemporaryAssets`）通过 `PresignedReadStorage` / `S3PresignedReads`（复用独立 `assetS3Presigner` 签名端点）签发短时只读预签名 GET URL。两入口均严格校验可信 `ownerId` 归属（临时对象另核实 `STORED` 状态与未过期 `expiresAt`）以及 `1..120` 秒有效窗口，返回 `AssetApi.PresignedDownload`（`toString()` 固定掩码为 `url=REDACTED`）；预签名存储不可用时返回空以便调用方回退服务端读取。任何 HTTP 接口均不对外暴露预签名 GET URL，签名地址也不得写入日志或命令行参数。

## 配置

附件默认关闭。启用时显式配置endpoint、region、bucket、access-key、secret-key；不使用默认凭据链或公开桶。连接5秒、socket30秒、单次尝试50秒、总调用60秒，成熟SDK负责签名。

| 配置 | 环境变量 | 含义 |
| --- | --- | --- |
| `backend.asset.enabled` | BACKEND_ASSET_ENABLED | 默认false |
| `backend.asset.endpoint` | BACKEND_ASSET_ENDPOINT | 后端SDK端点，无userinfo/query/业务路径；可为内部HTTP服务 |
| `backend.asset.upload-endpoint` | BACKEND_ASSET_UPLOAD_ENDPOINT | 可选，默认endpoint；浏览器必须可达；HTTPS或字面回环HTTP/localhost |
| `backend.asset.region` | BACKEND_ASSET_REGION | 默认us-east-1，签名区域 |
| `backend.asset.bucket` | BACKEND_ASSET_BUCKET | 预先建立的私有桶 |
| `backend.asset.access-key` | BACKEND_ASSET_ACCESS_KEY | 后端配置访问标识，不记录能力URL |
| `backend.asset.secret-key` | BACKEND_ASSET_SECRET_KEY | 仅后端，绝不进入URL或日志 |

私有SDK端点为容器域名或内网地址时，需要显式upload-endpoint；预签名后不能改写URL的host/路径。应用启动不修改远端桶策略/CORS。开发Compose只允许本机Web及壳应用origin；隔离验收按本次随机Web origin启动S3。生产CORS配置见[运维说明](../operations.md#s3直传端点与cors)。

## 验证

Mockito功能回归覆盖准备、恢复、发布、过期、配额、并发名额释放、未知提交和清理；真实SDK测试核实四个签名头及端点组装。真实PG/Redis/SeaweedFS+JAR验证并发准备/配额、不可见准备态、条件重放、SHA与归属、零字节/6MiB、确认回滚与定时清理；真实浏览器/CLI验证跨域原始PUT、无应用凭据与恢复。实际结果见本轮验收记录，不以Mock替代真实协议。

官方资料：[SDK预签名](https://docs.aws.amazon.com/sdk-for-java/latest/developer-guide/examples-s3-presign.html)、[S3条件写入](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html)。SDK版本由根BOM固定为2.57.4。

## Agent 管理的文件位置与临时字节

`AssetUploadApi.uploadOnce` 新增受控 placement 重载。`asset.api.placement` 为纯 JDK 值类型，由可信 owner 和规范化的任务/作品标识生成 key，不接收任意存储路径；原五参上传仍使用旧 objects 前缀。operation 指纹包括已冻结目的地，异路径/异内容冲突，未知 PUT 核实原 key，不创建替代文件。正式 asset 与 placement 在同一短事务写入。

`AssetMaintenanceApi` 的 runs/snapshots 临时对象使用独立 ledger，七天过期、按原对象删除并核实、审计保留；不进入不可变 assets，不清理已发布作品。运行归档或 checkpoint 上传后、临时元数据提交前崩溃，定期扫描仅沿本功能原上传操作找回到期孤立对象，再经原过期流程回收；不会扫描普通附件或正式作品，也不伪造可恢复状态。详细目录、限额、备份边界见[代码沙箱](agent-sandbox.md#权威状态与实际目录)。

受控目的地通过 V46 `asset_upload_requests.managed_key` 唯一声明与 pending/stored/expired/conflict 结算。不同操作不能占用同一对象键，明确 409；同操作沿原记录核实未知 PUT，字节不符为完整性错误，不能伪装成临时不可用。缺失且已到期的请求终结，不发布 stored。通用清理仅处理 RUNS；SNAPSHOTS 由 agent 检查点领取协议保护。每行失败延后，批量行直接映射，仓储不另开 REQUIRES_NEW 事务，远端 I/O 不持有事务。正常历史退出扫描。
