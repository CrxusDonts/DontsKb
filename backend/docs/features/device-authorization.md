# 设备授权

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明 CLI、浏览器扩展与原生客户端的设备挑战授权协议、30 天滑动会话及单设备撤销边界。完整接口定义见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml)。

Web 端使用普通账号密码登录；CLI 与浏览器扩展等外部设备先发起 10 分钟设备挑战，在浏览器页面展示设备自报名称，由当前已登录账号明确允许或拒绝。设备在获批后换取独立的 30 天 opaque Bearer 会话，活跃访问且剩余有效期不足 15 天时自动滑动续期 30 天，并在响应头 `X-Session-Expires-At` 返回新过期时间。系统不使用刷新令牌或 JWT，账号归属全部由服务端可信会话确定。

## 协议流程

- **发起挑战（匿名）**：`POST /api/v1/auth/device/authorize`（`{displayName}`）返回敏感 `deviceCode`、面向用户的 `userCode`、`verificationUri` / `verificationUriComplete`、`expiresIn=600`、`interval=5`。浏览器确认 URL 仅携带 `userCode`，`deviceCode` 仅出现在申请响应与轮询请求体中。
- **查询与决定（已登录）**：`POST /api/v1/auth/device/inspect`（`{userCode}`）核对设备名称、申请时间与状态；`POST /api/v1/auth/device/decision`（`{userCode, decision: "allow" | "deny"}`）提交决定。同决定可幂等重复，反向决定返回 409，已绑定其他账号统一返回 404。
- **换取令牌（匿名轮询）**：`POST /api/v1/auth/device/token`（`{deviceCode}`）最小轮询间隔 5 秒。待确认返回 `428 authorization_pending`，过快返回 `429 slow_down`（均附 `Retry-After`）；拒绝返回 403，过期或已消费返回 400。批准后返回与普通登录一致的 `LoginResult`，仅允许成功交换一次；若响应在传输中丢失，设备需重新发起挑战。
- **设备列表与撤销（已登录）**：`GET /api/v1/auth/devices?page=1&pageSize=20` 返回 `PageResult`；`POST /api/v1/auth/devices/{id}/revoke` 撤销本人单个设备（重复撤销幂等），不影响浏览器及其他设备会话。
- **登出联动**：`POST /api/v1/auth/logout` 对浏览器仅撤销当前会话；设备凭据登出同时撤销对应设备会话并更新设备记录 `revokedAt`，保留其他设备与浏览器会话。设备身份从服务端会话解析，不信任客户端自报。

默认浏览器确认入口为 `http://localhost:5173/authorize-device`，由部署变量 `BACKEND_APP_ORIGIN` 决定，不从请求 `Host` 或客户端参数推导；生产环境要求 HTTPS，HTTP 仅限本机回环开发。

已登录接口 `GET /api/v1/application` 返回 `{webOrigin}`（同样来自 `BACKEND_APP_ORIGIN`），供桌面端与移动端确定可信 Web 与发布预览来源。

## 数据、锁与补偿事务

- 设备授权挑战与设备记录表已纳入 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)，仅持久化挑战摘要、状态与设备元数据，不存储明文 `deviceCode`、`userCode` 或 Bearer 令牌。
- 实际会话由 Sa-Token 官方 Redisson 适配存储，设备类型使用独立服务端 UUID。账号级设备配额与写操作通过 `OwnerLockApi.lockOwner("identity.device", ownerId)` 事务级咨询锁串行，单账号最多同时持有 100 个未过期且未撤销的设备；单条挑战的决定、轮询节流与一次性消费由挑战记录行锁协调。等待类状态在事务提交更新轮询时间戳后再映射为 428/429 响应，避免回滚节流状态。
- 签发 Redis 会话后若数据库提交失败，触发补偿注销该次新建会话，不影响其他会话；撤销操作先失效 Redis 会话再写库，遇不确定异常可幂等重试。共享限流复用 Redisson `RRateLimiter`，原始凭据不写入日志。

## 验证入口

- `DeviceAuthorizationFlowTest`：覆盖挑战申请、归属校验、待确认/限频、一次性消费、失败补偿与单设备撤销。
- `DeviceAuthorizationIT`：基于独立 PostgreSQL / Redis 与打包 JAR，验证并发交换仅一次成功、重启后撤销生效、浏览器会话隔离、拒绝与过期、SQL 故障后 Redis 补偿及共享 429 限流。
