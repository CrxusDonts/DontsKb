# 统一 Agent 端到端验收

执行范围：[09-05](../redesign/tasks/09-05-e2e.md)，基于 `d1b0c30` 的 `agent-unified` 工作树。
本次只修改验收脚本与文档，没有修改生产代码。

## 场景与断言

合成模型从请求中的 `prepare_document_create` 工具识别统一入口，根据当前目标执行对应脚本。
新增场景先通过真实知识库 API 创建一篇来源文档，随后模型依次调用 `search_knowledge`、
`prepare_document_create`，收到确认后的正式回执才返回收尾文本。

- 确认前：提案为 `document_create/pending`，任务无最终回答；搜索不到目标标题，文档列表仅有来源文档。
- 确认后：知识库恰好多出一篇目标文档，回执指向该文档；标题、两个原生段落、段内换行和 `**纯文本**` 均与输入一致。
- SSE：读取至任务状态 `completed` 的 `result`，流式回答与快照回答相同。
  确认提案本身也产生 `result`，不能把第一条同名事件当作任务完成。
- Chat 实际收到 2 条 `thinking_delta`，思考未进入回答、回答增量或 `partialText`。
  Responses 本次没有可见思考事件，条件断言未据此声称其思考输出已验收。
- 新场景模型请求为 3 次；工具预算计数为 3，包含 ASK 确认恢复阶段再次预留的预算。

原有 HTTP 场景此前还提交已取消的 `auto/research/edit/collect/action` 类型，并断言分类事件和旧类型自检。
本次同步改为统一 `agent` 受理，检查旧类型返回 400、无分类事件且统一任务不触发旧自检；
保留检索分页、大材料存储、审批冲突/拒绝/幂等、多文章续跑、收集授权、记忆、MCP、取消、引导与重启恢复的有效断言。
历史类型的模型脚本和 Java 测试保留。

## 实际执行

仓库根目录、Java 25，使用仓库 Maven Wrapper。

| 命令 | 结果 |
| --- | --- |
| `./mvnw -pl agent -am test` | 414 项，0 失败/错误/跳过 |
| `./mvnw -pl backend-app -am test` | 558 项，0 失败/错误/跳过 |
| `./mvnw -Pagent-integration verify`（由脚本执行） | 构建成功；4 个真实持久层验收类共 37 项通过 |
| `python3 -m unittest discover -s scripts/tests` | 33 项通过 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --skip-jdbc --skip-browser` | Chat 全部 HTTP/SSE 场景通过，23 项检查 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --skip-jdbc --skip-browser --api-style responses` | Responses 全部 HTTP/SSE 场景通过，23 项检查 |
| `python3 scripts/check_docs.py`、`git diff --check` | 通过 |

完整 HTTP 证据分别位于本次工作树忽略目录：

- `.local/agent-tests/1d9e565dc1f1/report.json`：Chat，23 项。
- `.local/agent-tests/ba1c59b6ccce/report.json`：Responses，23 项。
- `.local/agent-tests/b5830bdcc71b/jdbc-acceptance.log`：真实 PG/Redis/S3 适配验收通过；该次 HTTP 在调试 SSE 结束条件时失败，修正后按上面两条命令复跑通过。

最后增加文档列表精确数量断言，并用 `--scenario agent --skip-jdbc --skip-browser` 独立复跑两种协议；
两次独立复跑均通过：Chat 证据为 `.local/agent-tests/578580d90b4f/agent-report.json`，
Responses 证据为 `.local/agent-tests/d4690a5fb578/agent-report.json`（额外传入 `--api-style responses`）。

## 隔离与边界

每次运行使用随机端口和本次独占的 PostgreSQL、Redis、S3 容器以及真实 JAR；只清理自身进程、容器与临时凭据。
未连接真实模型、未使用真实模型密钥、未操作本机 8080，未运行客户端浏览器或真机验收。
MCP 为本地合成协议服务。本次没有合并、推送或部署。
