# 会话历史与具体事项定位（2026-11-14）

## 交互与契约

会话持续承载交流，不拥有“进行中/已完成”状态。移除四项状态筛选，保留标题搜索、最近活动排序与本地日期分组。普通会话只显示标题；有任务在处理/排队或需要用户决定时，显示可点击提示。单项直接定位，多项通过菜单选择具体事项。

Java 的 `ConversationView` 改为 `attention` 数组，每项明确 kind、taskId、proposalId、title、status；删除三个聚合计数字段，不保留兼容分支。`AgentMapper` 在 owner 隔离的同一查询中投影活跃任务与当前目标修订下未过期的 pending 提案。executing/unknown 不冒充待用户确认。`ConversationRow` 负责内部 JSON 行映射。无需新增或修改迁移。

Web 路由用 c/task/proposal 保存位置，标题导航与“回到最新”清除位置。仅在匹配会话快照加载完成、共享菜单/移动侧栏关闭后聚焦任务或提案内容，绝不触发确认按钮。审批内容加载完成后再滚动；重复点击、刷新与浏览器后退均可重新定位。流式更新不抢焦点，不自动拉至末尾。失效链接给出返回会话的提示，已处理提案仍保留原记录。选中会话使用当前 SSE 快照计算提示；其他会话仍按既有 15 秒刷新。

公开 OpenAPI 在服务端修改，客户端通过 `@dontskb/api-client backend:generate --source .../openapi.yaml` 生成镜像和类型。没有手改生成类型、引入新组件库、调整生产开关或增加授权旁路。

## 红绿证据

- DTO 契约红：`ConversationAttentionContractTest` 证明旧计数字段仍被输出；改为 attention 后绿。
- 真实 PostgreSQL 投影红：`.local/agent-tests/713342ce328a/jdbc-acceptance.log`，22 项中 3 项失败，缺少任务/审批入口；修复后 `118c86b3fd59` 22 项通过。编译/格式失败不计为目标缺陷红证据。
- 前端红：`.local/agent-history-attention-20261114/client-red.log` 与 `location-red.log` 复现状态筛选和不可点击提示；`focus-red.log` 3 项定位失败；`overlay-red.log` 与 `back-red.log` 分别复现遮罩/后退焦点问题。
- 真实浏览器红：`576adac65184/rich-browser.log` 复现重复选择同审批时菜单关闭抢焦点；修正菜单关闭焦点交接及审批异步加载后的定位。

## 本轮实际验证

- `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --scenario history`：最终运行目录 `.local/agent-tests/fd9dcea38d66/`，内置 `./mvnw -Pagent-integration verify` 已 BUILD SUCCESS；普通测试共829项、33项按既有配置跳过、0失败，专用 PostgreSQL 集成37项全通过（含持久化22、受控远程写11、MCP3、S3材料1）。真实 HTTP/Chromium 全流程8项检查通过，同一 JAR SHA-256 为 `715d5e8a3cab3df0c4af2b61a5f75a4495e77d2c92eaf2a6486ea70c41560ea3`。
- `corepack pnpm --filter @dontskb/web test`：203 文件、1430 项通过，`web-test-final.log`。
- `corepack pnpm --filter @dontskb/web check` 与 `build`：通过，`web-check.log` / `web-build-final.log`；构建仍有大 chunk 提示。
- `corepack pnpm --filter @dontskb/api-client test` / `check`：17 项通过，类型检查通过。
- `corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml`：已生成公开镜像与类型。
- `./mvnw -q -pl agent,backend-app -DspotlessFiles='.*(ConversationAttention.*|ConversationView|ConversationRow|AgentMapper|MybatisTaskStore|AgentPersistenceAcceptanceIT)\.java' spotless:apply`：仅指定 Java 文件格式化，之后集成 verify 的全部格式门禁通过。
- `python3 -m unittest discover -s scripts/tests`：49 项通过。服务端 `python3 scripts/check_docs.py` 与客户端 `node scripts/check-docs.mjs` 已检查，后者284份Markdown、0断链；截图复制后再做最终链接与 diff 检查。

## 保留的业务规则

已有拒绝流程会阻塞当前任务并使该任务其余 pending 提案失效，本轮不改变。真实验收先确认一项（提示2→1，生成正式收集回执），再拒绝另一项（1→0，已提交回执保留）。编写验收时最初按“拒绝仅影响一项”假设导致失败，已依据实际契约修正测试顺序，没有修改审批业务规则。

## 验收边界

测试使用本轮专用 PG/Redis/S3、真实 Java HTTP/认证 SSE/原生 HITL/审批回执与 Chromium；模型为显式确定性 Responses 传输，不代表真实模型推理。此次导航改动不依赖真实外部 MCP 或 E2B，因此不将历史外部服务测试当成本轮验收。窄屏浏览器不等于真机、物理中文输入法、原生壳或屏幕阅读器验收。

保留开始时的未提交修改与本地产物，无提交、推送、合并、部署，未重启日常前后端。


## 浏览器证据

无 API 拦截、trace 或 HAR；真实登录、生成两项提案、认证 SSE、确认回执及拒绝均由本轮 Java 服务处理。精确跳转、重复选择、刷新与后退、长内容保持位置、失效链接恢复、桌面/390px窄屏浅深色、composer 保持可用均通过。已人工查看桌面与窄屏截图，产物保留8张。

- [桌面浅色](assets/2026-11-14-agent-history-attention/history-desktop-light.png) · [桌面深色](assets/2026-11-14-agent-history-attention/history-desktop-dark.png)
- [窄屏浅色](assets/2026-11-14-agent-history-attention/history-mobile-light.png) · [窄屏深色](assets/2026-11-14-agent-history-attention/history-mobile-dark.png)
- [长任务定位](assets/2026-11-14-agent-history-attention/history-long-task.png) · [排队任务定位](assets/2026-11-14-agent-history-attention/history-running-task.png)
- [已处理原记录](assets/2026-11-14-agent-history-attention/history-resolved-approval.png) · [缺失审批恢复](assets/2026-11-14-agent-history-attention/history-missing-target.png)

## 评审与取舍

一次独立只读评审未发现 Critical/Important 代码问题；发现的旧专题文档契约描述已原位同步，避免新旧段落矛盾。按用户 AGENTS.md 的“同步受影响文档”要求处理，没有把必需文档同步后置。无未处理评审项。

本轮沿用两个既有 checkout 并保存开始时摘要；未另建丢失前置未提交实现的工作树。executing/unknown 不显示为待确认，陈旧提示只读原记录，不替用户决定。多项菜单明确选择具体事项；为移动侧栏增加关闭回调，内容就绪且遮罩关闭后再交接焦点。保留既有批量拒绝规则及15秒非当前会话刷新。以上均由本轮测试覆盖，代价是未将既有审批业务规则或轮询改为新产品机制。


最终卫生检查：两仓库 `git diff --check` 均返回0；客户端本次16个源码/测试/脚本文件 `biome check` 通过。服务端137份、客户端284份 Markdown 本地链接检查均为0断链。公开 OpenAPI 与客户端镜像逐字一致；CLI 内容 schema 生成器已运行，没有新增差异。初始全文件 SHA 对比仅命中本次24个服务端文件（含8张截图）与21个客户端文件；迁移、私有环境文件、生产能力开关均无本轮变化，已知本地私有凭据未出现在本轮变动文本。证据汇总为 `.local/agent-history-attention-20261114/scope-audit.json`。

此契约需匹配版本前后端一起运行，不保留旧计数字段兼容分支。验收使用上文同一新 JAR 与当前前端；日常服务未重启，不能把仍运行的旧后端实例视为本次已更新。


## 同日本地预览恢复

随后用户在日常预览发现 `AgentHistory` 读取 `attention.filter` 失败。现场堆栈定位到该字段；8080 的公开 schema 仍只有旧计数字段，实际运行 JAR 为 `662300c13c889524446f9bb3e0a1028bd715ae19d727847b54e58d8716cbc32d`，与已验收新构建不同。这是本地前端热更新后、旧 Java 进程未同步更新导致的版本不匹配，没有增加旧契约兼容分支。

已正常停止明确归属的本地应用 supervisor，并使用既有私有预览启动入口重启 Java/Web/阅读端。运行 JAR 已核实为上述 `715d5e8a...` 新构建，公开 schema 已有 attention 且无旧计数字段；8080 readiness、5173 Agent 和4321 reader health 均200。私有 Agent 文件的配置已与实际 Java 进程逐项私下比较一致，数据库/存储配置和已有密钥文件哈希未变。原浏览器会话刷新后，真实历史、原回答、模型选择与输入框正常恢复；没有发送新模型请求或写入用户业务数据。现场截图及只含布尔核对结果的运行记录保存在忽略的 `.local/agent-history-attention-20261114/live-recovery-5b852236/`，不将真实用户历史截图纳入可提交文档资产。

本次恢复未改产品源码、公开契约或迁移文件；没有将上一轮测试视为本次重跑。验证采用现场堆栈/公开契约的失败证据与更新后同一页面恢复的浏览器证据。启动时只短暂停止本地应用进程，没有重启 Docker Desktop、删除中间件或清理数据。
