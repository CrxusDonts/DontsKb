# Agent 整体对话交互（2026-11-14）

## 本轮结果

用户要求对照 Codex 的整条 Agent 对话体验，不只修工具名。保持当前工作区 tokens、字体、导航和统一组件，不增加独立视觉系统。

- 执行中：模型每轮说明与工具步骤按时间交错。真实输入、返回、诊断和耗时按需展开，失败尝试与后续调用独立保存；执行项 ID/revision 防止重放覆盖新状态。
- 正文：Java 的 `currentText` 只投影当前模型响应；早前说明保存在时间线，不再堆进当前回复。最终回答沿原任务完成检查。
- 完成：过程收起，正文与已有文章/作品/审批结果成为主要内容。
- 中断：显式停止以中性状态呈现；预算提示移除“服务端未提供具体耗尽项”等实现解释，继续任务仍保留新预算告知。
- 阅读：展开步骤暂停跟随滚动。浏览器红测曾得到 scrollTop=235，修复后保持0，读取详情不再被拖到末尾。
- 继续输入：保留现有同一 composer 的排队、显式引导、唯一停止入口。审批仍在原提案处处理，不把正式写入搬进执行日志。

工具失败的稳定错误码放入可展开的技术详情，普通界面直接显示“需修正”等状态和实际诊断。输入/输出作为文本展示，不运行 HTML，不提供绕开 Agent 循环的单工具重放按钮。

## 模块与公开契约

Java 新增 `application/execution/dto`、`infrastructure/engine/trace`、执行项持久化行投影及只读 Controller；TaskExecutionMiddleware 通过已核对的 AgentScope 2.0.4 onReasoning/onActing 正式 API 捕获执行，框架原始输入与返回不被修改。MybatisTaskStore 在现有会话锁与 lease fencing 下共同提交记录和摘要事件。V50 `agent_execution_timeline` 创建独立执行项表、owner/task 索引及当前响应起始位置。

新增 HTTP：

```text
GET /api/v1/agent/tasks/{id}/execution-items?cursor=<itemId>
GET /api/v1/agent/tasks/{id}/execution-items/{itemId}
```

列表每页最多20条安全摘要，详情才读取正文；游标只在相同 owner/task 下有效。SSE 继续使用既有 activity 事件并增加 executionItem，不在 URL 中传凭据。当前模型响应增加可缺省 currentText 字段。正式 OpenAPI 已生成镜像和 TypeScript 类型，没有手改生成文件；CLI 不消费新增只读详情，不改变原 CLI 内容操作 schema。

客户端主要修改 TaskProgress、ExecutionItemView、TaskMessage、TaskRow、AgentConversation、TaskBanner、task-stream 和统一 API 客户端。生产 backendCapabilities.agent/legacyAgentEnabled 仍为 false。

## 红 → 绿与实际命令

本轮日志目录：`.local/agent-tool-inspection/`。

| 回归点 | 红证据 | 绿证据 |
| --- | --- | --- |
| 真实框架调用没有输入与返回 | server-red.log：记录数为0而不是2 | server-green.log |
| 模型各轮说明没有独立记录 | message-red.log：说明项为0 | server-green.log |
| 非JSON诊断中的 Key 泄露 | redaction-red.log | server-green.log |
| 说明/工具未穿插、当前正文混入旧说明 | ui-red.log | ui-final.log |
| 状态提示含实现术语、显式停止仍称受阻 | banner-red.log | ui-final.log |
| 相同时间戳下新到旧分页倒序显示 | order-red.log | ui-final.log |
| 展开工具后被跟随滚动拖到底部 | scroll-red.log：235≠0 | scroll-green.log |

```sh
# 服务端，DontsKb-server 根目录
./mvnw -q -Dspotless.check.skip=true test
./mvnw -q -pl agent,backend-app -am -DskipTests -Dspotless.check.skip=true package
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario rich-content --skip-format-check
python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario rich-content --skip-jdbc
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py

# 客户端，DontsKb 根目录
corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml
corepack pnpm --filter @dontskb/web test
corepack pnpm --filter @dontskb/web build
corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/redesign/agent.spec.ts
corepack pnpm check:docs
git diff --check
```

服务端快速测试通过。隔离目录 `DontsKb-server/.local/agent-tests/19a1b6dc10f0/` 的 jdbc-acceptance 为 BUILD SUCCESS，其中 AgentPersistenceAcceptanceIT 23项通过，包含新增分页/归属/幂等事件/失租/当前正文投影测试；Agent JDBC 四类验收合计38项无失败。Agent 单测342项中8项由原测试条件跳过，未将它们算作真实验证。第一次完整入口因未触碰文件的 Spotless 违规停止，未格式化它们；新显式 skip-format-check 只跳过 Spotless，不跳过业务或数据库测试。该轮随后因验收脚本只匹配“data: ”而非 Spring 的“data:”超时，已修正脚本读取方式。后续 fd032331e71f 用同一已验证 JAR 完整通过真实 PG/Redis/S3/Java/认证 SSE/文章审批回执及浏览器；详情重复读取、跨账号404和无认证401均有实际断言。

脚本 unittest 49项通过，服务端文档163文件0断链。本次触碰 Java 文件单独运行 Spotless apply；保留其余工作树格式差异。编译途中发现既有未提交 SandboxAdmissions 私有 helper 仍接收 String，而当前复用契约已是 CodeArtifactRef；仅对齐该参数类型，不改准入判定与读取语义。

客户端最终结果与证据见本节末的收尾记录。先前一次全量运行在红测新增与源码更新之间发现旧 Banner 两项预期失败，之后按新行为重跑，不将该次报告为全绿。构建保留原有超过500kB chunk警告；JSDOM保留 navigation 未实现提示。

## 证据与边界

整页 Playwright fixture 覆盖来源、跟随滚动、排队/引导/停止、审批、草稿、流式续传、思考与时间线；fixture 不替代真实 Java 或真实模型。`agent-timeline-running.png` 为合成状态的整体交互示例，`agent-timeline-mobile.png` 为375px窄屏示例。fd032331e71f 的 rich-browser 另验证真实 Java 文章审批及回执、桌面/窄屏与浅深色。

- 未读取 Agent-env、未发起真实模型、真实外部 MCP 或 E2B 验收；模型与远端材料仍按验收入口明确合成。
- 未验证物理中文输入法、真机软键盘、原生壳或屏幕阅读器。
- 旧 activity 没有保存的输入/输出不补造；部分非文本返回显示非文本标记，已有作品仍在原作品入口查看。输入4096/工具输出16384 UTF-16单元限额和截断标记均属于真实边界，不声称保存无限完整输出。
- 审批等待及批准后的外部执行继续使用原提案、状态与正式回执；本轮时间线覆盖框架实际 onActing 调用，不把审批请求伪造为已派发工具。
- 未重启日常 Java 服务、未部署、未提交。当前日常服务若仍运行旧 JAR，不具备新详情接口；真实新协议在隔离验收服务中验证。
- Codex 原生窗口受工具限制无法读取；参考的是 [OpenAI 官方 App Server](https://learn.chatgpt.com/docs/app-server) 的阶段/消息/工具生命周期和 [官方排队与引导说明](https://learn.chatgpt.com/blog/mastering-codex-remote-for-engineering)，不声称逐像素复刻当前 Codex 客户端。

## 最终收尾结果

- 最终 Web：206个测试文件、1447项测试全部通过（web-final.log）。
- 最终浏览器：15项全部通过（browser-final.log），包括新增展开详情暂停跟随滚动。
- build-final.log：TypeScript与Vite构建通过；依旧有大chunk提示。
- ui-final.log：8文件/74项定向单测通过；随后完整回归包含全部本轮单测。
- 客户端本地文档：287文件0断链；两仓库git diff --check通过。
- Biome对本轮触碰客户端文件检查通过。服务端本轮触碰Java文件的Spotless检查单独通过，未宣称整个脏工作树格式全绿。
- 当前截图另复制至 `.local/agent-tool-inspection/agent-timeline-running.png` 和 `agent-timeline-mobile.png`，避免依赖下一轮test-results目录。它们明确为合成UI场景；实际Java浏览器证据在fd032331e71f。
