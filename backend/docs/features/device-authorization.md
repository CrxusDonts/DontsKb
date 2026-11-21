# 设备授权

数据库编号说明：本文旧 Vxx 是历史切片编号，现已并入 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)。当前 V1 只用于全新空库，后续从 V2 起增量追加；历史编号和验收引用不表示当前基线已重跑。

浏览器使用普通账号登录。CLI或扩展先申请十分钟挑战，在浏览器显示真实自报设备名，由当前登录账号明确允许或拒绝；设备只能在允许后取得独立30天opaque
Bearer，活跃访问剩余不足15天时自动滑动续期30天并在 `X-Session-Expires-At` 返回新过期时间。没有刷新凭据、旧JWT或伪造workspace；账号归属只来自可信会话。

## 协议

- 匿名 `POST /api/v1/auth/device/authorize {displayName}`
  返回敏感deviceCode、人类userCode、verificationUri/Complete、expiresIn=600、interval=5。确认URL只含人类代码，deviceCode只出现在响应和轮询请求体。
- 已登录 `POST /auth/device/inspect {userCode}` 核对名称、时间和状态；
  `POST /auth/device/decision {userCode,decision:allow|deny}` 明确决定。同决定可重复，反向决定409，已绑定其他账号统一404。
- 匿名 `POST /auth/device/token {deviceCode}` 最少每5秒一次。等待428 `authorization_pending`；过快429 `slow_down`
  ，均附Retry-After。拒绝403，过期或重复消费400。成功返回与普通登录相同的统一LoginResult，仅可成功交换一次；传输结果丢失时重新申请挑战。
- 已登录 `GET /auth/devices?page=1&pageSize=20` 返回真实PageResult。`POST /auth/devices/{id}/revoke`
  撤销自己的单个设备，重复撤销幂等，保留浏览器和其他设备。
- `POST /auth/logout` 对普通浏览器只撤销当前会话；设备凭据注销同时撤销其可信设备会话和设备记录，`revokedAt`
  随之更新，其他会话保留。设备身份从服务端会话取得，不接受请求自报。

默认浏览器确认入口为 `http://localhost:5173/authorize-device`。通过 `BACKEND_APP_ORIGIN`
配置，不从请求Host或客户端URL推导。正式环境要求HTTPS；HTTP仅允许回环开发入口。

已登录 `GET /api/v1/application` 返回统一响应，data为`{webOrigin}`，同样来自`BACKEND_APP_ORIGIN`
。桌面和移动客户端用它确定可信Web与发布预览入口；不能用请求Host或任意消息来源扩大origin信任。

## 数据与事务

V17仅保存挑战摘要、状态和设备元数据，不保存原始deviceCode、userCode或Bearer。Sa-Token官方Redisson适配保存真实会话，设备类型为独立服务器UUID。可信决定、轮询间隔和一次性消费使用数据库行锁；等待错误在用例事务提交后才映射HTTP，不能回滚轮询时间。

签发设备会话后若数据库失败或事务回滚，撤销本次Redis会话作为补偿，不影响其他会话。撤销先使Redis会话失效，再持久化撤销元数据；结果不明时可幂等重试。每账号最多100个未过期、未撤销设备。共享限流使用Redisson
RRateLimiter，原始凭据不进日志。

## 验证

`DeviceAuthorizationFlowTest`按完整授权流程覆盖验证、可信归属、等待、一次消费、补偿和撤销。`DeviceAuthorizationIT`
使用专用PostgreSQL/Redis及真实JAR，覆盖并发交换仅一次成功、重启后撤销仍有效、浏览器会话保留、拒绝与过期、SQL故障后Redis补偿及共享429。

完整schema见[OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml)
，维护片段为[设备契约](../contracts/device-openapi.yaml)。
