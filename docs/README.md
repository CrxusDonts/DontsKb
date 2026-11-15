# 文档导航

[项目首页](../README.md) · [编码 Agent 约定](../AGENTS.md)

生产构建、缓存、定向清理与首次切换：[Java 前后端部署](production-deployment.md)。

当前数据库仅以单个 [V1 初始 schema](../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 初始化全新空库，后续从 V2 起增量追加；新 owner 与已准备 `articles.sql` 的迁入见[运维边界](operations.md#新-v1-基线与文章迁入)。历史计划、验收记录及功能专题中的旧 Vxx 是当时切片编号，已并入当前 V1，不代表可向旧链数据库直接升级，也不代表历史验证已在当前基线重跑。

本轮工程整理：[复杂内联表达式与分步调用](verification/2026-11-08-readable-expressions.md)。

当前为 Maven
八模块、单应用部署：common、identity、asset、knowledge、capture、blog、agent、backend-app。导入导出归知识库，账号偏好归身份，全局搜索归应用编排，见[模块边界决策](decisions/0013-consolidate-business-modules.md)
。现有客户端的非Agent基本链路已完成本地验收，状态见[本次迁移](plans/2026-11-07-non-agent-migration.md)。旧数据和协议兼容不在范围内，Agent
已有问答、研究与文章审批的纵向切片，生产开关仍关闭。实际功能见代码、契约与本次测试，设计草案中的后续能力不代表已完成。

| 任务                                            | 入口                                                                                                                 |
|-------------------------------------------------|----------------------------------------------------------------------------------------------------------------------|
| 环境、启动、调试与命令                          | [开发指南](development.md)                                                                                           |
| Mockito 功能回归、Testcontainers 真实验收与隔离 | [测试说明](testing.md)                                                                                               |
| 方法粒度、导入、排版、枚举、工具库与并发约定    | [开发规范（第一版草案）](coding-conventions.md)                                                                      |
| 组件如何用、去哪里查                            | [依赖与官方资料](dependencies.md)                                                                                    |
| 共用 DTO、统一 JSON 工具与依赖方向              | [ADR 0007](decisions/0007-common-json-and-dto.md)                                                                    |
| 正文节点类型化、自身规则与JSON边界              | [ADR 0011](decisions/0011-content-node-objects.md)、[重构设计](superpowers/specs/2026-11-07-content-node-objects.md) |
| 生命周期、引用关系、媒体响应与基础设施取舍      | [ADR 0008](decisions/0008-knowledge-lifecycle-and-infrastructure.md)                                                 |
| 当前结构和下一轮架构问题                        | [架构状态](architecture.md)                                                                                          |
| 后端命名、知识库首阶段模块与依赖建议            | [DontsBackend 知识库阶段方案](designs/backend-modules.md)                                                            |
| 知识模块职责、DDD 对象与写入流程草案            | [知识模块预期形态](designs/knowledge-module.md)                                                                      |
| 技术选择的理由与状态                            | [ADR 索引](decisions/README.md)                                                                                      |
| HTTP、版本化正文、时间与错误规范                | [公开契约](contracts.md)                                                                                             |
| 标题/正文投影字面子串搜索                       | [基础搜索](features/search.md)                                                                                       |
| 不可变历史查询、CAS 恢复为新修订                | [文档历史与恢复](features/document-history.md)                                                                       |
| 页面归属、父子关系与同级排序                    | [页面树](features/document-tree.md)                                                                                  |
| 单篇软删除、导航提升与恢复                      | [回收站](features/trash.md)                                                                                          |
| 私有标签、整集合替换与归属检索                  | [标签](features/tags.md)                                                                                             |
| 私有附件、S3 存储与二进制下载                   | [附件](features/assets.md)                                                                                           |
| 活动文档附件列表、绑定与解绑                    | [文档附件](features/document-attachments.md)                                                                         |
| 原生Tiptap v4与版本化正文规则                   | [富文本正文](features/rich-content.md)                                                                               |
| 原生正文图片/文件、归属与历史保护               | [正文资源](features/content-assets.md)                                                                               |
| 有界读取、精确块、语义编辑计划与CLI             | [对外内容操作](features/content-operations.md)                                                                       |
| Markdown预览、告警与导出                        | [Markdown交换](features/markdown.md)                                                                                 |
| 设备挑战、浏览器明确决定与单设备撤销            | [设备授权](features/device-authorization.md)                                                                         |
| 普通网页预览、安全抓取与显式重试                | [网页元信息](features/capture-url-preview.md)                                                                        |
| 原始收集、整理预览与批量操作                    | [收集箱](features/captures.md)、[收集整理](features/capture-workflows.md)                                            |
| 私有草稿、不可变公开快照、媒体授权与撤回        | [发布](features/publishing.md)                                                                                       |
| 多文件与ZIP预览、原子导入、原生往返导出         | [工作区交换](features/exchange.md)                                                                                   |
| 通用个人 Agent 阶段1与后续边界                  | [Agent 运行边界](agent-runtime.md)                                                                                   |
| Tavily Search、Extract、Crawl、异步Research | [联网工具](features/tavily.md) |
| Agent系统提示词、模板参数与启动加载 | [提示词维护](features/agent-prompts.md) |
| Agent原生语义与受控作品准备 | [实现与验收入口](features/agent-rich-content.md) |
| 通用 E2B 代码、源码/结果版本、跨会话复用与个人技能 | [代码沙箱专题](features/agent-sandbox.md)、[验证记录](verification/2026-11-14-agent-sandbox.md) |
| 固定图表渲染迁移E2B、业务服务器无浏览器 | [实际验证与限制](verification/2026-11-14-e2b-rendering.md) |
| Agent原生富文本与特殊块目标设计（分片实施） | [特殊块读写设计](superpowers/specs/2026-11-11-agent-rich-blocks-design.md) |
| Agent 分包、职责与字段/流程注释                 | [工程规范整理](verification/2026-11-08-agent-code-organization.md)                                                   |
| JAR、镜像、资源与生产边界                       | [操作说明](operations.md)                                                                                            |
| 开发协作与提交                                  | [贡献说明](../CONTRIBUTING.md)                                                                                       |
| 对外内容API、CLI与真实事务验收                  | [内容操作验收](verification/2026-11-07-content-operations.md)                                                        |
| 本次Java基本迁移的实际结果与限制                | [本地验收记录](verification/2026-11-07-java-migration.md)                                                            |
| 全工程封装、领域不变量与模块边界检查            | [本轮审查记录](verification/2026-11-07-encapsulation-audit.md)                                                       |
| 圈复杂度、重复字面量与持续门禁                  | [治理与验证记录](verification/2026-11-07-complexity-and-literals.md)                                                 |
| 嵌套类型、DTO 归属与正文读取职责整理            | [整理与验证记录](verification/2026-11-07-nested-types.md)                                                            |
| Sonar逐项核实、修复与保留依据                   | [前轮整改](verification/2026-11-07-sonar-remediation.md)、[含Agent的续轮](verification/2026-11-08-sonar-remediation.md)                                                         |
| 预签名直传、失败恢复与真实浏览器证明 | [直传验收记录](verification/2026-11-08-presigned-asset-upload.md) |
| 本次初始化的范围与记录                          | [初始化计划](plans/2026-11-07-bootstrap.md)                                                                          |

## 资料可信度与状态

代码、公开契约及测试说明当前实现。accepted ADR 描述应遵守的决定；发现不一致要明确记录并修复或更新决定。proposed ADR
是候选方案。计划和报告只证明其指定版本、环境和时间下的情况。

外部资料优先匹配项目实际版本的官方文档、Javadoc、源码和 Release Notes。依赖升级时同步检查 API、行为和兼容性，不以旧博客或主分支示例直接替换当前实现。

虚拟线程当前接入边界及本次实际验证见[执行记录](verification/2026-11-07-virtual-threads.md)。

Agent当前验证：[阶段3文章审批切片](verification/2026-11-07-agent-stage-three-articles.md)
。研究、文章与收集审批已有本地验收；阶段4只读连接/记忆共享客户端切片见下，受控远程写入见后续报告，真实外部服务与真机验收仍待完成。

新增 Agent 验证：[收集、只读 MCP、个人记忆与共享客户端](verification/2026-11-07-agent-stage-four.md)
。生产开关保持关闭，真实模型、外部服务与原生设备需独立验收。

新增 Agent 验证：[受控MCP写入、未知结果核实与并发审查](verification/2026-11-07-agent-mcp-writes.md)。

Agent会话状态与当前前端落实：[本次验证](verification/2026-11-07-agent-design-completion.md)。

Responses 接入与两种协议验收：[验证记录](verification/2026-11-09-responses-api.md)。

Agent原生语义与三类作品的当前实现、红绿、真实验收及限制见[完整补齐验证](verification/2026-11-12-agent-rich-blocks-completion.md)。

[模型服务设置](features/model-settings.md)说明个人Responses配置、加密主密钥、任务版本与恢复边界。

[E2B沙箱与脚本复用设计](superpowers/specs/2026-11-14-agent-sandbox-design.md)及[实施计划](superpowers/plans/2026-11-14-agent-sandbox.md)记录已确认的执行与真实 S3 目录方向；已实现行为、配置和验证边界见[代码沙箱专题](features/agent-sandbox.md)，生产开关仍关闭。

- [2026-11-14 E2B 评审修复与验证](verification/2026-11-14-agent-sandbox-review.md)

- [2026-11-14 通用沙箱执行模板合并与验证](verification/2026-11-14-unified-sandbox-runtime.md)

- [Agent按需执行环境与前后端验证](verification/2026-11-14-agent-demand-execution.md)：自动调用、材料协议、V48与实际运行证据。

会话历史与具体事项定位：[实现与验证](verification/2026-11-14-agent-history-attention.md)。

Agent 提示词 Markdown 与启动校验：[本轮验证](verification/2026-11-14-agent-prompt-resources.md)。

AgentScope 2.0.4 全接入审查：[发布 API、流式与恢复问题及证据](verification/2026-11-14-agentscope-usage-audit.md)。

对应修复：[原生流式、断点恢复、记忆、MCP 与沙箱验证](verification/2026-11-14-agentscope-audit-fixes.md)。

模型传输简化：[删除自定义注入、使用官方Responses Builder](verification/2026-11-15-official-responses-builder.md)。

原生模型钩子：[删除计量/记忆Model包装及接入层检查](verification/2026-11-15-native-model-hooks.md)。

直接官方模型：[删除最后的协议包装与原生完整流程](verification/2026-11-15-direct-official-model.md)。

- [工具服务设置](features/tool-service-settings.md)：Tavily/E2B 页面配置、凭据版本与任务绑定。
