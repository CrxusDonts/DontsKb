# Chat 与 Responses 接入验证

[文档导航](../README.md) · [Agent 运行说明](../agent-runtime.md) · [ADR 0014](../decisions/0014-responses-controlled-client.md)

日期：2026-11-09。工作树 `DontsKb-server-agent-auto`，分支 `redesign-agent-auto`，基线 `5450cf7`。

## 实现与维护边界

- `BACKEND_AGENT_API_STYLE` 默认 chat，仅接受 chat / responses；非法值在 Spring 绑定时启动失败。
- 模型目录增加 apiStyle，实际 JSON 与 OpenAPI 同步。缺省 Chat 指纹保持原值，Responses 使用独立指纹。
- 工厂构造两种模型；Engine 继续把同一计量模型传给 TaskKindResolver、harness 和完成审查，不重复构建或计费。
- 官方 Responses 扩展为 `io.agentscope:agentscope-extensions-model-openai-official:2.0.4`，实际传递 SDK 为 `com.openai:openai-java:4.52.0`，许可证均为 Apache-2.0。
- 2.0.4 公开 Builder 无安全客户端注入点。通过固定版本同包薄子类注入官方 SDK 客户端，不使用反射、覆盖上游类或网络代理。
- SDK HTTP 包装复用官方编解码与应用受控 OkHttp；每次订阅独立拥有 Call 集合，包含响应头前、读取流、超时、迟到启动和应用关闭时的实际取消。
- Responses 固定 store=false，无 previous_response_id，无托管工具，完整用户、回答与工具历史逐次发送。
- 工具片段组装一次，并同时保留 input 与原始 JSON，兼容分类器与框架 ToolCallsAccumulator。completed 映射为 stop / tool_calls；incomplete、错误和缺失终止均不交付成功。
- 只保留可重放的加密 reasoning；普通内部摘要不能被该版本 mapper 重放，故不进入消息，也不伪造为用户文本。

固定版本的模型包级构造器与 SDK HTTP 的 Java 可见构造器是维护耦合点。升级或变更类加载方式必须重新核对源码/字节码与真实 JAR 行为。
SDK HTTP 构造器在 Kotlin 源码中为 internal；没有把字节码可见性描述成上游稳定承诺。详见 ADR 0014。

## 安全约束

| 约束 | 实现与证据 |
| --- | --- |
| 关闭重定向 | 两种协议共享 followRedirects=false / followSslRedirects=false 的受控 OkHttp；覆盖 301/302/303/307/308 及同源重定向 |
| 授权头不跨源 | 重定向目标零请求，源站实际收到预期授权头；不启用代理或隐式连接重试 |
| 默认 HTTPS | 工厂先检查绑定；HTTP 仅显式允许字面量 127.0.0.1 / [::1]，拒绝 localhost 和其他 HTTP 地址 |
| 禁止 userinfo/query/fragment | 复用地址校验，两种风格均有测试 |
| 密钥不进日志 | SDK ClientOptions 显式 logLevel=OFF；保留应用 io.agentscope=OFF 策略；Chat HTTP 错误正文在进入框架日志前额外替换 |
| 密钥不进数据库/API | API 字段白名单断言；合成验收扫描 Java 日志以及 task/event/framework state 行，检查固定合成密钥不存在 |
| 有限调用 | SDK maxRetries=0、AgentScope maxAttempts=1，连接 5 秒、单次完整调用 90 秒、默认输出 8192 token；分类请求沿用原有 512 上限 |

## 验证记录

最终要求的验证均已通过。以下为实际命令与最终结果，所有失败重跑另列，不以跳过冒充通过。

已通过：Agent reactor 397 项，含 12 项模型工厂/协议方法；Python 31 项。
Chat 完整脚本通过，专用 JDBC 36 项、脚本报告 24 项检查、浏览器子报告 11 项，浏览器错误列表为空。
Chat 证据位于 `.local/agent-tests/78a240742146/`。
最终产物还以 --skip-jdbc 复测 Chat 通过，脚本报告 23 项检查、浏览器子报告 11 项、0 错误，证据为 `.local/agent-tests/d5feeba9b15d/`。
脚本报告包含 JDBC/浏览器阶段摘要，不能与子报告条数相加当作独立测试总数。
Responses 同样通过专用 JDBC 36 项、脚本报告 24 项检查与浏览器子报告 11 项；错误列表为空，16 张截图，证据位于 `.local/agent-tests/8e85b3e3b5b9/`。

已修复并保留回归的失败：

1. 新合成服务字段曾与 Python HTTP 基类 responses 字典冲突；真实 HTTP Python 测试复现后改名。
2. 单测默认配置断言曾受到脚本环境 BACKEND_AGENT_API_STYLE=responses 影响；隔离系统环境源，显式环境测试通过。
3. 单纯结束订阅未关闭 SDK 同步 socket；服务端断连回归先失败，请求级 Call.cancel 后通过。
4. 普通 reasoning 块导致下一轮在 HTTP 发送前失败；工具结果重放回归先失败，明确重放策略后通过。
5. 仅设置工具 input 会让框架累加器把原始 JSON 变成空对象；框架累加器回归先失败，保留原始 JSON 后通过。

普通集成首轮 80 项通过、1 个初始化错误：独占 Redis 连接收到 HTTP400。第二轮为避免对过时产物验证而主动停止本次 Maven 进程。
最终重跑通过，83 项普通集成测试、0 失败、0 错误、0 跳过；原先导航初始化问题未再复现。

## 最终命令与产物

| 实际命令 | 结果 |
| --- | --- |
| `./mvnw -pl agent -am test` | 397 通过，0 失败/错误/跳过；agent 模块 50 项，其中协议测试 12 项 |
| `./mvnw -Pintegration verify` | 541 快速测试 + 83 普通集成测试通过，0 失败/错误/跳过，11 分 25 秒 |
| `./mvnw -Pagent-integration verify` | 在下列脚本的独占中间件环境执行；541 快速测试 + 36 Agent 集成测试通过，0 失败/错误/跳过 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb-redesign` | 通过；脚本报告 24 项，浏览器子报告 11 项，0 错误 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb-redesign --api-style responses` | 通过；脚本报告 24 项，浏览器子报告 11 项，0 错误 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb-redesign --skip-jdbc` | 对最终构建产物复测 Chat，通过；脚本报告 23 项，浏览器子报告 11 项 |
| `BACKEND_AGENT_API_STYLE=responses OPENAI_LOG=debug ./mvnw -pl agent -am test -Dtest=AgentModelFactoryTest -Dsurefire.failIfNoSpecifiedTests=false` | 12 通过，0 失败/错误/跳过 |
| `python3 -m unittest discover -s scripts/tests` | 31 通过，0 失败 |
| `python3 scripts/check_docs.py` | 99 份 Markdown，0 失效本地链接 |

两种完整脚本均完成浏览器阶段，无需 --skip-browser。报告中的流程摘要与浏览器子报告存在包含关系，不相加冒充独立测试总数。
完整日志保留在 `.local/responses-work/` 与上述专用验收目录；没有真实模型密钥。

可执行产物为 `backend-app/target/donts-backend.jar`，135673552 字节。
已检查内嵌 agent JAR 包含工厂、官方模型桥接、请求级取消客户端、provider 和无状态适配类。

```text
SHA-256: 6a32d242e834fb5f23c5c8362c9022dd2406c3f7c16ef93ca2f25f2bd9646bc6
```

未解决的任务问题：无。真实模型与设备的验收边界仍按下文说明。

## 截图与视觉边界

Chat 证据目录的 screenshots 下有 16 张图，包含桌面/窄屏、浅深色、研究来源、审批未知结果和 MCP 回执。
已查看 desktop-light.png，并将组件视觉稿在本工作树临时目录渲染对照。
颜色、用户气泡、无气泡回答和输入框结构与组件方向一致；文案、模型名和数据为合成验收值。
视觉稿中的任务类型菜单、重新生成和反馈等按 Global Constraints 排除。本任务未修改前端源码，不宣称像素级视觉验收。

## 与计划的适配及附加文件

TaskKindResolver 已由 Engine 接收同一个计量 Model，故没有再次增加工厂依赖，避免重复构建和计费。
为满足安全与真实取消，新增 ControlledResponsesModel、ResponsesProvider、CancellableModelHttpClient、StatelessResponsesModel 及 ADR 0014。
其余必要联动文件为模型属性/视图、POM、应用 YAML、OpenAPI、契约与协议测试、合成脚本及测试、依赖/运行/测试文档和本记录。
未删除既有行为测试，未生成或修改前端 api-client。

前端只读，没有重启 8080、推送或合并。测试资源均由各自脚本/测试创建和清理，没有操作已有数据、卷或容器。
真实 OpenRouter 模型、外部 MCP 与原生设备未验收。
