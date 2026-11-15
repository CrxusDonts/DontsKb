# 个人模型服务设置

统一设置的「模型服务」（`/settings?section=models`）管理当前账号的多个模型配置，各自拥有 API 基础地址、模型名称、Key 和启用状态；默认模型单独选择。Agent 的会话模型选择不改变账号默认。只使用Responses API，不提供Chat Completions选项。生产Agent开关仍关闭，本地预览按既有入口启用。

## 保存与恢复

新客户端使用 `/api/v1/agent/model-profiles` 目录及其保存、默认选择和归档接口，沿统一 opaque Bearer 和 `ApiResponse`，owner 取可信会话。旧单模型设置及 `/agent/models` 接口已删除；Key 和密文均不回显，密码框不会预填。

首次个人保存必须填写自己的Key；后续空框发送null保持个人旧凭据。每次保存携带operationId UUID与baseRevision，创建不可变新版本；同操作精确重放原结果，后续保存也不改变原回执，同操作异输入409。多设备修订冲突保留本地表单和Key；用户显式重载成功后才替换，重载失败不采用旧查询缓存。未知网络结果重试沿用原操作，修改输入另起操作且仍受CAS约束。

会话可明确选择已确认的个人配置版本；排队、审批恢复和继续执行的下一次尚未派发请求会在短事务内复验会话最新选择并预留额度。在途请求保留原绑定，已执行工具和审批回执不重放。配置不可用或所需图片能力未知时请求暂停，不自动回退其他模型。执行前必须具备当前会话选择与请求绑定。

Key仅存在当前表单/进行中请求的内存，成功后清空；不进入URL、localStorage/sessionStorage、查询/变更缓存或Agent正文/状态。保存只验证参数格式，不证明提供方接受Key或模型能力；实际任务错误沿原状态提示。本轮没有新增付费“测试连接”动作。

## 服务端主密钥

个人Key以独立AES-256-GCM主密钥加密，AAD绑定model命名空间、owner和不可变版本；复用既有GCM原语，不复用MCP的部署主密钥。服务端一次配置`BACKEND_AGENT_CREDENTIAL_MASTER_KEY`，内容为Base64编码32随机字节；不通过网页提供主密钥，不把它与密文一起保存到PG，不生成临时默认密钥。

主密钥缺失/无效时GET明确`credentialStorageReady=false`，页面禁用保存。轮换主密钥时按`backend.agent.model-settings.master-keys`保留旧版本，并选择`key-version`，旧任务仍需旧主密钥解密。丢失主密钥不能恢复旧Key；重新填写个人Key只能创建新版本。模型没有部署来源，未选个人默认时目录明确返回null；当前 V1 无部署来源与默认值（原 V66 切片）；旧部署来源不作为可派发配置。

备份必须另外安全保管所有主密钥版本，并与PG、附件备份建立版本对应；密钥文件不得进入Git、镜像、普通日志或公开备份。恢复到空目标后先恢复对应主密钥，再迁移/启动；缺密钥不能把旧配置显示为可用。

## 地址与运行边界

地址支持根基础地址或带API前缀的HTTPS，不含末尾`/responses`（尾部斜杠同样拒绝）；回环HTTP仅在部署显式允许时开放。保存时的地址格式/策略校验保留，模型不能改端点或凭据。执行使用官方Responses公开Builder，不再固定DNS结果或注入自定义HTTP；连接、代理、重定向和取消沿官方SDK行为。

当前 [V1 基线](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 包含配置头、不可变版本、操作表、模型凭据引用检查、账号模型目录、会话选择与请求绑定（原 V39/V54 切片）。保存事务中只有CPU加密和JDBC，无外部网络或长Agent执行；版本与密文AAD保持不可变。每个个人配置有独立凭据和版本；最多50个未归档配置，默认模型独立设置，归档默认时必须原子选择替代。目录分页游标绑定账号和目录修订。没有自动回退或凭据导出。

## 验证入口

```sh
python3 scripts/test_rich_content.py --test-class ModelProfilesPersistenceTest
python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario model-settings
```

第二项自建本次PG/Redis/S3和Responses合成提供方，真实Java进程、配置持久化/Key轮换、JVM重启后的旧HITL恢复与新任务、浏览器保存/密码清空/冲突/离线重载及浅深窄屏。不得把合成协议验收称为真实模型质量、真机、物理输入法或屏幕阅读器验收。实际结果见[本轮验证报告](../verification/2026-11-13-model-settings.md)。

本工作区的本地预览使用`.local/agent-model-secrets/master-v1.key`作为独立持久主密钥文件（0600），由已有私有预览启动器仅传入Java，原`agent-model.env`不覆盖。该文件是恢复个人Key所需的数据，不是可清理的测试产物；须单独安全备份。生产部署仍由部署安全配置提供主密钥。

## 原生推理摘要

模型设置中的“显示推理摘要”显式控制 Responses `reasoning.summary=auto`，只在提供方和模型支持时开启，默认关闭。
未开启时不发送摘要参数；开启后提供方拒绝请求会正常失败，不进行隐式重试或自动回退。界面展示实际收到的摘要增量，不把最终 raw reasoning 累计文本伪装成流。

`reasoningSummary` 与地址、名称、凭据一起形成不可变个人配置版本，参与操作幂等指纹；会话下一次请求按实际选定版本绑定。
`agent_model_configuration_versions.reasoning_summary` 已纳入当前 V1（原 V49 切片）。
推理摘要只由个人配置控制，不再读取部署环境参数。

保存配置的 HTTP 请求显式传入 `reasoningSummary` 布尔值；初始开关关闭表示传 false。严格 JSON 不为缺失的原始布尔值补值，OpenAPI 将其列为必填，保持运行时与公开契约一致。

单次请求的总期限取个人设置与任务剩余时间的较小值。首个模型响应事件可等待到该总期限，框架的“开始调用”事件不提前启动 90 秒空闲倒计时；内容开始后才按至多 90 秒检查事件空闲。持续输出也不能延长总期限。

## 模型目录与会话选择

`GET/POST /api/v1/agent/model-profiles`读取或创建本人配置，`PUT /api/v1/agent/model-profiles/{profileId}`更新，`PUT /api/v1/agent/model-profiles/default`独立切换默认，`POST /api/v1/agent/model-profiles/{profileId}/archive`归档。写请求携带operationId和相关revision；同操作异输入冲突，精确重放原回执。配置和Key只在保存时验证格式，不自动探测连接或视觉能力。`supportsVision`由用户声明，未声明为未知；包含图片（包括工具结果中嵌套的图片或数据块）的请求在未知/不支持时派发前暂停。

创建会话可传`initialModelSelection`，与会话创建原子提交；`GET/PUT /api/v1/agent/conversations/{conversation}/model`读取或按`baseSelectionRevision`切换选择。提交任务可带`expectedSelectionRevision`，会话锁内过期则拒绝；省略时使用会话当前选择。`TaskView.inFlightModelRequest`仅在实际请求未结束时提供requestId、选择revision与安全模型身份，不代表调用成功；结束、错误或取消时按requestId清除。目录与选择接口以锁后设备会话复验和owner隔离执行，不返回Key或密文。

跨不兼容模型来源时，服务端剥离无法证明属于目标来源的加密推理及previous response ID，同时保留工具调用、结果和图片。同源已知私有状态保留；来源账本只存不可逆内容指纹与模型版本，不保存原始推理或Key。无法确认来源的旧私有状态保守视为未知。
