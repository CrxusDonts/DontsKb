# AgentScope 接入审查修复实施计划

> 执行方式：按 superpowers:subagent-driven-development 分工；逐项红→绿，主执行者统一回归。用户已授权按审查报告直接实施，不另行设计确认、不提交或推送。

**Goal:** 修复全接入审查中的问题，使模型增量、恢复、记忆、MCP 和沙箱状态符合固定 2.0.4 发布契约，并同步真实前端进度和文档。

**Architecture:** 保留 Java 模块化单体与产品权威任务/审批；优先原生 Responses、类型化事件、工具状态和文件系统 SPI。应用只负责权限、预算、正式回执、有限持久化和客户端快照，不重写框架协议。

**Tech Stack:** Java 25、AgentScope 2.0.4、Spring MVC、PostgreSQL/Flyway、React/TypeScript、authenticated fetch SSE。

**Spec:** [已确认审查报告](../../verification/2026-11-14-agentscope-usage-audit.md)。

## Global Constraints

- 保留全部既有未提交修改；本次直接在指定工作区实施，不创建覆盖现有工作的隔离副本。
- 不修改生产开关：backendCapabilities.agent=false、legacyAgentEnabled=false。
- 不改 .env/凭据，不打印秘密，不重启 Docker，不删除已有资源；DB 仅用专用测试环境。
- 不恢复历史兼容分支，不自动重派未知外部写入或沙箱命令；不提交、推送、部署。
- 公开 HTTP 契约如需扩充事件语义则由服务端 OpenAPI 生成镜像/类型，不手改生成文件。

## Review Focus

- 摘要不被模型支持时不能偷偷降级重发；缺少终止、损坏 JSON 不得成功或提前派发。
- PENDING、ASKING与带external-request标记的ALLOWED（正式2.0.4外部暂停）必须区分；SUBMITTED边界同样要求正式回执，混合批次不得重放未知副作用。
- 记忆含大量换行、撤销、超出总预算时不能静默遗失；模型包装能力不能丢失。
- MCP 分页 cursor 循环、超页/超字节、初始化失败与 close 抛错不能泄漏资源。
- 沙箱命令输出已记录但文件未做后快照时，恢复必须明确阻塞，不能假装字节存在。

## Tasks

### 1. 模型与实时进度（主执行者）

- [x] RED：原生 summary 选项、工具片段早于终止、最终参数严格校验、能力与 metadata 透传测试。
- [x] GREEN：模型工厂和装饰器使用官方摘要/累加能力；不再把最终 raw 推理伪装增量。
- [x] RED/GREEN：Engine 消费原生模型/工具生命周期，前端区分生成参数与真正执行，不显示半成品参数。
- [x] 保留 store=false、取消、隐私、完整性、ASK 和无提前派发边界。

### 2. 恢复与记忆（独立分工）

- [x] RED/GREEN：真实框架预算失败→未派发断点→新预算恢复；ASK/SUBMITTED 保持回执门槛。
- [x] RED/GREEN：完整合法记忆规模、大量换行、撤销和包装 Model 能力。

### 3. MCP 目录与关闭（独立分工）

- [x] RED/GREEN：有界发现工具目录，握手不隐式全量分页，限制页数/数量/累计字节及期限。
- [x] RED/GREEN：query/perform 不重复无界发现；异常关闭仍释放 HTTP 资源；纠正凭据解密注释。

### 4. Plan 与沙箱恢复（独立分工）

- [x] RED/GREEN：只读研究计划提示和可用目录一致；PlanFilesystem 存在性和 offset/limit 正确。
- [x] 补验 execute 后快照及已知命令回放字节一致性；若存在缺口，先 RED 再最小修复，未知结果不重发。

### 5. 同步与集成验证（主执行者）

- [x] 更新 agent-runtime、dependencies、架构/客户端文档及审查修复报告；准确说明 ASK 尝试计费口径与版本耦合。
- [x] 必要的 OpenAPI 生成、定向与全量快速测试、客户端 test/check、改动文件格式与本地链接检查。
- [x] 专用环境真实 JAR/SSE/浏览器核心流程；记录真实模型、外部 MCP/E2B 与物理设备未验边界。
- [x] 独立最终代码审查，修复本次 Important，检查两仓库 git diff --check。

完成证据：[修复及本轮验证](../../verification/2026-11-14-agentscope-audit-fixes.md)。903项unit（33条件跳过）+38项真实JDBC、1449项Web、主场景/设置隔离浏览器通过；全仓Spotless并行格式差异单列，不宣称原样入口全绿。
