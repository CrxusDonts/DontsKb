# 新知识库首条后端链路实施计划

> 历史记录：本页四模块结构及验证结果描述首条链路交付时点；后续新增 common 和统一 JSON
> 入口见 [ADR 0007](../decisions/0007-common-json-and-dto.md) 与[当前实施记录](2026-11-07-common-json.md)
> 。保留原始范围，不将历史验证改写为本次验收。

> 执行方式：使用 writing-plans、executing-plans 与 test-driven-development
> 技能，在当前独立仓库内连续实施。用户已要求直接开工；不再次申请设计或执行批准。本次不提交、推送或部署。

目标：形成可启动的 Maven 多模块后端，通过认证后创建、读取与保存结构化文档，并正确处理修订冲突、归属与重启持久性。

依据：[架构原则](../architecture.md)、[知识设计](../designs/knowledge-module.md)、[真实验收约定](../testing.md)。

## 实施选择

- 首批落地 backend-app、platform-core、identity、knowledge；附件/收集/Agent 未进入本次链路，不创建空模块。
- 使用 Java 25、Boot 4.1.2、MyBatis-Plus、Sa-Token；数据库 PostgreSQL，会话使用官方 Redis 适配，避免自写令牌/密码算法和持久层协议。
- 新接口、新初始表，不读取旧库或适配旧协议。个人账号拥有自己的文档；首版不先建设多人工作区权限体系。
- 首版正文采用受限的结构化 JSON schema v1，支持段落、标题、文本与基本格式；权威内容在服务端验证。高级节点后续明确设计，不声称兼容旧
  Tiptap schema。
- 保存以 revision 条件更新，文档与历史同事务。登录凭据由初始化命令写入，HTTP 不开放公开注册或默认密码。
- 仓库暂保留当前路径以避免本次跨目录移动；项目、包和产物使用中性 DontsBackend 名称，文档准确说明实际位置。

## 任务

- [x] 工程：父 POM 与四个实际模块、原健康检查迁移；同步镜像和脚本。
- [x] 功能 RED：先建立 Mockito 功能回归，覆盖登录拒绝、创建/读取/保存、非法内容、跨归属、冲突与写入失败。
- [x] 功能 GREEN：实现清晰的应用流程、领域校验与公开入口，全部字段多行中文 Javadoc，显式类型，关键流程注释。
- [x] 适配：真实 PostgreSQL 初始迁移、MyBatis-Plus 存储、Redis 会话、HTTP 错误映射和初始化命令。
- [x] 真实验收：Testcontainers PostgreSQL + Redis，实际 HTTP 登录/保存/读取/冲突/注销、SQL 回滚、重启持久性与产物启动。
- [x] 文档：接口、运行配置、初始化方式、测试入口与完成限制同步。
- [x] 整体复核、相关验证与交付。

## 重点检查

- 客户端提供的用户标识不能改变归属；无权限的文档按不存在返回。
- 首版登录有速率限制；密码不进入 URL、日志或配置文件；初始化不覆盖已有账号。
- 修订号最终在 UPDATE 条件中校验，历史失败回滚文档；不把 Mock 测试当成事务证明。
- 正文严格限制节点、属性、深度及大小；无未来版本自动降级。
- 拒绝异常输入并返回统一可识别错误；不泄漏数据库或认证内部异常。
- 测试只拥有自身容器和进程；默认 test 无外部依赖，integration 缺 Docker 必须失败。

## 执行记录

- 初始检查：现有工作区为此前本会话初始化及文档，未提交；没有 HEAD。保留已有文件与本地产物，当前原仓库不变。

- 最终验证：`./mvnw -B -ntp spotless:apply clean verify -Pintegration`，2026-11-07 02:55（Asia/Shanghai）成功；59 项快速测试、14
  项真实集成测试，均无失败、错误或跳过。集成包含并行新增功能，细节见[并行功能计划](2026-11-07-knowledge-parallel-features.md)。
- Python 工具回归 10 项通过；文档本地链接检查 28 文件无断链；`git diff --check` 无问题。独立审查发现的隐式标量转换、不可持久化
  Unicode、空段落投影问题已修正并有回归覆盖。
- 真实开发入口完成 `up → init-user → run → HTTP 登录/创建/保存/读取/注销 → down`；只清理自身验收账号和数据，保留开发卷及忽略的本地配置。原
  DontsKb 仓库无修改。
- 用户追加的统一 `ApiResponse`、SLF4J/Logback、Lombok 与应用层事务规范已落地；最终 JAR 的 OpenAPI 与源码字节一致，打包包含
  Logback。没有提交、推送或部署。
