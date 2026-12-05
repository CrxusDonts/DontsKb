# 个人模型服务设置

在「设置 → 模型服务」先添加服务商，填写名称、协议、基础地址和 API Key，再在它下面添加模型。每个服务商可以有多个模型。两个 Responses 端点可以分别使用自己的 Key，即使它们公开相同的模型名。模型保存自己的标识、显示名、启用状态、图片能力、生成限额与可选上下文窗口（`contextWindowTokens`，留空优先按内嵌模型目录与模型族自动推断，未知模型默认 `500,000`，显式填写须在 `8,192–4,000,000` 且大于 `maxOutputTokens`）。账号默认和会话选择指向具体模型。

| 协议 | 基础地址示例 | 出站方式 |
| --- | --- | --- |
| OpenAI Responses | `https://api.openai.com/v1` | Java 服务端直连 |
| Google Gemini | `https://generativelanguage.googleapis.com` | 直连，或在此服务商开启 Cloudflare 出站代理 |

Gemini 模型标识可填 `gemini-flash-latest`。SDK 会在基础地址后拼接 API 版本和模型路径。开启代理会把该服务商的模型密钥和请求内容发送到账号配置的 Worker；代理未启用或不可用时，请求失败。推理强度和推理摘要目前只在 Responses 模型上配置。

## 保存与恢复

服务商接口为 `GET/POST /api/v1/agent/model-providers`、`PUT /api/v1/agent/model-providers/{providerId}` 和 `POST /api/v1/agent/model-providers/{providerId}/archive`。归档前须先归档其所有模型。模型通过 `providerId` 引用服务商。两个目录均按账号隔离，响应只含非秘密字段。

新建服务商时填写 Key。编辑时可留空沿用当前 Key；更换端点或协议须重新填写。写入携带操作标识并检查修订，重复提交同一请求会重放回执。只修改服务商名称会保留旗下模型版本；端点、密钥、协议或代理选项发生变化时，会在同一事务内更新旗下活动模型的版本。已派发的请求固定使用原绑定；选择过期时需要重新选择模型。

会话可明确选择已确认的个人配置版本；排队、审批恢复和继续执行的下一次尚未派发请求会在短事务内复验会话最新选择并预留额度。在途请求保留原绑定，已执行工具和审批回执不重放。配置不可用或所需图片能力未知时请求暂停，不自动回退其他模型。执行前必须具备当前会话选择与请求绑定。

Key仅存在当前表单/进行中请求的内存，成功后清空；不进入URL、localStorage/sessionStorage、查询/变更缓存或Agent正文/状态。保存只验证参数格式，不证明提供方接受Key或模型能力；实际任务错误沿原状态提示。本轮没有新增付费“测试连接”动作。

## 服务端主密钥

个人Key以独立AES-256-GCM主密钥加密，AAD绑定model命名空间、owner和不可变版本；复用既有GCM原语，不复用MCP的部署主密钥。服务端一次配置`BACKEND_AGENT_CREDENTIAL_MASTER_KEY`，内容为Base64编码32随机字节；不通过网页提供主密钥，不把它与密文一起保存到PG，不生成临时默认密钥。

服务端必须配置可用的主密钥才能保存服务商。轮换主密钥时按`backend.agent.model-settings.master-keys`保留旧版本，并选择`key-version`，旧任务仍需旧主密钥解密。丢失主密钥不能恢复旧Key；重新填写个人Key只能创建新版本。模型没有部署来源，未选个人默认时目录明确返回null；当前 V1 无部署来源与默认值（原 V66 切片）；旧部署来源不作为可派发配置。

备份必须另外安全保管所有主密钥版本，并与PG、附件备份建立版本对应；密钥文件不得进入Git、镜像、普通日志或公开备份。恢复到空目标后先恢复对应主密钥，再迁移/启动；缺密钥不能把旧配置显示为可用。

## 地址与运行边界

服务商地址使用 HTTPS，回环 HTTP 只在部署显式允许时开放。Responses 使用官方 AgentScope 模型；Gemini 使用官方 Gemini 模型与 Google Gen AI SDK，代理凭据仅发送到 Worker，Google 密钥随请求头发送。模型执行器读取已绑定的服务商版本。

[V7 迁移](../../backend-app/src/main/resources/db/migration/V7__agent_model_providers.sql) 为已有模型配置创建独立服务商，保留原模型、选择和可解密的历史版本。同一旧端点可能保存过不同密钥，因此迁移保留独立配置。新建模型绑定现有服务商版本，同一版本的密文共享。每个账号最多可有 50 个活动模型；归档默认模型须选择替代。

## 验证入口

```sh
python3 scripts/test_rich_content.py --test-class ModelProfilesPersistenceTest
python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario model-settings
```

第二项自建本次PG/Redis/S3和Responses合成提供方，真实Java进程、配置持久化/Key轮换、JVM重启后的旧HITL恢复与新任务、浏览器保存/密码清空/冲突/离线重载及浅深窄屏。不得把合成协议验收称为真实模型质量、真机、物理输入法或屏幕阅读器验收。

本工作区的本地预览使用`.local/agent-model-secrets/master-v1.key`作为独立持久主密钥文件（0600），由已有私有预览启动器仅传入Java，原`agent-model.env`不覆盖。该文件是恢复个人Key所需的数据，不是可清理的测试产物；须单独安全备份。生产部署仍由部署安全配置提供主密钥。

## 原生推理摘要

模型设置中的“显示推理摘要”显式控制 Responses `reasoning.summary=auto`，只在提供方和模型支持时开启，默认关闭。
未开启时不发送摘要参数；开启后提供方拒绝请求会正常失败，不进行隐式重试或自动回退。界面展示实际收到的摘要增量，不把最终 raw reasoning 累计文本伪装成流。

`reasoningSummary` 保存在不可变模型版本中，参与操作幂等指纹；会话下一次请求按实际选定版本绑定。
`agent_model_configuration_versions.reasoning_summary` 已纳入当前 V1（原 V49 切片）。
推理摘要只由个人配置控制，不再读取部署环境参数。

模型表单显式提交 `reasoningSummary`。Gemini 使用默认关闭值。

单次请求的总期限取个人设置与任务剩余时间的较小值。首个模型响应事件可等待到该总期限，框架的“开始调用”事件不提前启动 90 秒空闲倒计时；内容开始后才按至多 90 秒检查事件空闲。持续输出也不能延长总期限。

## 模型目录与会话选择

`GET/POST /api/v1/agent/model-profiles`读取或创建本人配置，`PUT /api/v1/agent/model-profiles/{profileId}`更新，`PUT /api/v1/agent/model-profiles/default`独立切换默认，`POST /api/v1/agent/model-profiles/{profileId}/archive`归档。写请求携带operationId和相关revision；同操作异输入冲突，精确重放原回执。配置和Key只在保存时验证格式，不自动探测连接或视觉能力。`supportsVision`由用户声明，未声明为未知；包含图片（包括工具结果中嵌套的图片或数据块）的请求在未知/不支持时派发前暂停。

创建会话可传`initialModelSelection`，与会话创建原子提交；`GET/PUT /api/v1/agent/conversations/{conversation}/model`读取或按`baseSelectionRevision`切换选择。提交任务可带`expectedSelectionRevision`，会话锁内过期则拒绝；省略时使用会话当前选择。`TaskView.inFlightModelRequest`仅在实际请求未结束时提供requestId、选择revision与安全模型身份，不代表调用成功；结束、错误或取消时按requestId清除。目录与选择接口以锁后设备会话复验和owner隔离执行，不返回Key或密文。

跨不兼容模型来源时，服务端剥离无法证明属于目标来源的加密推理及previous response ID，同时保留工具调用、结果和图片。同源已知私有状态保留；来源账本只存不可逆内容指纹与模型版本，不保存原始推理或Key。无法确认来源的旧私有状态保守视为未知。
