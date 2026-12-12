# Tavily 联网工具

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明 Java Agent 接入 Tavily Search 与 Extract（精简为 `web_search` 与 `web_fetch`）的工具边界、出站代理与材料冻结机制。总体运行协议见 [Agent 运行边界](../agent-runtime.md)，测试矩阵见 [测试说明](../testing.md)。

Java Agent 直接对接 Tavily 官方 HTTP API，以受控应用函数工具形式提供搜索与网页提取能力，不依赖 MCP，也不启用模型供应商内置的托管 `web_search`。工具返回仅作为带 `sourceUrl` 的外部参考材料入库，不改变业务权限，也不能直接触发知识库写入。

## 配置

- 在「设置 / 连接与授权 / Tavily」保存 API Key 并启用；凭据按账号隔离，使用部署主密钥 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY` 加密持久化，密码框不回显。版本绑定、停用与恢复规则见 [工具服务设置](tool-service-settings.md)。
- Key 仅在请求内存短暂持有，不写入浏览器持久存储、URL、Git 或日志；常规部署与启动脚本不从 `agent-model.env` 自动注入业务 Key，实测需显式传入 `TEST_TAVILY_API_KEY`。
- 账号未配置或已停用 Tavily 时，不向模型暴露这两个工具。服务端生产调用固定访问 `https://api.tavily.com`，模型无法指定目标端点、API Key、代理地址或自定义请求头。

## 工具子集

| 工具 | 输入与硬边界 | 结果 |
| --- | --- | --- |
| `web_search` | `query` 最多 400 码点；`maxResults` 范围 `1..5`（默认 5）；可选 `timeRange`（`day`/`week`/`month`/`year`）；固定 `basic`/`general`，关闭 `auto_parameters` 与自动答案 | 摘要、来源 `sourceUrl`、冻结 `materialId` 与限制说明 |
| `web_fetch` | `urls` 为 `1..3` 个公开 HTTP(S) URL（单个 ≤ 2048 字符）；不接受 `query`；固定 `basic`/`markdown`，超时 20 秒 | 至多 32 KiB 的 UTF-8 正文片段、主 `sourceUrl`、冻结 `materialId` 与部分失败标记 |

Harness v3 已下线旧的 `tavily_crawl`、`tavily_research` 与 `tavily_research_result` 及对应的 `agent_tavily_research` 持久化表，刻意收敛参数空间；不开放 Map、站点整站爬取或异步 Research 轮询。输入 URL 拒绝本机或私网字面量、内部主机名、`userinfo` 及常见凭据查询参数；业务服务仅连接 Tavily 端点，不直接从服务器访问用户给出的任意网页。

官方接口参考：[Search](https://docs.tavily.com/documentation/api-reference/endpoint/search)、[Extract](https://docs.tavily.com/documentation/api-reference/endpoint/extract)。

## 授权、网络与出站代理

- 调用沿用 `TaskExecutionMiddleware` 的工具 ACL 与预算预留，实际派发前再次核验可信会话与租约，返回后再校验一次，失租结果不写入当前任务证据。
- `TavilyClient` 使用 JDK 虚拟线程执行外部请求，并通过信号量限制最多 4 个并发请求，不建立无界等待队列。单次请求绝对期限 60 秒（连接超时 15 秒），响应体流式限额 512 KiB。
- 底层 `HttpClient` 固定关闭系统/JVM 隐式代理（`Proxy.NO_PROXY`）、Cookie、重定向与应用级自动重试。
- 当目标为生产 HTTPS 端点 `https://api.tavily.com` 且账号已启用 `outbound_proxy` 时，`TavilyClient` 通过 `OutboundProxyResolver` 解析出站代理配置，先对非回环代理地址执行公网 DNS 校验（`OutboundTargetPolicy.resolveEndpointAddresses`），再将请求目标改写至代理的 `/proxy?url=...` 端点，并在请求头中附带独立代理鉴权头 `X-Proxy-Authorization`（与上游 Tavily 的 `Authorization: Bearer <apiKey>` 隔离）。
- 本地预算控制调用次数、并发、时长与响应字节，不等同于 Tavily 账单额度；供应商返回的 `credits` 随材料元数据记录。任务取消通过租约与中断信号立即中止当前本地 HTTP 等待。

## 材料存储与容量边界

- 结果复用 `KnowledgeMaterials.external` 与任务材料存储，具备材料 ID、摘要、主 `sourceUrl`（同步透传至 `AgentMaterial.sourceUrl` 与 `AgentWorkRefSummary.sourceUrl`）与字节预算。模型通过 `dontskb-material` 引用，客户端沿来源卡与材料查看器展示。
- `web_search` 保留最多 3000 UTF-8 字节摘要与最多 5 个来源。`web_fetch` 清理控制字符、冻结材料，再用 `BoundedToolOutput` 返回至多 32 KiB 的 UTF-8 正文。超长时将返回的 `handle` 和 `nextOffset` 作为 `read_ref` 的 `handle` 与 `offset` 续读。
- 单份提取材料（`tavily:extract:%`）上限为 1 MiB（其他知识与连接材料仍为 64 KiB），单任务材料总量上限仍为 20 份 / 1 MiB；该容量约束固化在 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 中，公开契约 `AgentMaterial.byteSize` 上限保持一致。
- 超过 16 KiB 的材料转存私有 S3，并校验 SHA-256 与 owner 归属。响应超过 512 KiB 或触达材料预算时明确失败，不静默截断。固定收集工作流仍复用 `TavilyTools.captureExtract(...)` 按稳定来源身份缓存单个公开 URL。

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
