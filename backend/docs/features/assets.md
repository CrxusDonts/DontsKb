# 私有附件：预签名直传与确认

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明私有对象存储附件的预签名直传、确认校验、二进制下载及 Agent 受控文件位置。公开接口定义见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml) 与 [公开契约](../contracts.md)。

附件原始字节存放在私有 S3 兼容桶，PostgreSQL 保存可信归属、完整性元数据与上传会话。客户端上传仅向后端发送 JSON 申请短时条件 PUT 票据，再将文件字节直传 S3；后端确认时从 S3 执行有界读取与完整性核验，不接收文件上传请求体。

跨模块批量查询附件元数据时，`AssetApi.listOwned` 返回当前账号可见的附件，`AssetApi.requireOwned` 要求全部标识均归属当前账号且存在（任一缺失或越权返回 `NOT_FOUND`）。两个入口单次最多接受 100 个 ID，去重并保持首次出现顺序，空集合不访问数据库。正文保存、Markdown 预览、手工附件绑定、博客发布、收集附件写入、工作区导出与 Agent 输入准入均采用 `requireOwned`，再按各自用途校验 MIME、大小或下载角色。

## 上传与下载接口

| 方法与路径 | 作用与结果 |
| --- | --- |
| `POST /api/v1/assets/uploads` | 提交 `{operationId, fileName, contentType, size, sha256}`，返回 201、上传票据与 `Location` |
| `GET /api/v1/assets/uploads/{id}` | 本人恢复会话；返回 200 及同一对象的票据，不延长原有效期 |
| `POST /api/v1/assets/uploads/{id}/complete` | 后端核验真实 S3 对象后返回 201 与附件元数据；重复确认幂等返回同一结果 |
| `GET /api/v1/assets/{id}` | 返回 200 及已确认的本人附件元数据 |
| `GET /api/v1/assets/{id}/content` | 校验归属与完整性后流式返回原始字节（非 JSON 包装例外） |

准备接口在 `ApiResponse.data` 中返回 `{asset, status, method, url, headers, expiresAt}`。`asset` 为预期元数据 `{id, fileName, contentType, size, sha256, createdAt}`，准备阶段不可据此读取或绑定资源；`pending` 时 `method` 为 `PUT`、`url` 为签名能力地址，`completed` 时 `method` 与 `url` 显式为 `null`、`headers` 为空。时间戳为 ISO 8601 UTC 字符串，大小为原始字节数，`sha256` 为 64 位小写十六进制。

- 同一 `owner + operationId` 绑定规范化后的文件名、MIME、大小与摘要；重复申请保持原 `id`、随机对象键与有效期，异输入返回 409。
- 文件名限制 `1..255` 码点，拒绝路径分隔符、控制字符与孤立 surrogate；MIME 为无参数 `type/subtype`，空值规范化为 `application/octet-stream`。
- 单文件新上传上限 `0..6 MiB`（`6,291,456` 字节，允许 0 字节文件）。每账号最多 20 张未过期 `pending` 票据，超额返回 429；完成核验每进程最多 8 个并发，超额立即返回 429 并在退出时释放名额。
- 票据有效期固定 10 分钟；恢复只能在原窗口内重签（剩余不足 1 秒返回 409）。已完成票据不受过期影响，不再生成能力 URL。他人或不存在返回 404；对象未到达 S3、类型/长度/摘要不符、过期或正在清理返回 409。

## 原始字节、事务与恢复

- 预签名绑定服务端随机对象键、精确 `Content-Length`、`Content-Type` 与 `If-None-Match: *`。客户端执行直传 PUT 时使用独立无凭据请求（`credentials: "omit"`、禁重定向与 referrer），不携带应用 Bearer、Cookie 或认证拦截器；能力 URL 仅用于本次 PUT，不写入日志、缓存或本地恢复记录。
- S3 PUT 遇到重放 `412` 时应进入后端确认流程，不得直接视作上传成功。后端确认先核对归属与状态，在数据库事务外执行 S3 HEAD 与有界读取核验类型、真实字节数与 SHA-256，再通过短事务行锁复核期限并原子写入 `assets` 与更新票据。确认失败不误删可能已存在的对象，未知结果按原票据重新核实。已确认附件的原始字节不可覆盖。
- 申请票据与账号并发控制通过 `OwnerLockApi.lockOwner("asset.direct-upload", ownerId)` 事务级咨询锁串行，不跨模块锁定 `identity_accounts` 物理表（见 [ADR 0015](../decisions/0015-architecture-hardening-and-single-track-agent.md)）。
- 过期超过 1 小时的未完成票据由后台每 60 秒最多认领 20 条，切至 `deleting` 租约后删除对应随机对象键；行锁与确认流程互斥，`completed` 票据永不进入清理。停写备份时必须停止全部应用写入与清理任务。全部附件、直传会话与受控上传表均已纳入 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)。
- 内部模块（如 Agent 与导入）仍可通过 `AssetApi` 直接上传服务端已有字节，保持条件写入与失败核实语义。新上传 6 MiB 限额与已存对象的 20 MiB 有界读取预算分开管理。下载响应始终设置 `application/octet-stream`、`Content-Disposition: attachment`、`Cache-Control: no-store` 与 `X-Content-Type-Options: nosniff`；长度或摘要损坏返回 500，对象存储故障返回 503。
- 面向内部受控直连只读场景（当前用于开启 `allowInternet=true` 的 E2B 沙箱直连拉取技能 `bundle.zip` 与工作区恢复归档），`AssetApi.presignRead` 与 `AssetMaintenanceApi.presignTemporaryRead` 通过独立 `assetS3Presigner` 签发 `1..120` 秒只读预签名 GET URL。调用前严格校验可信 `ownerId` 归属（临时对象另核验 `STORED` 与未过期），返回 `AssetApi.PresignedDownload`（`toString()` 固定掩码为 `url=REDACTED`）；不可用时返回空以便调用方回退服务端转发。任何 HTTP 接口不对外暴露预签名 GET URL，签名地址也不得进入日志或命令行参数。

## 配置

附件功能默认关闭；启用时必须显式提供 `endpoint`、`region`、`bucket`、`access-key` 与 `secret-key`，不使用云主机默认凭据链或公开存储桶。SDK 超时固定为连接 5 秒、Socket 30 秒、单次尝试 50 秒、总调用 60 秒。

| 配置 | 环境变量 | 含义 |
| --- | --- | --- |
| `backend.asset.enabled` | `BACKEND_ASSET_ENABLED` | 默认 `false` |
| `backend.asset.endpoint` | `BACKEND_ASSET_ENDPOINT` | 后端 SDK 端点，禁止 userinfo/query/业务路径；可为内网地址 |
| `backend.asset.upload-endpoint` | `BACKEND_ASSET_UPLOAD_ENDPOINT` | 可选，默认同 `endpoint`；须浏览器可达（HTTPS 或字面回环 HTTP） |
| `backend.asset.region` | `BACKEND_ASSET_REGION` | 默认 `us-east-1`，用于签名区域 |
| `backend.asset.bucket` | `BACKEND_ASSET_BUCKET` | 预先创建的私有存储桶 |
| `backend.asset.access-key` | `BACKEND_ASSET_ACCESS_KEY` | 后端访问标识，不记录能力 URL |
| `backend.asset.secret-key` | `BACKEND_ASSET_SECRET_KEY` | 仅驻留后端，绝不进入 URL 或日志 |

当后端访问对象存储使用容器内网地址时，须显式配置 `upload-endpoint`，预签名后不得改写 URL 的主机或路径。应用启动不自动修改存储桶策略或 CORS；生产 CORS 配置见 [运维说明](../operations.md#s3直传端点与cors)。

## Agent 受控文件位置与临时对象

- `AssetUploadApi.uploadOnce` 提供受控 placement 重载：`asset.api.placement` 由可信 owner 与规范化任务标识生成对象键，不接受任意路径；常规五参上传沿用 `objects/` 前缀。`operationId` 指纹包含冻结目的地，不同操作不可声明同一 `asset_upload_requests.managed_key`（冲突返回 409）；未知 PUT 沿原记录核验真实对象字节，正式 `assets` 与 `asset_placements` 在同一短事务写入。
- `AssetMaintenanceApi` 管理 `runs` 与 `snapshots` 临时对象账本，默认 7 天过期、按原对象删除并保留审计，不进入不可变 `assets`，不触碰已持久化附件与产物。上传后、登记前崩溃的 `runs` 和 `snapshots` 都从待处理队列找回。轮询按下次处理时间和附件 ID 排序，每次最多取 32 条，[V5.1 部分索引](../../backend-app/src/main/resources/db/migration/V5_1__index_pending_temporary_uploads.sql)排除已结算的历史上传。完成登记后，通用清理仅扫描到期 `runs`，`snapshots` 由 Agent 检查点领取协议保护，远端 I/O 均在数据库事务外执行。详细目录与限额见 [代码沙箱](agent-sandbox.md#权威状态与实际目录)。

## 验证与官方参考

- 单元测试与 SDK 契约测试覆盖票据准备、恢复、完成确认、过期、配额、并发信号量释放、未知提交、清理以及预签名头组装。
- 集成测试在独立 PostgreSQL、Redis、SeaweedFS 与打包 JAR 环境中验证并发配额、准备态隔离、412 条件重放、SHA-256 与归属核验、0 字节/6 MiB 边界、确认回滚、定时清理及跨端无凭据直传 PUT。
- AWS SDK v2 版本在根 POM 锁定为 `2.57.4`，参考文档：[SDK 预签名](https://docs.aws.amazon.com/sdk-for-java/latest/developer-guide/examples-s3-presign.html)、[S3 条件写入](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html)。
