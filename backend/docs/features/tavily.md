# Tavily 联网工具

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明 Java Agent 接入 Tavily Search、Extract、Crawl 与异步 Research 的工具边界、出站代理与恢复机制。总体运行协议见 [Agent 运行边界](../agent-runtime.md)，测试矩阵见 [测试说明](../testing.md)。

Java Agent 直接对接 Tavily 官方 HTTP API，以受控应用函数工具形式提供搜索、网页提取、站内抓取与异步研究能力，不依赖 MCP，也不启用模型供应商内置的托管 `web_search`。工具返回仅作为外部参考材料入库，不改变业务权限，也不能直接触发知识库写入。

## 配置

- 在「设置 / 连接与授权 / Tavily」保存 API Key 并启用；凭据按账号隔离，使用部署主密钥 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY` 加密持久化，密码框不回显。版本绑定、停用与恢复规则见 [工具服务设置](tool-service-settings.md)。
- Key 仅在请求内存短暂持有，不写入浏览器持久存储、URL、Git 或日志；常规部署与启动脚本不从 `agent-model.env` 自动注入业务 Key，实测需显式传入 `TEST_TAVILY_API_KEY`。
- 账号未配置或已停用 Tavily 时，不向模型暴露这五个工具。服务端生产调用固定访问 `https://api.tavily.com`，模型无法指定目标端点、API Key、代理地址或自定义请求头。

## 工具子集

| 工具 | 输入与硬边界 | 结果 |
| --- | --- | --- |
| `tavily_search` | `query` 最多 400 码点；`maxResults` 范围 `1..5`（默认 5）；可选 `timeRange`（`day`/`week`/`month`/`year`）；固定 `basic`/`general`，关闭 `auto_parameters` 与自动答案 | 摘要、来源 URL 与限制说明 |
| `tavily_extract` | `urls` 为 `1..3` 个公开 HTTP(S) URL（单个 ≤ 2048 字符）；不接受 `query`；固定 `basic`/`markdown`，超时 20 秒 | 提取正文、来源与部分失败标记 |
| `tavily_crawl` | 目标 `url`；可选 `instructions`（最多 500 码点）；`limit` 范围 `1..5`（默认 3）；固定深度 1、分支 5、不跨域、`basic`，超时 45 秒 | 站内抓取页面列表 |
| `tavily_research` | `input` 最多 3000 码点；固定 `mini`/`short`/非流式；每个任务目标修订最多提交 1 笔研究 | 本地 `researchId` 与状态（非最终报告） |
| `tavily_research_result` | 原工具返回的本地 `researchId` | 按绑定的远端供应商 ID 查询，完成后保存报告 |

该子集刻意限制参数空间，不开放 Map、Research 文件上传、自定义研究模型或后台自动轮询。输入 URL 拒绝本机或私网字面量、内部主机名、`userinfo` 及常见凭据查询参数；业务服务仅连接 Tavily 端点，不直接从服务器访问用户给出的任意网页。

官方接口参考：[Search](https://docs.tavily.com/documentation/api-reference/endpoint/search)、[Extract](https://docs.tavily.com/documentation/api-reference/endpoint/extract)、[Crawl](https://docs.tavily.com/documentation/api-reference/endpoint/crawl)、[创建 Research](https://docs.tavily.com/documentation/api-reference/endpoint/research)、[查询 Research](https://docs.tavily.com/documentation/api-reference/endpoint/research-get)。

## 授权、网络与出站代理

- 调用沿用 `TaskExecutionMiddleware` 的工具 ACL 与预算预留，实际派发前再次核验可信会话与租约，返回后再校验一次，失租结果不写入当前任务证据。
- `TavilyClient` 使用 JDK 虚拟线程执行外部请求，并通过信号量限制最多 4 个并发请求，不建立无界等待队列。单次请求绝对期限 60 秒（连接超时 15 秒），响应体流式限额 512 KiB。
- 底层 `HttpClient` 固定关闭系统/JVM 隐式代理（`Proxy.NO_PROXY`）、Cookie、重定向与应用级自动重试。
- 当目标为生产 HTTPS 端点 `https://api.tavily.com` 且账号已启用 `outbound_proxy` 时，`TavilyClient` 通过 `OutboundProxyResolver` 解析出站代理配置，先对非回环代理地址执行公网 DNS 校验（`OutboundTargetPolicy.resolveEndpointAddresses`），再将请求目标改写至代理的 `/proxy?url=...` 端点，并在请求头中附带独立代理鉴权头 `X-Proxy-Authorization`（与上游 Tavily 的 `Authorization: Bearer <apiKey>` 隔离）。
- 本地预算控制调用次数、并发、时长与响应字节，不等同于 Tavily 账单额度；供应商返回的 `credits` 随材料元数据记录。已提交至远端的 Research 不会因本地停止而撤销，取消仅中止当前本地 HTTP 等待。

## 幂等、隔离与恢复

- [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 包含 `agent_tavily_research` 表，记录本地 ID、owner/task/goalRevision、输入指纹、凭据版本、状态及确认后的远端 `request_id`。唯一键 `(task_id, goal_revision)` 阻止同目标修订并发双提交，owner 与 task 具备组合外键；原始密钥与研究输入不写入该表。
- 发起研究前先在事务内提交 `PREPARED` 意图，再在事务外执行 HTTP 调用。派发前拒绝或供应商 4xx 记为 `FAILED`；派发后失联或响应无效记为 `UNKNOWN`，不自动重发；崩溃遗留的 `PREPARED` 也不视为未提交。收到有效远端 ID 后立即持久绑定，即使随后取消或失租也保留记录；更新报告使用 CAS 防止迟到写覆盖已完成结果。
- 查询接口只接受当前本人任务与目标修订下的本地 `researchId`，并核对凭据版本，不能凭任意远端 ID 跨任务读取。恢复任务时优先查询既有作业而非新建；状态为 `UNKNOWN` 且无远端 ID 时不伪造核实成功，需人工核对后调整目标或重开任务。
- 研究尚在进行中、失败或处于未知状态时，即使模型输出文本也不将任务标为 `completed`，产品会呈现对应阻塞原因；进行中的研究可稍后通过恢复任务拉取结果。

## 材料存储与容量边界

- 结果复用 `KnowledgeMaterials.external` 与任务材料存储，具备材料 ID、摘要与字节预算。模型通过 `dontskb-material` 引用，客户端沿来源卡与材料查看器展示。
- `tavily_search` 保留最多 3000 UTF-8 字节摘要与最多 5 个来源；`tavily_research` 报告保留最多 16000 字节与最多 10 个来源，节选与部分失败显式写入 `limitations`。
- `tavily_extract` 与 `tavily_crawl` 清理控制字符后保留供应商返回的完整 `raw_content`，不做 3000 字节裁短；单份提取/抓取材料上限为 1 MiB（其他知识与连接材料仍为 64 KiB），单任务材料总量上限仍为 20 份 / 1 MiB。`agent_task_materials` 针对 `tavily:extract:%` 与 `tavily:crawl:%` 的 1 MiB 容量约束已随 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 落地，公开契约中 `AgentMaterial.byteSize` 上限保持一致。
- 超过 16 KiB 的材料转存私有 S3，并校验 SHA-256 与 owner 归属。响应超过 512 KiB 或触达材料预算时明确失败，不静默截断。本地保留完整 `raw_content` 仅表示不做二次截断，不保证供应商能抓取所有动态或登录受限页面。

## 验证

```sh
# 无密钥的确定性权限、状态、框架与回环 HTTP 故障测试
./mvnw -q -pl agent -am -Dspotless.check.skip=true \
  -Dtest='Tavily*Test,UnifiedHarnessTest' -Dsurefire.failIfNoSpecifiedTests=false test

# 自动拉起本轮专用 PostgreSQL 与隔离测试（不触碰日常库）
python3 backend/scripts/test_tavily.py

# 显式启用真实 Tavily 接口验收（不启用真实模型）
python3 backend/scripts/test_tavily.py --live --agent-env /absolute/private/agent-model.env
```

`TavilyLiveTest` 默认跳过，真实外部接口验收须显式启用，不把离线回归结果冒充供应商实测。
