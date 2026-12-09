# 个人模型服务设置

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明个人账号模型服务商（Providers）与模型配置（Profiles）的分层管理、凭据加密、版本绑定及会话选择机制。公开接口定义见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml)，工具服务与出站代理见 [工具服务设置](tool-service-settings.md)。

在「设置 / 模型服务」中先创建服务商（名称、协议、基础地址与 API Key），再在其下添加具体模型。一个服务商可挂载多个模型，不同 Responses 端点也可各自独立配置 Key 与相同模型名。每个模型保存标识、显示名、启用状态、图片能力声明（`supportsVision`）、生成限额（`maxOutputTokens`，留空时标记为 `model_default` 并按内嵌模型目录 `context-windows.json` 与模型族动态推断，自动上限 `65,536`、未知模型默认 `16,384`；显式填写时保持 `explicit`）、推理参数及可选上下文窗口（`contextWindowTokens`，留空时优先按内嵌模型目录 `context-windows.json` 与模型族自动推断，未知模型默认 `500,000`，显式填写范围为 `8,192–4,000,000` 且须大于 `maxOutputTokens`）。账号默认模型与会话选择均指向具体模型配置。

| 协议 | 基础地址示例 | 出站方式 |
| --- | --- | --- |
| OpenAI Responses (`responses`) | `https://api.openai.com/v1` | Java 服务端直连 |
| Google Gemini (`gemini`) | `https://generativelanguage.googleapis.com` | 服务端直连，或在该服务商开启账号 `outbound_proxy` 出站代理 |

Gemini 模型标识可填如 `gemini-flash-latest`，由 SDK 自动拼接 API 版本与模型路径。开启代理会将该服务商的模型密钥与请求内容转发至账号配置的出站代理 Worker；代理未启用或不可用时请求失败。Responses 与支持思考的 Gemini 模型均支持配置思考强度与原生推理摘要（`reasoningSummary`，新建 Gemini 思考档案默认开启以流式输出 `thought` 保活）。

## 服务商保存与版本联动

- 服务商接口：`GET/POST /api/v1/agent/model-providers`、`PUT /api/v1/agent/model-providers/{providerId}` 与 `POST /api/v1/agent/model-providers/{providerId}/archive`。归档服务商前须先归档其全部模型；模型通过 `providerId` 关联服务商。两个目录均按账号隔离，响应不返回明文或密文 Key。
- 新建服务商必填 API Key；编辑时留空保留原 Key，更换端点或协议须重新填写 Key。写接口均携带 `operationId` 并校验修订，重复提交同请求重放历史回执。
- 仅修改服务商名称时保留旗下模型版本；当端点、密钥、协议或代理开关变更时，在同一数据库事务内递增旗下所有活跃模型的配置版本。已派发的在途请求保持原版本绑定，新请求前若会话选择过期则要求重新选定。
- Key 仅暂存于前端表单与进行中请求内存，保存成功后立即清空，不写入 URL、`localStorage`/`sessionStorage`、查询缓存或 Agent 正文。保存仅校验格式，不发起外部探测请求。

## 服务端主密钥与加密边界

- 个人模型 Key 使用独立 AES-256-GCM 加密，AAD 绑定 `model` 命名空间、`ownerId` 与不可变配置版本，与工具服务、MCP 主密钥命名空间隔离。
- 部署通过环境变量 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY` 提供 32 字节 Base64 主密钥（不通过网页下发、不存入数据库、缺失时不生成临时密钥）。未配置可用主密钥时拒绝保存服务商。
- 主密钥轮换时通过 `backend.agent.model-settings.master-keys` 保留历史版本并指定当前 `key-version`，确保旧任务仍可解密其绑定的历史配置版本。丢失主密钥无法恢复旧 Key，只能重新录入创建新版本。
- 系统不提供部署级默认模型回退，未设置个人默认模型时明确返回 `null`。所有主密钥版本须与 PostgreSQL 和附件备份分离保管并保持版本对应，恢复空目标后先还原主密钥再迁移启动。

## 协议地址与数据库演进

服务商地址强制 HTTPS；本机回环 HTTP 仅在部署显式开启 `BACKEND_AGENT_ALLOW_LOOPBACK_HTTP=true` 时放行。Responses 协议通过 AgentScope 官方模型适配调用；Gemini 通过官方 Google Gen AI SDK 调用，代理鉴权头仅发送给出站代理 Worker。

全部模型服务商、模型配置版本与会话选择表结构已归并至 2026-12-06 单文件 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)（含 `agent_model_configuration_versions.reasoning_summary` 与 `agent_conversations.{reasoning_effort, initial_reasoning_effort}`）：

- 服务商分层表（已并入 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)）：`agent_model_providers`、`agent_model_provider_versions`、`agent_model_provider_operations`，保留既有模型配置、会话选择与历史可解密版本；单账号最多 50 个活跃模型，归档默认模型须指定替代。
- 旧表清理与选项收敛（已并入 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)）：历史旧表已彻底移除，模型选项中的 `outputCapSource` 统一收口为 `explicit`。

## 原生推理摘要与超时控制

- 「显示推理摘要」（`reasoningSummary`）在 Responses 协议控制 `reasoning.summary=auto`，在支持思考的 Gemini 模型上由 `GeminiVisualFormatter` 注入 `ThinkingConfig.includeThoughts(true)` 实时输出思考流并打破长思考首包静默超时（新建 Gemini 思考模型档案默认开启 `true`，支持手动关闭；Responses 默认关闭）。未开启时不发送该参数；开启后若供应商拒绝请求直接按失败处理，不做隐式回退。界面流式展示真实收到的摘要增量。
- `reasoningSummary` 持久化在不可变模型版本中并参与操作幂等指纹。
- 单次模型请求的总期限取个人模型设置与任务剩余活跃时间的较小值。首个响应事件允许等待至该总期限，框架的「开始调用」事件不提前启动 90 秒空闲倒计时；实际输出开始后再按至多 90 秒检查事件流空闲，持续输出不能突破总期限。

## 模型目录、会话选择与跨源状态隔离

- 模型目录接口：`GET/POST /api/v1/agent/model-profiles`、`PUT /api/v1/agent/model-profiles/{profileId}`、`PUT /api/v1/agent/model-profiles/default` 与 `POST /api/v1/agent/model-profiles/{profileId}/archive`。写接口均校验 `operationId` 与修订，冲突返回 409，同输入精确重放回执。
- `supportsVision` 由用户显式声明（未声明视为未知）；包含图片输入或嵌套图片工具结果的请求在模型未知或不支持视觉时于派发前暂停，不静默降级或切换其他模型。
- 创建会话可传入 `initialModelSelection` 原子绑定初始模型；`GET/PUT /api/v1/agent/conversations/{conversation}/model` 查询或按 `baseSelectionRevision` 切换会话模型。发送消息可携带 `expectedSelectionRevision`，过期则拒绝。`TaskView.inFlightModelRequest` 仅在请求尚未结束时暴露 `requestId`、选择修订与安全模型标识，结束、报错或取消后清除。
- 跨不兼容模型来源切换时，服务端自动剥离无法归属目标来源的加密推理状态与 `previous_response_id`，保留工具调用、工具结果与图片上下文；来源账本只记录不可逆内容指纹与模型版本，不保存原始推理或 Key。

## 验证入口

```sh
python3 backend/scripts/test_rich_content.py --test-class ModelProfilesPersistenceTest
python3 backend/scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario model-settings
```

`--scenario model-settings` 自动拉起隔离 PostgreSQL / Redis / S3 与确定性 Responses 合成服务商，验证配置持久化、Key 轮换、JVM 重启后 HITL 恢复、表单冲突及响应清空。本地开发预览的 `.local/agent-model-secrets/master-v1.key`（`0600`）属于解密本地模型 Key 所需的持久化密钥，不应作为临时测试产物清理；生产主密钥由部署环境独立注入。
