# Agent 审批与会话样式落实

本轮在阶段4已有本地链路上落实已确认设计稿的主任务界面，不另起设计，不开放生产开关。不提交、推送、合并或部署；两个checkout的无关修改、本地产物和数据保留。

本地真实应用流程覆盖文字问答、知识研究与冻结材料、默认排队/显式引导/停止、文章与收集审批/正式回执/冲突、跨登录会话恢复、个人记忆纠正撤销、MCP连接与逐项服务审批/未知结果核实。真实外部模型与服务质量仍属下文验收边界，阶段5未启用。

## 本次实际改动

- 保留原型56px导航、252px会话栏、58px顶栏和824px有效内容宽度；补齐真实状态筛选、三类空状态卡片、紧凑排队卡与关键活动时间线。活动只使用真实材料冻结/阅读记录及当前动作，不伪造工具历史或耗时。
- 桌面检查审批时用完整审批替换摘要，形成单张卡；影响范围、实际已读材料、正式写入说明、增删行、原生正文和确认操作各就其位。移动端仍为完整面板，原操作UUID在切断点/断线/刷新后保留。文章版本冲突不会应用旧提案。
- 标题及Markdown交换文本使用 `diff@8.0.4` 的实际发布API计算差异，3行上下文、200,000字符输入界限、5,000最大编辑距离和80ms计算界限。超界明确要求展开完整前后文，不能拿截断diff冒充完整核对；原生正文、格式属性与转换告警始终保留。
- 空状态入口只预填真实草稿，不自动发送；绑定目标会话、消费后清除，已有草稿不覆盖。打开/切换/关闭内嵌审批承接键盘焦点。
- 会话“全部/进行中/待确认/已完成”使用服务端权威计数；当前会话按实时快照计算，其他目录在前台15秒刷新。已完成筛选要求存在完成任务且没有活动任务或未结审批。

复用 `@dontskb/ui` 的Button、Select、Input、Dialog、AgentResponse/Scroller/Approval与现有tokens，没有引入新UI组件库或配色系统。新增diff是文字差异算法依赖，已核对本地安装正式发布包的公共类型及实现。

## 文件、数据库与协议

前端主要文件为 `apps/web/src/features/personal-agent/agent-center.tsx`、`agent-composer.tsx`、`proposal-viewer.tsx`、`proposal-diff.ts`、`proposal-diff-view.tsx`、`conversation-filter.ts`、`personal-agent.css` 和 `use-personal-agent.ts`，以及相应测试、浏览器验收脚本与依赖锁文件。

后端修改 `agent/application/dto/ConversationView`、`agent/infrastructure/persistence/AgentMapper` 和持久化验收。`AgentConversation` 公开追加 `activeTasks/pendingApprovals/completedTasks`，均为非负int64，在创建、目录及快照中返回；没有新endpoint或写入权限。SQL按owner隔离计算，包含pending/executing/unknown审批。使用现有权威表，无新增数据库迁移；当前Flyway到V30，未改已应用迁移。

公开OpenAPI及Java镜像/生成类型已同步，CLI正文schema按命令重新生成。未手改生成类型。

## 当前验证记录

| 命令 | 结果 |
| --- | --- |
| `corepack pnpm --filter @dontskb/web test` | 182文件1164项通过；审查修复后再跑受影响10文件29项通过 |
| `corepack pnpm --filter @dontskb/web build` | TypeScript与生产构建通过，保留现有大chunk提示 |
| `corepack pnpm --filter @dontskb/api-client check` / `test` | 类型检查及9项通过 |
| `corepack pnpm --filter @dontskb/cli check` / `test` | 类型检查及188项通过 |
| `corepack pnpm exec biome check apps/web/src/features/personal-agent apps/web/tests/unit/features/personal-agent apps/web/scripts/agent-acceptance.mjs` | 31文件通过 |
| server `python3 scripts/check_docs.py`、两仓库 `git diff --check` | 84份Markdown零断链、差异检查通过；客户端受影响链接单列核对 |
| `corepack pnpm --filter @dontskb/api openapi:generate` | 已执行 |
| `corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml` | 已执行 |
| `node apps/cli/scripts/generate-java-content-schema.mjs` | 已执行 |
| server `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb` | `ce5ac5853916`：选定19套40项单元/架构/契约与30项真实PG/S3/MCP适配测试通过，JAR打包、HTTP/SSE通过；该次浏览器因新增差异断言误匹配两行中止，未算浏览器通过 |

最终浏览器与HTTP重跑命令为 server `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --skip-jdbc`：运行 `2873c294eed9` 全部通过，14组HTTP检查、17组浏览器流程、29张截图、零页面错误。使用 `ce5ac5853916` 已通过Java/数据库验证的当前JAR，仍自建并迁移独立PG/Redis/S3；没有复用日常库或把跳过JUnit说成再次通过。默认composer实测桌面163px、390px和320px均143px。

新增浏览器检查实际入口只预填且新建会话不重复注入，单张审批卡、正确增删行、打开焦点、当前会话在真实筛选中的归属，以及完整卡片确认按钮在视口中。原有停止、排队/引导、刷新/断线、文章冲突、跨登录会话、记忆/连接/外部结果核实、深浅色与移动布局流程一起通过。此前筛选断言曾误要求整个验收账号没有已完成会话，已改为核对当前会话，不修改真实目录数据。

Java实际执行为验收脚本内 `./mvnw -q verify -Pagent-integration -Dtest=McpActionPolicyTest,McpActionHarnessTest,McpTransportTest,McpSecurityTest,PersonalMemoryTest,CaptureAgentApiTest,TaskPolicyTest,HistoryWindowTest,ResearchPolicyTest,ResearchHarnessTest,EditHarnessTest,Harness204Test,ModelBoundaryTest,FrameworkResumeTest,MaterialBudgetTest,IdempotentAssetUploadTest,OpenApiContractTest,ModuleTopologyTest,ArchitectureTest -Dsurefire.failIfNoSpecifiedTests=false`。数据库专项为Persistence19、MCP3、ExternalAction7、S3材料1，零失败/错误/跳过；只使用本次显式TEST_DATABASE_URL。本轮没有把完整Java所有领域测试称为通过。

独立只读审查发现任务入口可能跨会话重放，已绑定会话并消费清除；同时补内嵌审批打开焦点回归。关闭提案后聚焦重新挂载的原按钮；跨提案pending与beforeConfirm检查不变。相关交互与焦点均有先失败、修复后通过记录。审查者只读复核确认两项均闭环；未启动并行Maven或覆盖其他领域改动。

## 验收边界

真实Java进程、官方AgentScope 2.0.4、PostgreSQL、Flyway、Redis、S3、正式业务写入与回执、authenticated fetch SSE及浏览器都实际运行。模型传输和JSON-RPC MCP端明确是合成验收服务，不代表真实模型质量或实际外部服务的授权、幂等与CAS能力。

跨登录会话的浏览器恢复不能替代原生真机；物理中文输入法、真实移动软键盘、屏幕阅读器、真实外部模型/MCP均未验收。程序化composition及safe inset/keyboard overlap仅验证事件和布局。生产开关保持关闭。

原型的步骤完成比例、逐工具历史与耗时需要真实结构化契约，当前不编造展示。没有质量证据支持阶段5只读并行子Agent，因此未添加。自定义模型管理、未实现附件入口和主动自动化也未作为可用能力展示。无需用户新增产品决定即可完成本次代码与本地验证；上线需独立授权和真实环境验收。

## 本次截图

以下均复制自最终运行 `2873c294eed9` 的真实应用页面，未使用原型截图代替；内容为明确的合成验收数据。原日志保留在server `.local/agent-tests/2873c294eed9`。字节校验与报告见[manifest](agent-design-completion-evidence/manifest.json)、[浏览器报告](agent-design-completion-evidence/browser-report.json)和[HTTP报告](agent-design-completion-evidence/http-report.json)。

- [桌面深色：完整单张审批、增删行与确认操作](agent-design-completion-evidence/approval-card-desktop-dark.png)
- [桌面浅色：审批与任务层级](agent-design-completion-evidence/approval-pending-desktop-light.png)
- [手机浅色：完整审批](agent-design-completion-evidence/approval-mobile-light.png)
- [桌面：真实版本冲突](agent-design-completion-evidence/approval-conflict-desktop-dark.png)
- [桌面浅色：三类真实任务入口](agent-design-completion-evidence/empty-desktop-light.png)
- [桌面深色：计划与真实关键活动](agent-design-completion-evidence/research-desktop-dark.png)
- [手机浅色：任务流与固定输入区](agent-design-completion-evidence/research-mobile-light.png)
- [桌面：排队卡](agent-design-completion-evidence/queue-desktop-dark.png)
- [手机：会话搜索与状态筛选](agent-design-completion-evidence/history-search-mobile-light.png)
- [320px：紧凑输入区](agent-design-completion-evidence/mobile-compact-light.png)
- [桌面：任务详情侧栏](agent-design-completion-evidence/task-details-desktop-dark.png)
- [手机：完整任务详情](agent-design-completion-evidence/task-details-mobile-dark.png)
