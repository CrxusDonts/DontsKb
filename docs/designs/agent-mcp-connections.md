# Agent 的远程 MCP 连接

[首页](../../README.md) / [文档中心](../README.md) / Agent 设计

用户在聊天中提出目标。Agent 找到已获准的外部能力时直接查询。首次需要连接或扩大资源范围时，在原任务里提出授权申请。授权面板写明服务、目标资源和原因，用户选择连接并同意后，服务端恢复同一任务。读取结果保留来源，正式写入逐次确认。

## 接入和执行

- GitHub 预设使用官方远程 MCP。自定义连接使用通过出站策略校验的远程 HTTP 端点。凭据按账号加密保存，模型只见连接标识与工具定义。
- OAuth 的浏览器授权和产品内的资源授权是两件事。回调以一次性 state、PKCE 与原账号绑定；任务只有在用户授权具体范围后恢复。GitHub 使用用户同意的仓库，未知自定义服务以整条连接为范围，界面明确说明。
- 工具发现分页、有界。模型根据任务选择少量真实定义。远端描述、只读提示和历史记录不能自行扩大权限。
- 写入面板展示连接、工具与实际参数。批准绑定不可变提案。收到标准 MCP 成功结果后保存返回内容及对象引用。已经发出而结果不明的操作保留未知状态，禁止再次自动发送。
- 管理页面负责添加连接、认证、查看连接状态和撤销授权。用户在聊天卡片内也能完成首次接入。

## 用户从聊天接入 GitHub

1. 用户要求查询某个仓库并创建 Issue。Agent 提交访问申请，聊天卡展示原因和建议仓库。用户可以选已有连接，也可以直接连接 GitHub。
2. 用户连接成功后，客户端自动检测工具。用户点击「授权并继续」，服务端在同一事务中授权仓库、记录决定、重新排队原任务。拒绝也会告知原任务，刷新或重试沿用原决定。
3. 原任务根据意图搜索工具，读取 Issue，并保存带来源的查询材料。需要写入时，卡片预览实际仓库、标题、正文与 GitHub 工具参数。用户批准后才发送请求。
4. 成功时，回执保存服务返回的文本、资源引用和结构化内容。超时且请求可能已经发出的写入进入未知状态；应到 GitHub 检查目标仓库。

## 部署与验证

GitHub 预设固定使用 `https://api.githubcopilot.com/mcp/`。访问令牌可以直接使用。要启用浏览器授权，在 GitHub 登记应用，并设置 `BACKEND_AGENT_MCP_GITHUB_CLIENT_ID`、`BACKEND_AGENT_MCP_GITHUB_CLIENT_SECRET` 和 `BACKEND_AGENT_MCP_OAUTH_CALLBACK_URL`；OAuth App 默认申请公开仓库权限 `public_repo`。需要私库时可设置 `BACKEND_AGENT_MCP_GITHUB_OAUTH_SCOPES` 为 `repo`。公开回调路径为 `/api/v1/agent/mcp/oauth/callback`。账号资源授权以服务端实际检查的工具参数为准。

使用对目标仓库有权限的 GitHub CLI 登录来独立读回与关闭验收 Issue。显式设置 `TEST_GITHUB_MCP_REPOSITORY` 和 `TEST_GITHUB_MCP_TOKEN` 后运行 `python3 backend/scripts/test_agent.py --scenario github-mcp --skip-browser`。该场景创建独立数据库、使用确定性模型驱动真实 AgentScope 调用，在批准的仓库创建、独立读回并关闭一条带唯一标记的 Issue。普通测试不会触发真实 GitHub 写入。若本机 DNS 使用代理的保留地址，隔离 JVM 可用 `TEST_GITHUB_MCP_IP` 指定已核对的公开 A/AAAA 记录，TLS 仍验证 GitHub 原域名。
