# Redis、会话与登录限流

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明后端唯一 Redis 客户端（Redisson `4.8.0`）、Sa-Token（`1.46.0`）会话持久化及分布式登录限流实现。认证与错误码总览见 [公开契约](../contracts.md)。

整个 Java 单体仅通过 `identity` 模块创建并维护一份 `RedissonClient`（应用关闭时由 Bean `shutdown` 释放）。代码库不引入 Spring Data Redis、Lettuce、`RedisTemplate` 或自写 Lua 限流脚本。

## 客户端组装与会话存储

- `RedissonConfiguration` 直接基于 Redisson Core 组装单机客户端，全局默认使用 `StringCodec`，防止 Redis 值走 JDK/Kryo 原生对象反序列化。认证密码通过独立配置注入，不拼入连接串或日志。
- 会话存储采用官方 `SaTokenDaoForRedisson`（共用同一 `RedissonClient` 与 `StringCodec`），会话对象经官方 `sa-token-jackson3` 插件按其白名单完成 JSON 序列化，与业务层 `JsonUtils` 隔离。不自建 Session DAO、过期管理器或自定义锁。
- 认证会话保持不透明 opaque Bearer 形态，初始有效期 30 天（`2,592,000` 秒），活跃访问且剩余有效期不足 15 天时自动滑动续期 30 天，并在响应头 `X-Session-Expires-At` 返回最新过期时刻；注销立即撤销当前凭据。会话状态持久保存在 Redis 中，不因 Java 进程重启而自动失效。

## 配置参数与健康检查

| Spring 配置键 | 来源或默认值 | 行为 |
| --- | --- | --- |
| `spring.data.redis.host` | `BACKEND_REDIS_HOST`（默认 `127.0.0.1`） | 单机 Redis 主机 |
| `spring.data.redis.port` | `BACKEND_REDIS_PORT`（默认 `6379`） | 端口（`1..65535`） |
| `spring.data.redis.password` | `BACKEND_REDIS_PASSWORD`（默认空） | 空值时不发送密码认证 |
| `spring.data.redis.username` | 可选，无默认 | 显式配置时用于 Redis ACL |
| `spring.data.redis.database` | 可选，默认 `0` | 非负数据库编号 |
| `spring.data.redis.connect-timeout` | `application.yaml` 为 `3s` | 建连超时（≥ 1 ms） |
| `spring.data.redis.timeout` | `application.yaml` 为 `3s` | 命令响应超时（≥ 1 ms） |

连接池配置为普通连接上限 8（最小空闲 1）、订阅连接上限 2（最小空闲 1）、工作线程与 Netty 线程各 2；命令自动重试次数设为 `0`，避免超时响应未知时重复扣减登录限流配额。应用启动时即校验 Redis 连接，连接失败直接中止启动。

`backend-app` 健康探针复用同一 `RedissonClient` 提供 `/health/ready` 的 `redis` 检查项；运行期 Redis 故障在全局 HTTP 边界映射为 `503 dependency_unavailable`，不伪装为登录认证失败。

## 登录与设备限流

- `RedissonIdentityThrottle` 基于 `RRateLimiter`（`RateType.OVERALL`）执行非阻塞 `tryAcquire()`，使多实例共享同一限流配额：
  - 同一来源地址每 60 秒最多 60 次；
  - 同一归一化账号每 60 秒最多 10 次。
- 成功与失败登录均消耗额度；设备授权请求沿用同一限流实现与空闲清理机制，保留各自操作键与窗口配额。
- 判定顺序固定为先查来源地址、再查账号：来源地址已被限流时不再消耗目标账号额度；账号被限流时来源地址额度保持扣除。任一触发均返回 `429 rate_limited` 与 `Retry-After: 60`。
- 限流键名采用 `donts:login:rate:address:<SHA256>` 与 `donts:login:rate:account:<SHA256>`，不落盘原始 IP 或账号。`trySetRate` 仅初始化不存在的限流器，并配置 5 分钟 `keepAlive`（长于 60 秒窗口），停止访问后自动过期清理。

## 验证与官方参考

- `RedisInfrastructureTest` 通过 Mockito 隔离 Redisson 边界，覆盖额度参数、全局模式、空闲过期、地址优先顺序、键哈希脱敏、连接配置、官方 DAO 及依赖异常映射；真实会话跨重启、注销、限流与 TTL 在隔离 Redis + 打包 JAR 集成测试中验证。
- 官方参考：[Redisson 4.8.0 `RRateLimiter`](https://github.com/redisson/redisson/blob/redisson-4.8.0/redisson/src/main/java/org/redisson/api/RRateLimiter.java)、[Redisson `keepAlive` 实现](https://github.com/redisson/redisson/blob/redisson-4.8.0/redisson/src/main/java/org/redisson/RedissonRateLimiter.java)、[Sa-Token 1.46.0 Redisson DAO](https://github.com/dromara/Sa-Token/blob/v1.46.0/sa-token-plugin/sa-token-redisson/src/main/java/cn/dev33/satoken/dao/SaTokenDaoForRedisson.java)、[Sa-Token Jackson 3 插件](https://github.com/dromara/Sa-Token/tree/v1.46.0/sa-token-plugin/sa-token-jackson3)。
