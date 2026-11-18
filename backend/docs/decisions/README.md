# 技术决策索引

[文档导航](../README.md)

ADR 记录会影响后续实现的选择。每条写背景、候选、理由、代价、验证依据与状态。使用[模板](template.md)，文件名采用递增编号和英文主题。

| 编号                                                   | 状态                                                   | 内容                                                                                           |
|--------------------------------------------------------|--------------------------------------------------------|------------------------------------------------------------------------------------------------|
| [0001](0001-development-harness.md)                    | accepted（本次初始化范围）                             | 独立桌面仓库、先开发基建后业务架构                                                             |
| [0002](0002-component-candidates.md)                   | proposed（其中 AgentScope Java 2 已由用户选定）        | 业务组件、基础工具与待验证事项                                                                 |
| [0003](0003-maven-modular-monolith.md)                 | accepted（具体模块划分待讨论）                         | Maven 多模块、单 Spring Boot 应用部署                                                          |
| [0004](0004-business-modules-pragmatic-ddd.md)         | accepted（定位与组织原则）                             | 个人应用后端、按业务拆 Maven 模块、模块内务实 DDD 分层                                         |
| [0005](0005-knowledge-first-fresh-start.md)            | accepted（优先级与兼容边界）                           | 知识库优先、新模型与新接口、无需旧数据和协议兼容；Agent 延后                                   |
| [0006](0006-first-knowledge-slice.md)                  | accepted（初始基础链路，模块职责由 0007 接续）         | 初始四模块、Sa-Token/Redis、账号归属、正文 v1 与事务保存                                       |
| [0007](0007-common-json-and-dto.md)                    | accepted（共用 DTO/JSON，模块清单由 0013 接续）        | common 承载共用 DTO/JsonUtils，错误类型保持纯业务，HTTP 与持久化共用不可变 mapper              |
| [0008](0008-knowledge-lifecycle-and-infrastructure.md) | accepted（知识库补全与基础设施，模块清单由 0013 接续） | 回收站/标签/附件关系、六模块、功能职责包、媒体响应例外、SeaweedFS 与 Redisson                  |
| [0009](0009-rich-content-and-markdown.md)              | accepted（正文与交换）                                 | 富文本v2、安全链接、CommonMark适配与无副作用预览/导出                                          |
| [0010](0010-inline-assets-and-history.md)              | accepted（正文资源）                                   | v3私有图片/文件、归属批量校验、当前和历史资源事务投影                                          |
| [0011](0011-content-node-objects.md)                   | accepted（正文对象模型）                               | 具体节点与类型化属性、自身不变式、全篇约束及Tiptap协议适配边界                                 |
| [0012](0012-native-content-only.md)                    | accepted                                               | 删除原型正文与root字段，只保留原生协议及增量数据库约束                                         |
| [0013](0013-consolidate-business-modules.md)           | accepted                                               | 七模块边界、blog命名、导入导出归knowledge、账号偏好归identity、全局搜索归app、纯错误包归common |

| [0014](0014-responses-controlled-client.md) | superseded（采用官方公开 Builder） | 历史受控客户端桥接，已删除 |
| [0015](0015-architecture-hardening-and-single-track-agent.md) | accepted | 跨模块咨询锁、零跨模块 SQL、单轨 Agent、pg_trgm 索引化与零豁免架构守卫 |

状态使用 proposed、accepted、superseded。改变 accepted 决定时建立新 ADR，并在旧记录中标注替代关系；不抹去原始取舍。文档“已接受”不能代替代码与测试的完成证据。
