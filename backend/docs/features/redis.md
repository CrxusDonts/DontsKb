# Redis、会话与登录限流

[文档导航](../README.md) · [认证与公开契约](../contracts.md)

Redis 由 identity 模块的一份 RedissonClient 管理，应用关闭时通过 Bean 的 `shutdown` 销毁。业务不使用 Spring Data
Redis、Lettuce、RedisTemplate 或自写 Lua。Redisson 版本为 4.8.0；Sa-Token 官方 Redisson DAO 与 Jackson 3 插件均为 1.46.0。

## 客户端与会话

`RedissonConfiguration` 使用 Redisson core 手动组装单机客户端，不引入依赖 Spring Data Redis 的 Starter。全局使用
StringCodec，避免 Redis 值进入 JDK/Kryo 原生对象反序列化路径；密码通过独立配置设置，不放进连接地址或日志。

会话使用官方 `SaTokenDaoForRedisson`，与业务限流共用同一客户端；DAO 也默认使用 StringCodec。Sa-Token 的会话对象由官方
`sa-token-jackson3` 插件按其类型白名单转换 JSON，业务正文与 HTTP 则继续使用 common 的统一 JsonUtils，双方不混用多态策略。没有自建
Session DAO、过期管理器或锁管理器。

认证公开契约保持不透明 Bearer、30 天初始有效期及剩余不足 15 天自动滑动续期（通过 `X-Session-Expires-At` 响应头返回）、Redis 中持久化会话、注销撤销当前凭据。应用进程重启不会主动清空会话；是否仍有效取决于
Redis 内记录及其 TTL。

## 配置

沿用现有配置和环境变量，不在本专题记录实际凭据。

| Spring 配置键                       | 来源或默认值                         | 行为                      |
|-------------------------------------|--------------------------------------|---------------------------|
| `spring.data.redis.host`            | `BACKEND_REDIS_HOST`，默认 127.0.0.1 | 单机 Redis 主机           |
| `spring.data.redis.port`            | `BACKEND_REDIS_PORT`，默认 6379      | 端口，范围 1–65535        |
| `spring.data.redis.password`        | `BACKEND_REDIS_PASSWORD`，默认空     | 空值不发送密码认证        |
| `spring.data.redis.username`        | 可选，无默认账号                     | 显式配置时用于 Redis ACL  |
| `spring.data.redis.database`        | 可选，默认 0                         | 非负数据库编号            |
| `spring.data.redis.connect-timeout` | application.yaml 为 3s               | 建立连接超时，至少 1 毫秒 |
| `spring.data.redis.timeout`         | application.yaml 为 3s               | 命令响应超时，至少 1 毫秒 |

普通连接池上限 8、最小空闲 1；订阅连接池上限 2、最小空闲 1；工作线程与 Netty 线程各 2。命令自动重试次数设为
0，避免请求结果未知时重复消费登录额度。客户端启动时连接 Redis，配置或连接失败会使应用启动失败。

readiness 由应用组装层使用同一 RedissonClient 检查 Redis，继续保持 `/health/ready` 中的 `redis` 检查项；不会并行启动第二套
Lettuce 客户端。Redis 运行异常在统一 HTTP 边界转换为 503、`dependency_unavailable`，不能伪装成登录失败或继续创建会话。

## 登录限流

`RedissonIdentityThrottle` 统一实现登录与设备请求的限流边界，使用成熟的 `RRateLimiter`，每次非阻塞 `tryAcquire()`；
`RateType.OVERALL` 让所有应用实例共用同一额度：同一来源地址每 60 秒最多 60 次，同一归一化账号每 60 秒最多 10
次。成功与失败的登录都会消费额度。设备请求保留各自操作键与额度，窗口和空闲清理规则只有一份实现。

先检查来源地址，再检查账号。地址已被拒绝时不再消耗其他账号额度；账号拒绝时来源地址额度仍已消耗。任一拒绝返回 HTTP 429、
`rate_limited`，统一边界保留 `Retry-After: 60`。

键名分别为 `donts:login:rate:address:<SHA256>` 与 `donts:login:rate:account:<SHA256>`，不保存原始地址或账号。`trySetRate`
只初始化不存在的限流器，不因新请求而重置配额；keepAlive 为 5 分钟，大于 60 秒限流周期。Redisson
在尝试获取额度时续期配置键及其关联计数、许可集合；停止访问后关联键会过期，匿名请求不会留下永久限流键。

快速回归 `RedisInfrastructureTest` 通过 Mockito 隔离 Redisson 外部边界，验证额度、全局模式、空闲过期参数、来源地址拒绝顺序、键脱敏、连接参数、官方
DAO 和依赖失败传播。真实协议、会话重启后读取、撤销、额度与 TTL 仍须通过专用 Redis 及真实 JAR 集成验收，不能以 Mock 回归替代。

## 官方依据

- [Redisson 4.8.0 RRateLimiter API](https://github.com/redisson/redisson/blob/redisson-4.8.0/redisson/src/main/java/org/redisson/api/RRateLimiter.java)
- [Redisson 4.8.0 限流器实现与 keepAlive](https://github.com/redisson/redisson/blob/redisson-4.8.0/redisson/src/main/java/org/redisson/RedissonRateLimiter.java)
- [Sa-Token 1.46.0 官方 Redisson DAO](https://github.com/dromara/Sa-Token/blob/v1.46.0/sa-token-plugin/sa-token-redisson/src/main/java/cn/dev33/satoken/dao/SaTokenDaoForRedisson.java)
- [Sa-Token 1.46.0 Jackson 3 插件](https://github.com/dromara/Sa-Token/tree/v1.46.0/sa-token-plugin/sa-token-jackson3)
