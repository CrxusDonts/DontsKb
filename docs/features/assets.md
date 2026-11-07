# 私有附件

[文档导航](../README.md) · [公开契约](../contracts.md)

附件是独立 `asset` 模块提供的账号私有不可变内容。首版只提供上传、元数据读取和原始字节下载；尚未实现正文引用、删除、回收站、垃圾回收、公共链接或预签名地址。文件内容不进入 PostgreSQL，元数据不包含任何公开存储 URL。

## HTTP 与模块入口

所有接口需要 Bearer 会话，由服务端身份限定归属。其他账号的附件与不存在的附件统一返回 404；在归属检查通过前不访问对象存储。

| 方法与路径 | 输入 | 结果 |
| --- | --- | --- |
| `POST /api/v1/assets` | `multipart/form-data`，仅一个名为 `file` 的文件 part，不接受额外文件或表单字段 | 201，`Location: /api/v1/assets/{id}`，统一成功响应的 data 为附件元数据 |
| `GET /api/v1/assets/{id}` | 路径中的附件 ID | 200，统一成功响应的 data 为附件元数据 |
| `GET /api/v1/assets/{id}/content` | 路径中的附件 ID | 200，原始字节，明确属于业务 JSON 包装的媒体协议例外 |

元数据固定为 `{id,fileName,contentType,size,sha256,createdAt}`。`size` 是原始字节数，`sha256` 是小写十六进制 SHA-256，`createdAt` 是 ISO 8601 UTC 字符串。不返回 owner、状态、桶、对象键或凭据。业务错误继续使用 `{code,desc,data:null}` 和真实 HTTP 状态。

单文件上限为 20 MiB，即 20971520 字节，允许零字节文件。声明大小和实际读取大小都检查，超限返回 413；应用 multipart 总请求上限应给 boundary 与文件头留出开销。文件名为 1..255 个 Unicode 码点，拒绝路径分隔符、控制符、NUL、孤立代理和 `.`/`..`。媒体类型缺省时记为 `application/octet-stream`；提供时需为无参数的合法类型/子类型，不接受换行等控制内容。

下载不依赖上传者自报的媒体类型，始终返回 `application/octet-stream`、`Content-Disposition: attachment`（UTF-8 文件名）、`Cache-Control: no-store` 和 `X-Content-Type-Options: nosniff`。HTML、SVG 等内容不能通过此入口内联执行。先完整读取并校验字节长度和 SHA-256，再写响应，损坏内容返回 500。首版使用有界内存缓冲，不是无限文件的流式代理，不提供 Range 或条件缓存协议。

跨模块入口为 `com.donts.backend.asset.api.AssetApi`：

```java
AssetView upload(String ownerId, String fileName, String mediaType, byte[] bytes);
AssetView get(String ownerId, String assetId);
AssetDownload read(String ownerId, String assetId);
```

`AssetDownload` 包含公开元数据与字节，并对字节做防御复制。调用方只能传可信服务端身份，不能把客户端自报 owner 作为授权依据。知识模块未来通过此公开入口接入，不导入附件存储或 Mapper 实现。

## 存储、失败与一致性

增量迁移 `backend-app/src/main/resources/db/migration/V5__assets.sql` 新增 `assets` 表，包含账号外键、随机对象键唯一约束、文件名、媒体类型、字节长度、SHA-256、`stored` 状态和创建时间。SQL 读取显式限定 `owner_id`，原始字节不会写入数据库。

每次上传都生成独立随机 UUID 对象键；同名或相同内容也产生新对象。客户端不能指定桶、对象键或磁盘路径。S3 `PutObject` 使用 `If-None-Match: *`，保证键碰撞不会覆盖已有字节；SDK 显式设为单次尝试，避免条件写成功但响应丢失后被隐式重试误判。

上传先在数据库事务之外写对象，确认成功后插入元数据。`upload` 使用 `NOT_SUPPORTED` 暂停调用方事务，避免远程 PUT 占用数据库长事务。元数据插入失败时只可能补偿本次已确认新建的键；补偿前按确切 ID 和 owner 再查元数据，若存在就保留对象，避免数据库提交结果不明时误删已发布内容。复查或补偿失败时保留原始异常，补偿异常作为 suppressed cause，日志只记录附件 ID，不记录对象键、正文或存储凭据。PUT 结果不明时不会删除对象，可能留待后续人工诊断的未引用对象；本批不实现自动扫描或 GC。

下载使用 SDK `GetObject` 的有界流读取，先核对存储声明长度，再最多读取预期长度加一个字节，发现不一致即中断；业务层再核验完整 SHA-256，不以 ETag 替代内容摘要。依赖访问失败返回 503；已存在元数据对应的对象缺失或内容损坏返回 500。

## 配置与依赖

附件默认关闭。`backend.asset.enabled=true` 才注册附件用例、HTTP 控制器和 S3 客户端；关闭时无需存储凭据，也不会建立默认凭据链连接。启用后配置如下：

| 配置 | 环境变量 | 说明 |
| --- | --- | --- |
| `backend.asset.enabled` | `BACKEND_ASSET_ENABLED` | 默认 false |
| `backend.asset.endpoint` | `BACKEND_ASSET_ENDPOINT` | 必填，运维设置的 HTTP(S) origin，不含凭据、查询或业务路径 |
| `backend.asset.region` | `BACKEND_ASSET_REGION` | 默认 `us-east-1`，用于请求签名 |
| `backend.asset.bucket` | `BACKEND_ASSET_BUCKET` | 必填，预先建立且禁止公共访问的桶 |
| `backend.asset.access-key` | `BACKEND_ASSET_ACCESS_KEY` | 必填，敏感，不写入日志或 URL |
| `backend.asset.secret-key` | `BACKEND_ASSET_SECRET_KEY` | 必填，敏感，不写入日志或 URL |

应用组装负责以上环境变量到配置的映射、multipart 的文件/请求上限，以及 S3 兼容服务的独立凭据、私有桶初始化和健康检查。附件模块不会创建桶或改写访问策略，不使用默认凭据链、浏览器直连或预签名下载。开发和集成测试可以使用真实 S3 兼容服务；Java 代码不绑定某一服务商 SDK。

依赖选择为 AWS SDK for Java v2 `2.57.4`：`software.amazon.awssdk:s3` 与 `software.amazon.awssdk:url-connection-client`，由根 AWS BOM 固定版本。使用显式静态凭据、固定区域、endpoint override 和 path-style 寻址；连接超时 5 秒、socket 超时 30 秒、单次调用尝试 50 秒、总调用上限 60 秒，不无限等待。

已核对[官方发布记录](https://github.com/aws/aws-sdk-java-v2/releases/tag/2.57.4)、[SDK 端点与 path-style 配置](https://docs.aws.amazon.com/sdk-for-java/latest/developer-guide/endpoint-config.html)、[SDK 超时配置](https://docs.aws.amazon.com/sdk-for-java/latest/developer-guide/timeouts.html)、[S3 条件写入](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html)与 [MinIO 官方 S3 兼容性说明](https://docs.min.io/aistor/developers/s3-api-compatibility/)。服务端对条件写入、鉴权和字节协议的实际兼容性仍需通过选定真实服务的本次集成验收确认。

## 测试边界

`asset` 模块默认功能测试替换 PostgreSQL 与对象存储边界，验证私有归属、不可变输入、大小和文件名规则、数据库失败补偿、提交结果不明保护、读完整性、公开 JSON 字段、UTF-8 附件头及 SDK 条件新建/有界读取。默认测试不访问网络或提供真实 S3 凭据。

真实验收由 app 的 integration 测试使用本次专用 PostgreSQL、Redis 和 S3 兼容服务执行，包括正式 JAR 的 multipart 上传、跨账号读取拒绝、私有桶匿名访问拒绝、下载字节核对和进程重启后的持久化读取。测试只清理自己创建的资源；实际通过情况以当前执行输出为准，Mockito 结果不能代替真实 SQL 或存储协议证据。
