# 文档导航

[项目首页](../README.md) · [编码 Agent 约定](../AGENTS.md)

生产构建、缓存、定向清理与首次切换：[Java 前后端部署](production-deployment.md)。

当前数据库仅以单个 [V1 初始 schema](../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 初始化全新空库，后续从 V2 起增量追加；首次初始化与运维边界见[操作说明](operations.md#v1-数据库基线)。历史计划、验收记录及功能专题中的旧 Vxx 是当时切片编号，已并入当前 V1，不代表可向旧链数据库直接升级。

当前为 Maven
八模块、单应用部署：common、identity、asset、knowledge、capture、blog、agent、backend-app。导入导出归知识库，账号偏好归身份，全局搜索归应用编排，见[模块边界决策](decisions/0013-consolidate-business-modules.md)。旧数据和协议兼容不在范围内，实际功能见代码、契约与可执行测试，设计草案中的后续能力不代表已完成。

| 任务                                            | 入口                                                                                                                 |
|-------------------------------------------------|----------------------------------------------------------------------------------------------------------------------|
| 环境、启动、调试与命令                          | [开发指南](development.md)                                                                                           |
| Mockito 功能回归、Testcontainers 真实验收与隔离 | [测试说明](testing.md)                                                                                               |
| 方法粒度、导入、排版、枚举、工具库与并发约定    | [开发规范（第一版草案）](coding-conventions.md)                                                                      |
| 组件如何用、去哪里查                            | [依赖与官方资料](dependencies.md)                                                                                    |
| 共用 DTO、统一 JSON 工具与依赖方向              | [ADR 0007](decisions/0007-common-json-and-dto.md)                                                                    |
| 正文节点类型化、自身规则与JSON边界              | [ADR 0011](decisions/0011-content-node-objects.md)                                                                   |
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
| 收集引擎 v2（卡片、快照、AI 理解、追记与转正） | [收集引擎 v2](features/captures.md)                                                                                   |
| 私有草稿、不可变公开快照、媒体授权与撤回        | [发布](features/publishing.md)                                                                                       |
| 多文件与ZIP预览、原子导入、原生往返导出         | [工作区交换](features/exchange.md)                                                                                   |
| 通用个人 Agent 阶段1与后续边界                  | [Agent 运行边界](agent-runtime.md)                                                                                   |
| Tavily Search、Extract、Crawl、异步Research | [联网工具](features/tavily.md) |
| Agent系统提示词、模板参数与启动加载 | [提示词维护](features/agent-prompts.md) |
| Agent原生语义与受控作品准备 | [实现与验收入口](features/agent-rich-content.md) |
| 通用 E2B 代码、源码/结果版本、跨会话复用与个人技能 | [代码沙箱专题](features/agent-sandbox.md) |
| Agent Java 包结构、执行编排与事务归属 | [工程结构设计提案](designs/agent-java-structure.md) |
| JAR、镜像、资源与生产边界                       | [操作说明](operations.md)                                                                                            |
| 开发协作与提交                                  | [贡献说明](../CONTRIBUTING.md)                                                                                       |

## 专题与设置文档

- [模型服务设置](features/model-settings.md)：个人 Responses / Gemini 配置、加密主密钥、任务版本与恢复边界。
- [工具服务设置](features/tool-service-settings.md)：Tavily / E2B 页面配置、凭据版本与任务绑定。
- 其他历史验收与过程记录已从公开仓库清理，可执行的单元、集成与隔离验收入口见[测试说明](testing.md)。
