# ADR 0013：收敛业务模块与工程边界

- 状态：accepted
- 日期：2026-11-07
- 接续：ADR 0003/0004的业务多模块原则；替代ADR 0007/0008中的具体模块清单与独立core工程，不改变统一JSON、领域纯度及业务规则。

## 背景

个人应用后端以知识库为首个业务。十一工程把错误类型、偏好、全局查询和导入导出分别拆开，增加POM和依赖维护成本。拥有表、状态、Service或DDD分层目录本身不足以证明需要Maven模块。用户确认保留业务多模块和单应用部署，收敛缺少编译期隔离收益的工程。

## 决策

保留七个Maven子模块：common、identity、asset、knowledge、capture、blog、backend-app。各业务内部按职责分层、层内按功能分包，不创建全局domain/application/infrastructure工程。

| 归属        | 依据                                                                                                   |
|-------------|--------------------------------------------------------------------------------------------------------|
| common      | platform-core的错误码/异常合入common.error；公共DTO与JSON仍是独立包，领域仅允许依赖纯错误包            |
| identity    | 账号偏好归各层preferences功能包；身份与账号设置不依赖知识库                                            |
| asset       | 多个业务共同使用私有资源，统一归属校验、不可变字节和存储访问规则，值得编译期隔离                       |
| knowledge   | 正文、历史、页面组织及导入导出；exchange合入各层importexport功能包，保留操作状态、幂等、安全预检和事务 |
| capture     | 原始材料可长期不成为文档，有独立整理、归档、回收和页面关联生命周期                                     |
| blog        | publishing改名，当前明确服务博客；公开快照、媒体授权与撤回不随私有文档编辑自动变化                     |
| backend-app | 启动组装及少量跨业务应用编排；全局搜索置于application.search/http.search，只调用知识和收集公开查询API  |

跨业务只能依赖公开API或已明确公开的原生正文纯值契约。模块合并初期，工作区交换经 KnowledgeApi 转发一致快照读取与原子批量创建。两项能力现仅由 knowledge 自身使用，交换流程直接调用 `application.exchange.batch` 下的批量服务，批量请求和结果类型归 `application.exchange.dto`。一致读与原子导入的事务边界由对应服务持有。common.error只允许JDK、本包和编译期Lombok依赖；domain不能访问common.json/common.dto或框架。

仅修改模块、包和依赖归属。既有HTTP中的settings/publishing/exchange路径、数据库表和增量迁移、响应JSON及业务类型名称保持原样，没有旧Java包兼容门面。未来出现新的实际应用或独立索引生命周期时再评估拆分，不以七个作为永久数量目标。

## 候选与代价

- 保留十一模块：隔离较细，但把功能包提升为工程的维护成本偏高。
- 全局DDD层工程：同一业务分散到多个工程，业务间更容易共享内部实现，不采用。
- 所有功能并入knowledge：会混合跨业务资源、原始材料与公开内容的生命周期，不采用。
- 业务模块加包级约束：减少工程，保留实际业务隔离；代价是common和app内的边界需要ArchUnit持续约束，知识库编译也包含导入导出依赖。

## 验证

模块拓扑测试从旧十一模块观察RED，再以七模块构建观察GREEN。全量快速测试、ArchUnit、Testcontainers
PostgreSQL/Redis/S3、正式Dockerfile启动和现有客户端实际验收检查装配及公开行为，不得以本决策代替运行证据。
