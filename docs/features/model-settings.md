# 个人模型服务设置

统一设置的「模型服务」（`/settings?section=models`）配置当前账号的API基础地址、模型名称、Key及启用状态；Agent的模型名称和未就绪提示也可直接进入。只使用Responses API，不提供Chat Completions选项。生产Agent开关仍关闭，本地预览按既有入口启用。

## 保存与恢复

`GET/PUT /api/v1/agent/model-settings`沿统一opaque Bearer和`ApiResponse`，owner取可信会话；严格JSON拒绝多余身份和协议字段。GET只返回revision/baseUrl/modelName/enabled/hasApiKey/source/credentialStorageReady/apiStyle。Key和密文均不回显、无缓存，页面密码框不会预填。

首次个人保存必须填写自己的Key；后续空框发送null保持个人旧凭据，不读取部署Key。每次保存携带operationId UUID与baseRevision，创建不可变新版本；同操作精确重放原结果，后续保存也不改变原回执，同操作异输入409。多设备修订冲突保留本地表单和Key；用户显式重载成功后才替换，重载失败不采用旧查询缓存。未知网络结果重试沿用原操作，修改输入另起操作且仍受CAS约束。

新任务选择最新个人版本，已经受理、排队与审批暂停的Responses任务继续原版本，进程重启也不换Key。个人模型停用只停止新任务，不回退部署默认；停止在途任务仍使用任务显式停止操作。没有个人设置时才使用部署默认。旧Chat任务只保留审计、按不可用受阻，不暗中改为Responses。

Key仅存在当前表单/进行中请求的内存，成功后清空；不进入URL、localStorage/sessionStorage、查询/变更缓存或Agent正文/状态。保存只验证参数格式，不证明提供方接受Key或模型能力；实际任务错误沿原状态提示。本轮没有新增付费“测试连接”动作。

## 服务端主密钥

个人Key以独立AES-256-GCM主密钥加密，AAD绑定model命名空间、owner和不可变版本；复用既有GCM原语，不复用MCP的部署主密钥。服务端一次配置`BACKEND_AGENT_MODEL_MASTER_KEY`，内容为Base64编码32随机字节；不通过网页提供主密钥，不把它与密文一起保存到PG，不生成临时默认密钥。

主密钥缺失/无效时GET明确`credentialStorageReady=false`，页面禁用保存。轮换主密钥时按`backend.agent.model-settings.master-keys`保留旧版本，并选择`key-version`，旧任务仍需旧主密钥解密。丢失主密钥不能恢复旧Key；重新填写个人Key只能创建新版本。部署默认Key仍可由环境提供，始终不会复制到个人设置中。

备份必须另外安全保管所有主密钥版本，并与PG、附件备份建立版本对应；密钥文件不得进入Git、镜像、普通日志或公开备份。恢复到空目标后先恢复对应主密钥，再迁移/启动；缺密钥不能把旧配置显示为可用。

## 地址与运行边界

地址支持根基础地址或带API前缀的HTTPS，不含末尾`/responses`（尾部斜杠同样拒绝）；回环HTTP仅在部署显式允许时开放。禁止userinfo/query/fragment/控制符。派发前验证字面IP，域名在可取消/有总期限的HTTP调用中解析，所有解析地址须通过服务端网络策略并直接用于连接；拒绝私网/元数据、代理、重定向和隐式重试。模型不能改端点或凭据。

V39只增量新增配置头、版本和操作表，并扩展既有模型凭据引用检查；不改旧基线。保存事务中只有CPU加密和JDBC，无外部网络或长Agent执行。当前是一份生效个人配置，没有多供应商路由、模型自动回退或凭据导出。

## 验证入口

```sh
python3 scripts/test_rich_content.py --test-class ModelSettingsPersistenceTest
python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario model-settings
```

第二项自建本次PG/Redis/S3和Responses合成提供方，真实Java进程、配置持久化/Key轮换、JVM重启后的旧HITL恢复与新任务、浏览器保存/密码清空/冲突/离线重载及浅深窄屏。不得把合成协议验收称为真实模型质量、真机、物理输入法或屏幕阅读器验收。实际结果见[本轮验证报告](../verification/2026-11-13-model-settings.md)。

本工作区的本地预览使用`.local/agent-model-secrets/master-v1.key`作为独立持久主密钥文件（0600），由已有私有预览启动器仅传入Java，原`agent-model.env`不覆盖。该文件是恢复个人Key所需的数据，不是可清理的测试产物；须单独安全备份。生产部署仍由部署安全配置提供主密钥。

## 原生推理摘要

模型设置中的“显示推理摘要”显式控制 Responses `reasoning.summary=auto`，只在提供方和模型支持时开启，默认关闭。
未开启时不发送摘要参数；开启后提供方拒绝请求会正常失败，不进行隐式重试或自动回退。界面展示实际收到的摘要增量，不把最终 raw reasoning 累计文本伪装成流。

`reasoningSummary` 与地址、名称、凭据一起形成不可变个人配置版本，参与操作幂等指纹；新任务用新版本，已受理任务及审批恢复继续使用原版本。
V49 增量迁移增加 `agent_model_configuration_versions.reasoning_summary`，不重写 V39。
部署默认使用 `BACKEND_AGENT_REASONING_SUMMARY=false`，启用状态进入部署模型版本指纹；不需要编辑或暴露 API Key 来切换偏好。

保存配置的 HTTP 请求显式传入 `reasoningSummary` 布尔值；初始开关关闭表示传 false。严格 JSON 不为缺失的原始布尔值补值，OpenAPI 将其列为必填，保持运行时与公开契约一致。
