# 工具服务设置

统一「设置 → 连接与授权」提供 Tavily、E2B 与出站代理（`outbound_proxy`）配置。每个账号单独管理启用状态、API Key / 代理 Bearer 令牌、E2B 固定模板 ID 与出站代理 `endpointUrl`；模型在「模型服务」管理。没有业务环境变量、旧别名或本地模板文件回退，未配置的工具不暴露给 Agent。

## 保存和恢复

GET/PUT `/api/v1/agent/service-settings/{provider}`，provider 为 `tavily`、`e2b` 或 `outbound_proxy`，使用 opaque Bearer 和统一 ApiResponse，响应 `Cache-Control: no-store`。只返回是否配置过 Key/令牌、revision、启用状态、模板、代理地址 `endpointUrl`、主密钥就绪和本地可用状态，不返回 Key/令牌/密文。`available=true` 仅说明配置完整且可解密，不表示真实供应商已连接或额度足够。

保存携带 UUID operationId 和 baseRevision。`apiKey=null` 保留现有 Key 或代理令牌；替换时填写新值，清除需 `clearCredential=true` 且关闭服务。启用必须有 Key/令牌；E2B 还要求有效模板 ID；`outbound_proxy` 启用时必须提供合法 `endpointUrl`（仅允许 HTTPS，测试回环模式下允许明确放行的回环 HTTP，禁止 userinfo/查询参数/片段与私网/本地字面量，规范化剥离末尾斜杠），且禁用 `templateId` 与 `allowInternet`；Tavily 与 E2B 不接受 `endpointUrl`。Key 上限4096字符，不接受空白或换行。模板只接受1–100字符的字母、数字、下划线、短横线。

同操作同输入精确重放原始回执；异输入返回 operation_conflict。修订冲突返回 revision_conflict，不覆盖当前配置。前端保留未提交输入，读取最新版后须单独确认保存；未知网络结果重试复用原请求。切换账号/origin 清除表单和晚到响应，Key 不进入浏览器持久存储或查询缓存。

## 凭据和执行

当前 [V1 基线](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 包含配置头、不可变版本、幂等回执和任务服务版本绑定表（原 V67 切片）。Key 复用 AES-256-GCM，使用 `service:provider:version` 命名空间及可信 owner 作为 AAD；部署 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY` 保护页面保存的业务凭据，与模型命名空间隔离。主密钥缺失不生成临时值，不允许保存新 Key，配置显示不可用。密文和主密钥须分开备份并保留旧版本。

任务受理事务锁住账号服务配置并冻结版本，E2B 模板也从该版本读取，避免轮换过程模板/Key错配。后续 Tavily 请求/研究轮询、E2B 实例创建、连接与续租使用任务的原始版本。新任务使用最新版本。停用服务阻止新派发/续租，原沙箱终止及结果核实仍使用其原始凭据版本；清除当前Key不会删掉旧版本，否则无法清理旧实例。模板变化不自动改写既有作品环境。

E2B 控制面 Key 仅后端请求内存使用，不传入沙箱、模型、工具结果或工作区。任意代码执行仍要求私有 S3 和独立的 `BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY`；图表程序复用同一通用环境，业务服务器不运行浏览器。供应商轮换后旧 Key 在供应商侧被撤销时，原任务/清理可能失败，系统不会换用另一个账号或新 Key 冒充原绑定成功。

## 模型入口和验收

当前 V1 不提供部署模型默认值/来源（原 V66 切片），未选个人默认时返回 null。环境中的模型地址、名称、Key、推理参数不再提供模型。旧部署会话选择不再作为可派发配置；个人模型与历史回执保留。

确定性测试无需供应商凭据。真实供应商验收只使用显式私有 `TEST_MODEL_BASE_URL`、`TEST_MODEL_API_KEY`、`TEST_MODEL_NAME`、`TEST_E2B_API_KEY`、`TEST_E2B_TEMPLATE_ID`、`TEST_TAVILY_API_KEY`；验收脚本为隔离账号通过正式设置接口保存，不传给普通Java启动。模板构建器同样使用显式测试Key，产出的模板ID填入页面。保存及合成传输测试不能替代真实 Tavily/E2B/模型验证。

当前 V1 只面向全新空库，不再提供旧 V67 的升级执行路径。已应用旧链的库不能直接启动此版本；已有沙箱实例仍须由所属旧运行版本使用其原始凭据终止并核实，不能用新 Key 冒充原实例核实，也不自动抹掉租约或声称已关闭。原 V66/V67 编号仅用于历史背景，正式源码和历史回执的保存边界不变；新库与文章迁入见[运维说明](../operations.md#新-v1-基线与文章迁入)。
