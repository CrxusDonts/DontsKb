# 收敛 Maven 模块边界

用户已确认：保留按业务能力划分的Maven多模块，模块内部按职责分层、层内按功能分包；收敛缺少独立边界的工程。按当前代码审计选择七个子模块：common、identity、asset、knowledge、capture、blog、backend-app。一个Spring
Boot应用部署。

## 审计与取舍

| 原工程                | 判断与处置                                                                                                                                   |
|-----------------------|----------------------------------------------------------------------------------------------------------------------------------------------|
| platform-core、common | 前者仅错误码和异常，所有实际业务同时依赖两者；合并为common，以common.error纯类型包隔离JSON/DTO，架构测试继续禁止领域依赖JSON/框架            |
| identity、settings    | settings只有账号级theme/documentFont/documentWidth、无外部模块公开调用；偏好模型、用例、HTTP和存储并入identity相应功能包，保留原表和HTTP路径 |
| search                | 仅聚合两个公开查询入口，无索引、表和索引生命周期；迁入backend-app.application.search与http.search，保留原有查询、排序、游标协议              |
| asset                 | 拥有私有不可变资源、S3适配、元数据与访问规则，保留                                                                                           |
| knowledge             | 拥有正文、历史、页面组织及事务不变量，保留                                                                                                   |
| capture               | 拥有不可变原始材料、生命周期、后台预览和整理流程，保留                                                                                       |
| publishing            | 博客站点、草稿、不可变公开版本、媒体授权及撤回；保留独立边界并改名blog                                                                       |
| exchange              | 当前服务知识库的数据进出；导入操作状态/回执、安全预检和原子导入保留，工程并入knowledge各层importexport功能包                                 |

考虑只移search（成本最低但留下两个缺少独立边界的工程），以及改成全局domain/application/infra层工程（将业务打散）。选择上述业务边界收敛；业务状态与事务不足以单独证明需要Maven工程。用户最终确认博客归blog、导入导出归knowledge。

## 实现边界

common.error只含错误编码/异常，无框架或JSON依赖；common.dto与common.json继续承担协议和序列化，common不能反向依赖业务或应用。纯领域只允许使用common.error，不放开整个common。

业务模块只能依赖其他模块公开API或已明确的原生正文值类型；不能反向调用backend-app。app内全局搜索编排也只能调用KnowledgeSearchApi/CaptureSearchApi，不能访问业务仓储/Mapper。保持包级无环与Controller/Service/Compiler公开DTO归属规则。

迁移源码、测试和POM，删除四个退休工程的已跟踪源码/POM，按用户要求清理迁移留下的空目录；用户进一步要求移除旧模块目录；核实只剩target后清理这五个目录的旧构建产物，其他本地产物、用户目录或数据不动。Java包从core改common.error、settings改identity各层preferences；search改app内application.search/http.search，publishing改blog，exchange改knowledge各层importexport。保留HTTP中的publishing/exchange路径和既有表名，不把工程命名调整扩散成协议迁移。没有旧Java包兼容门面。

HTTP端点、JSON、数据库表/迁移、游标和凭据均不变。OpenAPI原文件逐字不变，不要求客户端修改；用真实PG/Redis/S3/JAR与既有客户端验收确认组装和发现。代码从干净基线8f3ba7c开始，在现有codex分支工作，不提交推送部署，不新建工作树。
