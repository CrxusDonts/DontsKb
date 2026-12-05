# 工具服务设置

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明个人账号级工具服务（Tavily、E2B 与出站代理 `outbound_proxy`）的凭据加密保存、版本冻结与任务绑定机制。模型服务配置见 [模型服务设置](model-settings.md)，数据库基线与迁移边界见 [本地操作与交付边界](../operations.md#v1-数据库基线)。

「设置 / 连接与授权」统一管理账号的 Tavily、E2B 与出站代理（`outbound_proxy`）配置。每个账号独立维护启用状态、API Key 或代理 Bearer 令牌、E2B 固定模板 ID 与出站代理 `endpointUrl`。服务端不提供业务环境变量、旧别名或本地模板文件回退，未启用的工具服务不会暴露给 Agent。

## 保存、幂等与校验

接口为 `GET/PUT /api/v1/agent/service-settings/{provider}`，其中 `provider` 为 `tavily`、`e2b` 或 `outbound_proxy`。调用要求 opaque Bearer 鉴权，响应遵循统一 `ApiResponse` 并附带 `Cache-Control: no-store`。

- `GET` 仅返回是否已配置凭据、`revision`、启用状态、模板 ID、`allowInternet`（仅 E2B）、`endpointUrl`（仅 `outbound_proxy`）、主密钥就绪状态及本地可用状态，绝不返回明文 Key、令牌或密文。`available=true` 仅代表配置完整且本地可解密，不代表外部供应商在线或余额充足。
- `PUT` 必须携带客户端 UUID `operationId` 与 `baseRevision`：
  - `apiKey=null` 表示保留现有凭据；填入新字符串表示轮换；清空需同时传 `clearCredential=true` 并关闭启用状态；
  - 启用服务时必须已存在有效凭据；E2B 启用还要求有效模板 ID（1–100 字符的字母、数字、下划线或短横线），并可选配置 `allowInternet`（默认 `false`）；
  - `outbound_proxy` 启用时必须提供合法 `endpointUrl`（仅允许 HTTPS；显式测试回环模式允许本机回环 HTTP；禁止 `userinfo`、查询参数、片段及私网/本地字面量，并自动剥离末尾斜杠），禁止设置 `templateId` 与 `allowInternet`；Tavily 与 E2B 不接受 `endpointUrl`；
  - Key / 令牌上限 4096 字符，禁止空白字符或换行。
- 同账号同 `operationId` 且输入完全一致时原样重放历史回执，异输入返回 `operation_conflict`；修订过期返回 `revision_conflict`。前端在冲突时保留用户输入，拉取最新版后再由用户确认保存；切换账号或 origin 时清空表单与迟到响应，凭据不进入浏览器持久存储或查询缓存。

## 凭据加密与任务版本绑定

- 配置头、不可变凭据版本、幂等回执与任务服务版本绑定表均已纳入 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)（含 `agent_tool_service_versions.allow_internet` 与 Tavily 禁用该列的检查约束）。
- 凭据使用 AES-256-GCM 加密持久化，采用 `service:provider:version` 命名空间与可信 `ownerId` 作为 AAD，由部署环境变量 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY` 保护（与模型服务命名空间隔离）。主密钥缺失时不生成临时值、拒绝保存新凭据并将配置标记为不可用。密文与主密钥须分离备份，且保留历史加密版本。
- 任务受理事务锁定账号服务配置并冻结对应版本，E2B 模板 ID 与 `allowInternet` 同样随该版本冻结，避免轮换期间出现模板与 Key 错配。任务运行中的 Tavily 请求/研究查询、E2B 实例创建/连接/续租始终绑定该原始版本；新任务则使用最新生效版本。
- 停用服务只阻止新派发与续租，不影响既有远端沙箱的终止与核实；清除当前 Key 不会删除历史凭据版本，确保回收器仍可使用原凭据关闭遗留实例。若供应商侧已提前撤销旧 Key，原任务清理会如实报错，系统不会切换为新 Key 或其他账号凭据冒充释放成功。
- E2B 控制面 Key 仅在后端请求内存短暂使用，不传入沙箱、模型上下文、工具结果或工作区。任意代码沙箱另需私有 S3 与独立的 `BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY`。

## 模型边界与测试凭据

- 当前不提供部署级默认模型回退，未配置个人默认模型时返回 `null`；环境变量中的模型地址、名称与密钥不再作为运行期模型来源。
- 离线单测与确定性回归无需外部凭据。真实供应商验收通过显式私有测试环境变量 `TEST_MODEL_BASE_URL`、`TEST_MODEL_API_KEY`、`TEST_MODEL_NAME`、`TEST_E2B_API_KEY`、`TEST_E2B_TEMPLATE_ID`、`TEST_TAVILY_API_KEY` 驱动，由验收脚本为隔离测试账号调用正式设置接口保存，不注入普通 Java 启动流程。
- [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 仅面向全新空库初始化，后续变更自 `V2` 起增量追加；初始化与运维约束见 [本地操作与交付边界](../operations.md#v1-数据库基线)。
