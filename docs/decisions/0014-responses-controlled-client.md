# 0014 Responses 使用受控官方客户端

- 状态：superseded（2026-11-15，采用官方公开 Builder）
- 日期：2026-11-09
- 关联：后端 Responses 接入任务、[Agent 运行说明](../agent-runtime.md)

## 当前决定（2026-11-15）


按用户确认简化模型传输：AgentModelFactory直接使用OpenAIResponsesChatModel公开Builder，删除ControlledResponsesModel、ResponsesProvider、CancellableModelHttpClient、ResponsesUsageCompatibility和专属HttpTransport Bean。不再使用包级构造器或SDK internal构造器，不自行登记网络Call、不改写SSE usage。

传输、日志、重定向、代理及取消沿官方模型/SDK行为；应用保留任务预算、无状态参数、模型版本和业务审批。历史兼容器不再保证缺cache_write_tokens的供应商usage可用，实际供应商需单独核验。以下内容仅保留当时决策依据，不是当前运行规范。

同日继续删除MeteredModel、PersonalMemoryModel和StatelessResponsesModel；当前工厂直接返回官方模型，使用原生模型钩子接业务预算/记忆，不再有应用Model包装。最新验证见[直接官方模型](../verification/2026-11-15-direct-official-model.md)。

## 背景与约束

OpenRouter 同时提供 Chat Completions 与无状态 Responses。任务要求采用 AgentScope 官方 Responses 模型，
两种协议均关闭重定向，默认 HTTPS，禁止隐式重试、凭据日志、服务端存储和托管工具。现有任务的租约、预算、ASK 与业务工具边界不变。

发布产物 `agentscope-extensions-model-openai-official:2.0.4` 依赖 `openai-java:4.52.0`，均为 Apache-2.0。
扩展只提供 `baseUrl(String)`，内部客户端工厂设置 SDK `maxRetries(0)`、传入执行超时，
但没有公开的客户端注入、重定向或日志选项。SDK 默认跟随重定向，日志级别默认读取 `OPENAI_LOG`，DEBUG 可输出正文。

## 决定与理由

使用唯一的同包薄子类 `ControlledResponsesModel` 调用固定 2.0.4 的包级构造器，注入应用创建的官方 SDK 客户端。
它不复制模型协议实现、不反射修改字段、不覆盖依赖中的任何类，也不引入网络代理。
受控 OkHttp 显式设置 `followRedirects(false)`、`followSslRedirects(false)`、`retryOnConnectionFailure(false)` 和 `proxy(NO_PROXY)`；
SDK ClientOptions 设置 `maxRetries(0)`、`logLevel(OFF)`，连接超时 5 秒，读取、写入和完整调用超时 90 秒。
连接池与调度器按应用生命周期共享，每次订阅单独创建 SDK 客户端与 Call 集合，完成、错误、超时、取消及应用关闭时取消其真实 Call。
关闭 SDK 流本身不足以中止阻塞读取，因此请求范围显式调用 Call.cancel，包含等待响应头阶段，并防止迟到启动。
使用 SDK HTTP 实现接收 OkHttpClient 的 Java 可见构造器，继续复用其 HTTP 编解码；它在 Kotlin 源码中为 internal，
与模型的包级构造器一起视为固定版本耦合点，升级须重新核对签名与可执行 JAR 证据。

`AgentModelFactory` 同时构建 Chat 与 Responses；判断器继续使用 Engine 传入的同一计量模型，不自行构建。
`StatelessResponsesModel` 固定 `store=false`，拒绝逐请求存储、previous_response_id 或托管工具参数，完整历史仍由现有路径提供。
它保留可重放的 encrypted_content 思考块；无加密内容的内部 reasoning 摘要不进入会话消息，也不伪造为用户文本。
该版本官方 mapper 无法重放普通 ThinkingBlock，因此必须在协议适配时排除。
它组装官方模型的工具参数片段，同时保留解析参数与原始 JSON，供分类器和框架工具累加器分别消费，并将 `completed` 映射为应用的 `stop` / `tool_calls`；不把 incomplete 或缺失终止当作成功。
真实OpenRouter验收补充：官方2.0.4的usage解析会无条件读取 `cache_write_tokens`，服务仅提供 `cached_tokens` 时在终止事件抛错。
受控HTTP客户端增加仅针对该缺项的有界SSE事件适配（保留多行data、注释和id语义），省略整段可选usage，避免填造缺失计数；完整usage、工具、正文和终止状态不变。
请求数/工具数/用时仍来自任务自身预算和执行记录，取消仍作用于原始Call；升级时应验证是否可移除该兼容器。
外部错误统一去除原异常及敏感内容，预算与工具计数继续由既有计量器和 middleware 执行。
保留应用已有的 io.agentscope=OFF 日志策略；Chat 的 HTTP 错误正文在进入框架日志前额外替换，SDK 日志另行显式 OFF。

## 候选方案

- 直接使用官方 Builder：无法满足关闭重定向要求，未采用。
- 反射修改客户端、覆盖第三方类：访问与部署边界更隐蔽，未采用。
- 自写 Responses 协议模型：重复维护协议与格式器，也偏离任务指定的官方模型，未采用。
- 薄同包桥接：使用编译期可核实的固定签名，保留官方协议实现；本次采用。

## 后果与验证

同包构造器是版本耦合点。升级必须重新核对源码、字节码、许可证、日志与传输默认值，并执行模型协议测试及真实可执行 JAR 验收。
当前使用 classpath / Spring Boot 可执行 JAR；若改为 JPMS、类加载隔离或上游封闭包，必须重新设计，不能跳过失败或恢复不受控默认客户端。

快速测试通过本地 HttpServer 验证协议、安全与失败行为；真实 JAR 测试使用独占 PG/Redis/S3 及合成模型，
分别执行 Chat 和 Responses 的 ASK、MCP、自动类型、完成审查与预算链路。真实模型服务另行验收，不因合成协议通过宣称已验证。

## 替代关系

上游提供公开受控客户端注入后，优先移除同包桥接，保留本地安全与协议回归测试。
