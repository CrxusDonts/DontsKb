# 依赖与官方资料

[文档导航](README.md)

## 查阅顺序

1. 从根 `pom.xml` 的版本属性、Boot BOM 和 `./mvnw dependency:tree` 确认实际版本。
2. 查看匹配版本的官方文档、Javadoc、Release Notes 和源码；必要时打开对应 tag。
3. 找到本仓库配置、使用位置和测试。没有使用位置就不能写成已接入。
4. 用最小可执行测试验证所需行为及依赖组合，更新本表与必要 ADR。

首次登记核对日期：2026-11-07。Maven Central 中存在正式产物只证明版本已发布，不证明组合兼容。下表区分实际模块依赖、仅在 dependencyManagement 登记的候选和未登记的规划；版本存在不等于运行验证成功，当前验证入口见[测试说明](testing.md)。

## 运行与测试基线

| 组件 | 版本来源 / 状态 | 官方资料 | 仓库入口 |
| --- | --- | --- | --- |
| Java 25 | `java.version` / 已使用 | [Java 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/) | Enforcer 与源码 |
| Maven 3.9.16 | `.mvn/wrapper/maven-wrapper.properties` / 已使用 | [Wrapper](https://maven.apache.org/tools/wrapper/)、[Settings](https://maven.apache.org/settings.html) | [pom.xml](../pom.xml)、腾讯云优先的 [.mvn/settings.xml](../.mvn/settings.xml) |
| Spring Boot 4.1.2 | parent / 已使用 | [Boot 4.1 文档](https://docs.spring.io/spring-boot/4.1/index.html) | [启动入口](../backend-app/src/main/java/com/donts/backend/DontsBackendApplication.java) |
| Spring MVC、Actuator | Boot BOM / 已使用 | [Spring 文档](https://docs.spring.io/spring-framework/reference/)、[Actuator](https://docs.spring.io/spring-boot/reference/actuator/index.html) | [配置](../backend-app/src/main/resources/application.yaml)、[协议测试](../backend-app/src/test/java/com/donts/backend/http/ProtocolErrorsTest.java)、[真实 HTTP](../backend-app/src/test/java/com/donts/backend/integration/BackendHttpIT.java) |
| Jackson 3 | Boot BOM / common 与 HTTP 共用 | [Jackson 官方仓库](https://github.com/FasterXML/jackson-databind) | common 的 JsonUtils 统一不可变 JsonMapper；app 注册同一 HTTP Bean，领域无 Jackson 依赖 |
| SLF4J、Logback | Boot BOM / 已使用 | [SLF4J](https://www.slf4j.org/manual.html)、[Logback](https://logback.qos.ch/manual/) | 业务仅通过 SLF4J 参数化日志；Boot 默认 logging starter 提供 Logback；[异常边界](../backend-app/src/main/java/com/donts/backend/http/ApiErrors.java)、[初始化日志](../backend-app/src/main/java/com/donts/backend/configuration/BackendConfiguration.java) |
| JUnit Jupiter、AssertJ、Mockito | Boot BOM / 测试 | [JUnit](https://docs.junit.org/current/user-guide/)、[AssertJ](https://assertj.github.io/doc/)、[Mockito](https://javadoc.io/doc/org.mockito/mockito-core) | `src/test/java` |
| Awaitility 4.3.0 | Boot BOM / app显式测试依赖 | [官方使用指南](https://github.com/awaitility/awaitility/wiki/Usage) | [HTTP readiness等待](../backend-app/src/test/java/com/donts/backend/integration/BackendTestSupport.java)、Redis恢复与网页预览后台状态；基于条件而非固定sleep |
| Testcontainers 2.0.5 | `testcontainers.version` / 测试 | [PostgreSQL 模块](https://java.testcontainers.org/modules/databases/postgres/) | [BackendHttpIT](../backend-app/src/test/java/com/donts/backend/integration/BackendHttpIT.java)、[ContainerStartupIT](../backend-app/src/test/java/com/donts/backend/integration/ContainerStartupIT.java) |
| PostgreSQL JDBC、Flyway | Boot BOM / 应用运行依赖 | [PG JDBC](https://jdbc.postgresql.org/documentation/)、[Flyway](https://documentation.red-gate.com/flyway) | [正式迁移](../backend-app/src/main/resources/db/migration/V1__identity_and_knowledge.sql)，应用与真实测试共用 |
| PostgreSQL 17.6 | Compose 与 Testcontainers / 已使用 | [PostgreSQL 17](https://www.postgresql.org/docs/17/) | `postgres:17.6-alpine`；账号、文档、JSONB 与修订历史 |
| Redis 7.4.2、Redisson 4.8.0 | 镜像与 redisson.version 固定 / 已使用 | [Redis](https://redis.io/docs/latest/)、[Redisson](https://redisson.pro/docs/) | `redis:7.4.2-alpine`；会话与共享登录限流；[Compose](../compose.dev.yaml) |
| SeaweedFS 4.52 | Compose / 真实 S3 验收 | [官方仓库](https://github.com/seaweedfs/seaweedfs) | chrislusf/seaweedfs:4.52；私有 S3 桶与持久卷，开发/测试使用 |
| AWS SDK for Java v2 2.57.4 | aws-sdk.version BOM / asset 已使用 | [官方文档](https://docs.aws.amazon.com/sdk-for-java/latest/developer-guide/home.html) | s3 + url-connection-client；显式凭据、path-style、条件新建、有限超时与单次尝试 |
| ArchUnit 1.5.1 | `archunit.version` / 测试 | [用户指南](https://www.archunit.org/userguide/html/000_Index.html) | [架构检查](../backend-app/src/test/java/com/donts/backend/bootstrap/ArchitectureTest.java) |
| Checkstyle 13.5.0 / Maven插件3.6.0 | 固定插件依赖 / validate已接入 | [圈复杂度](https://checkstyle.org/checks/metrics/cyclomaticcomplexity.html)、[重复字符串](https://checkstyle.org/checks/coding/multiplestringliterals.html)、[Maven检查](https://maven.apache.org/plugins/maven-checkstyle-plugin/check-mojo.html) | [规则](../config/checkstyle.xml)；生产源码复杂度20、同文件字面量最多2次，不检查测试夹具 |
| Spotless 3.11.0 | `spotless.version` / 构建 | [Maven 文档](https://github.com/diffplug/spotless/tree/main/plugin-maven) | `pom.xml`，格式器另固定版本 |

## 业务组件与基础工具

| 组件 | 状态与用途 | 官方资料 | 使用边界 |
| --- | --- | --- | --- |
| MyBatis-Plus 3.5.18 | 已使用，`mybatis-plus.version` | [Boot 集成](https://baomidou.com/getting-started/)、[持久层接口](https://baomidou.com/guides/data-interface/) | Boot 4 Starter；[账号 Mapper](../identity/src/main/java/com/donts/backend/identity/infrastructure/persistence/AccountMapper.java) 使用 BaseMapper，[文档 Mapper](../knowledge/src/main/java/com/donts/backend/knowledge/infrastructure/persistence/document/DocumentMapper.java) 显式 SQL 处理 JSONB 和修订条件 |
| Sa-Token 1.46.0 | 已使用，`sa-token.version` | [Boot 集成](https://sa-token.com/start/example.html)、[官方仓库](https://github.com/dromara/Sa-Token) | Boot 4 Starter + 官方 sa-token-redisson / sa-token-jackson3；[会话适配](../identity/src/main/java/com/donts/backend/identity/infrastructure/session/SaTokenSessions.java)，不透明 Bearer 12 小时，不采用 JWT |
| Spring Security Crypto | Boot BOM / 已使用 | [密码存储](https://docs.spring.io/spring-security/reference/features/authentication/password-storage.html) | BCrypt cost 12，仅使用密码编码能力，未引入 Spring Security Web 过滤器链 |
| Lombok 1.18.48 | Boot BOM / 已使用 | [官方文档](https://projectlombok.org/) | 各使用模块显式声明 provided 编译期依赖；纯赋值依赖注入用 @RequiredArgsConstructor，简单访问器用 @Getter/@Setter，日志用 @Slf4j；根 compiler plugin 显式配置注解处理器；业务初始化构造保留，record 不额外套注解 |
| AgentScope Java 2.0.4 | agent 实际依赖，`agentscope.version` | [Java 文档](https://java.agentscope.io/)、[Release](https://github.com/agentscope-ai/agentscope-java/releases) | [接入边界](agent-runtime.md)；2.0.4 Harness/JDBC/OpenAI-compatible传输；已核对正式sources并建立真实合约测试，真实模型兼容性未验收 |
| Commons Lang 3.21.0 | 候选，`commons-lang3.version` | [文档与 Javadoc](https://commons.apache.org/proper/commons-lang/) | 字符串、数组等 JDK 补充 |
| Commons IO 2.22.0 | 候选，`commons-io.version` | [文档与 Javadoc](https://commons.apache.org/proper/commons-io/) | 流与文件操作；明确资源所有者 |
| Guava 33.8.0-jre | 候选，`guava.version` | [官方指南](https://github.com/google/guava/wiki) | Multimap、Multiset、Range 等；常规能力优先 JDK |
| Commons Compress 1.28.0 | 已使用，`commons-compress.version` | [文档与 Javadoc](https://commons.apache.org/proper/commons-compress/) | knowledge.importexport ZIP目录/CRC与解包；路径穿越、链接与解压预算由应用限制 |
| Commons Text、Codec | 规划，按需引入 | [Text](https://commons.apache.org/proper/commons-text/)、[Codec](https://commons.apache.org/proper/commons-codec/) | 指定文本或编解码需求再引入正式版 |
| Caffeine | 规划，本地缓存 | [官方指南](https://github.com/ben-manes/caffeine/wiki) | 明确容量、失效和数据一致性要求 |
| MapStruct | 规划，对象映射 | [官方文档](https://mapstruct.org/documentation/) | 当前简单映射直接书写，没有引入 MapStruct |
| WireMock | 规划，外部 HTTP 测试 | [官方文档](https://wiremock.org/docs/) | 验证实际客户端行为，覆盖失败与取消 |
| CommonMark 0.32.0 | 已使用，commonmark.version | [官方源码](https://github.com/commonmark/commonmark-java/tree/commonmark-parent-0.32.0)、[Release](https://github.com/commonmark/commonmark-java/releases/tag/commonmark-parent-0.32.0)、[Javadoc](https://javadoc.io/doc/org.commonmark/commonmark/0.32.0/) | knowledge显式依赖commonmark与同版本commonmark-ext-gfm-strikethrough，解析器预算与AST领域预算共同生效；适配器不执行HTML或请求URL |
| jsoup 1.24.1 | 已使用，`jsoup.version` | [官方文档](https://jsoup.org/)、[版本说明](https://jsoup.org/news/release-1.24.1) | HTML导入保留原始字节；网页元数据仅解析实际声明，不执行脚本或下载远程图 |
| Apache HttpClient 5.6.5 | 已使用，`httpclient5.version` | [官方文档与源码入口](https://hc.apache.org/httpcomponents-client-5.6.x/) | capture每跳验证全部DNS并钉住实际连接IP；关闭代理、重试、Cookie、认证和自动跳转，具有全程deadline |

运行依赖分布：`identity` 使用认证、Redis、密码摘要和账号持久化，`knowledge` 使用文档持久化及身份/附件公开 API；`asset` 承载私有附件元数据和 S3 SDK 适配；`backend-app` 组装 Web、Actuator、数据库驱动及 Flyway；`common` 提供纯错误包、共用 DTO 和 JSON 工具，错误包通过架构测试禁止依赖 Jackson；`knowledge` 的导入导出功能实际使用 Commons Compress 与 jsoup，`blog` 承载博客发布规则。OpenAPI 是静态文件，没有 springdoc 运行依赖。Guava 候选尚未成为实际业务依赖；AgentScope 已由 agent 显式接入；已接入的 Commons 组件以本页版本表与实际 POM 为准。

Sa-Token 会话、共享限流与 Redis readiness 共用 Redisson；RRateLimiter 使用 OVERALL 模式、账号 10/60 秒、直接来源地址 60/60 秒，空闲 5 分钟清理关联键。旧 RedisTemplate/Lettuce 与 Lua 固定窗口已被替换，不能从依赖候选登记推断仍在运行。

不在本表保存凭据、生产地址或完整厂商教程。新接入组件应补上本仓库可执行使用样例和错误/生命周期测试。版本升级不能只修改数字，应记录实际验证范围。

AgentScope 2.0.4 的 `agentscope-harness`、`agentscope-extensions-jdbc` 与 `agentscope-extensions-model-openai` 仅在 agent 接入。Boot收敛Reactor；框架Jackson2与产品Jackson3并存，未全局替换JsonCodec，不引入Jedis客户端。真实MVC/JDBC/SSE与默认工具关闭通过独立测试核验，详见[运行边界](agent-runtime.md)。


## Agent Memory与MCP实际适配

本轮再次核对Maven Central的2.0.4 sources：旧core `LongTermMemory`已废弃，当前使用Harness `MemoryGetTool`与只读虚拟`WorkspaceManager`读取产品确认的PG记忆；不打开本地文件或SQLite。MCP使用正式`McpAsyncClientWrapper/McpTool`，其实际传递SDK为0.17.2，参数、工具schema和流式HTTP API均以该版本sources核实。未采用上游main/预发布示例。

SDK默认JDK HttpClient不能固定DNS到socket，Agent对其标准HttpClient接口提供有界适配，底层复用已选Apache HttpClient5 5.6.5的DNS resolver/直接连接/TLS能力；agent直接声明该既有依赖，不新增WebFlux或另一套Jackson mapper。模型/MCP SDK留在Jackson2侧，产品HTTP/JSONB留在Jackson3侧，跨边界使用公开值和JSON文本。

正式产物：[AgentScope harness 2.0.4 sources](https://repo.maven.apache.org/maven2/io/agentscope/agentscope-harness/2.0.4/agentscope-harness-2.0.4-sources.jar)、[MCP SDK 0.17.2 sources](https://repo.maven.apache.org/maven2/io/modelcontextprotocol/sdk/mcp-core/0.17.2/mcp-core-0.17.2-sources.jar)。实际边界与未验证项目见[Agent运行](agent-runtime.md)。

受控写入继续使用2.0.4正式 `McpTool`（写工具 `readOnly=false`，回执查询为只读）和 Harness 原生 ASK/ConfirmResult/外部结果恢复，不新增依赖或采用上游main接口。执行状态以产品PG外部操作及租约为准，远端部署契约见[Agent运行](agent-runtime.md#经审批的外部服务操作)。
