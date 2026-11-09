# 05-07 后端支持 Responses 接口（DontsKb-server）

**工作树**：`/Users/donts/Desktop/DontsKb-server-agent-auto`，分支 `redesign-agent-auto`（后端仓库），接在 05-01 的提交 `5450cf7` 之后。

严格遵守该仓库的 `AGENTS.md`、`docs/dependencies.md`、`docs/coding-conventions.md` 和 `docs/testing.md`。只提交到该分支，不合并 main，不推送，不重启 8080。前端仓库只读。

## 背景

- 用户用 OpenRouter 作为模型服务。它同时提供 `POST /api/v1/chat/completions` 和 `POST /api/v1/responses`。
- OpenRouter 的 Responses 接口是**无状态**的：每次请求都要带上完整上下文，不能依赖 `previous_response_id`，也不能依赖服务端存储。
- 现在后端在 `AgentScopeEngine` 和 `TaskKindResolver` 中用 `io.agentscope.extensions.model.openai.OpenAIChatModel`，走的是 Chat Completions。
- AgentScope 2.0.4 提供官方扩展 `io.agentscope:agentscope-extensions-model-openai-official`，其中的 `OpenAIResponsesChatModel` 只支持 Responses 接口，基于 OpenAI 官方 Java SDK。

## 要做的事

1. **新增配置 `BACKEND_AGENT_API_STYLE`**
   - 取值 `chat` 或 `responses`，默认 `chat`，其他值启动失败并给出明确错误。
   - 绑定在 `AgentModelProperties`。`GET /api/v1/agent/models` 的非秘密绑定信息里增加 `apiStyle`，同步更新 OpenAPI 与契约测试。
2. **引入依赖**
   - 按 `docs/dependencies.md` 核实 `agentscope-extensions-model-openai-official` 2.0.4 的实际版本、它传递引入的 OpenAI Java SDK 版本与许可证。
   - 读 Javadoc 或源码，确认以下几点：
     - 自定义 base URL 的方法名；
     - 是否禁用 SDK 重试（文档说 `maxRetries=0`）；
     - 超时怎么设置；
     - HTTP 客户端是否跟随重定向；
     - 日志是否可能输出请求头或请求体。
   - 把版本登记到 `dependencyManagement`，并在依赖文档中记录选型理由；如果仓库惯例要求，补一份 ADR。
3. **按配置构建模型**
   - 抽出一个模型工厂，`AgentScopeEngine` 与 `TaskKindResolver` 都从这里拿模型，不再各自构建。
   - `chat` 时行为与现在完全一致。
   - `responses` 时使用 `OpenAIResponsesChatModel`：
     - 开启流式输出。
     - 显式设置 `store=false`，不传 `previous_response_id`，每次请求都带完整上下文（与现有 Chat 路径的上下文构建相同）。
     - 超时与 Chat 路径一致：单次模型调用 90 秒，`maxTokens` 8192。
4. **安全约束（两种接口都必须满足，都要有测试）**
   - 关闭重定向。
   - 授权头不转发到其他源。
   - 默认只允许 HTTPS。字面量回环 HTTP 只在 `BACKEND_AGENT_ALLOW_LOOPBACK_HTTP=true` 时允许。
   - 地址中禁止 userinfo、query 和 fragment。
   - 密钥不进日志、不进数据库、不通过 API 返回。
   - 官方 SDK 默认的行为如果和这些约束冲突，就通过配置或自定义 HTTP 客户端修正；修正不了的话，停止并在回复中说明，不要放宽约束。
5. **工具调用与结构化输出**
   - Responses 路径下以下能力必须工作，并且产生的事件与 Chat 路径一致：
     - 各类型的工具调用：知识读取、写入提案（ASK）、MCP。
     - `choose_task_kind` 的结构化返回。
     - 完成审查。
     - 预算计数：每次 Responses 请求计 1 次模型请求，每个工具调用计 1 次。
   - 不启用任何服务端托管工具，包括 `web_search`、`code_interpreter`、`image_generation`、`tool_search`。
6. **测试**
   - 单测：
     - 模型工厂两种取值，以及非法取值；
     - 安全约束（重定向、跨源授权头、HTTP 地址）；
     - 用匿名或本地 `HttpServer` 模拟 Responses 的流式事件，覆盖文本、工具调用、结构化输出、错误与超时。
   - `scripts/test_agent.py`：
     - 合成模型服务增加 `POST /responses` 的流式实现，选择脚本的逻辑与现有 `/chat/completions` 相同；
     - 新增参数 `--api-style chat|responses`，默认 `chat`；
     - 两种取值都能完整通过。
   - 命令（全部通过）：
     ```bash
     ./mvnw -pl agent -am test
     ./mvnw -Pintegration verify
     ./mvnw -Pagent-integration verify
     python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb-redesign
     python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb-redesign --api-style responses
     ```
   - 前端仓库正在由另一条任务线修改，浏览器阶段如果因前端临时状态失败，加 `--skip-browser` 重跑后端阶段，并在回复中说明。
7. **文档**
   - 更新 `docs/agent-runtime.md` 的配置表（新增 `BACKEND_AGENT_API_STYLE`），并说明两种接口的差异：Responses 无状态、`store=false`、不启用托管工具。
   - 给出 OpenRouter 的配置示例，只写变量名和 `https://openrouter.ai/api/v1` 这类公开地址，不写任何密钥。
8. 构建 `backend-app/target/donts-backend.jar`。

## 交付

中文 Conventional Commits，提交到 `redesign-agent-auto`。回复中列出：

- 依赖坐标与版本；
- 安全约束逐条如何满足；
- 每条验证命令的实际结果。
