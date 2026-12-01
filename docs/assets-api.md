# Java 私有附件 API

[公开 OpenAPI](../packages/api-client/backend-openapi.yaml) · [客户端上传](../apps/web/src/features/assets/asset-api.ts) · [运维边界](operations.md)

唯一权威为 Java OpenAPI 和生成 BackendComponents。业务 JSON 使用 {code,desc,data}，认证为 opaque Bearer；原始下载保留二进制，不套 JSON。旧 multipart/local 驱动、assets/access 临时 GET URL 与旧 AssetResponseDto 不再是公开契约。

| 路径（/api/v1 前缀） | 用途 |
| --- | --- |
| POST /assets/uploads | 以 JSON 准备元数据与短时直传票据 |
| GET /assets/uploads/{id} | 读取同一票据并核实状态/恢复 |
| POST /assets/uploads/{id}/complete | 验证原始字节并完成确认，未知结果沿原资产重试 |
| GET /assets/{id} | 读取本人资产元数据 |
| GET /assets/{id}/content | 认证后下载不可变私有字节 |

浏览器用独立 fetch PUT 原始 File，应用 Authorization/Cookie 不发送到 S3，也不记录签名 URL。重复 PUT 的 412 不能代替服务器确认；先核实票据并调用 complete。失败与取消保持原稳定资产 ID，不能盲目重新上传或覆盖字节。服务端校验 owner、大小、内容类型与 SHA256；正式正文/历史只保存 assetId 与展示信息，不保存票据。

博客封面上传在选定图片时分配操作 ID。准备请求的响应丢失时，客户端沿用同一操作 ID 重试；拿到资产 ID 后，沿用该资产恢复上传。

上传准备、S3 传输和确认都属于上传中，导航/退出保护覆盖完整过程。HTML、图片和图表继续使用同一私有字节流程；CORS 与独立端点由服务端运维配置，见 [媒体操作](media-operations.md)。不能用旧清理器扫描或删除 Java 对象桶。
