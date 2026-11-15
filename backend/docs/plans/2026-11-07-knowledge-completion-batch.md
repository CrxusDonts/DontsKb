# 知识库可用性补全：并行批次

按用户继续规划并行实施的要求推进。保留新系统、个人知识库优先、无旧兼容、Agent延后约定；本批不提交、推送或部署。沿用
writing-plans/executing-plans 与功能TDD流程，现有独立仓库继续使用。

## 共享约定

- 按职责整理领域包：各业务功能内部的 model/repository/service；历史脱离文档当前状态包；HTTP与持久化也按功能分包。只有真实职责才建立目录，不创建空框架。
- 统一ApiResponse、JsonUtils、Lombok、SLF4J、多行字段注释与应用层事务。
- JSON业务响应统一包装；附件下载是显式二进制媒体协议，不用ResponseEntity、不做JSON/base64包装。私有归属与no-store始终生效。
- 活跃文档以knowledge_documents.trashed_at IS NULL判断；账号行NO KEY UPDATE锁协调树、回收站与标签修改。保存继续使用行revision
  CAS。

## 并行任务与独占路径

- [x] 回收站：trash功能路径与V3迁移。单篇软删除、不级联内容；直接孩子提升根、后代跟随；恢复目标为根，不重挂旧孩子。两次转换都revision+1并写历史，陈旧修订409，无永久删除。
- [x] 标签：tag路径与V4迁移。账号内大小写不敏感唯一名称、CRUD、每篇最多20标签替换及按标签查活跃文档；保留回收站关联。
- [x] 附件：asset实际模块与V5迁移。AWS SDK
  S3适配、SeaweedFS本地与真实验收，私有不可变上传/元数据/下载，20MiB上限与摘要校验；无删除/GC/公开分享。V6补充知识文档关联、查询与解绑，解绑保留原始字节。
- [x] 根集成：模块/依赖、包整理、所有活跃文档过滤、对象存储配置与开发入口、迁移与真实HTTP/SQL/镜像测试、共享契约及规范。Redis统一Redisson和官方Sa-Token适配，限流复用RRateLimiter。

## 完成标准

以按功能的Mockito回归验证业务，Docker/Testcontainers真实验证PostgreSQL/Redis/S3及HTTP。重点覆盖回收站与历史事务回滚、树与标签的跨功能隔离、恢复与CAS、附件归属/字节/存储失败补偿、现有用例回归。维护OpenAPI、功能说明和实际完成范围；不以函数数量或历史报告代替本轮证据。

## 本轮验收记录

- 2026-11-07：`./mvnw -B -ntp spotless:apply clean verify -Pintegration`
  成功，125项快速测试、22项真实集成测试均无失败或跳过。真实镜像以非root启动，HTTP链路使用隔离PostgreSQL/Redis/SeaweedFS。
- 私有S3上传/下载字节与摘要、匿名拒绝、条件覆盖412、损坏拒绝、元数据失败补偿均有真实验收；软删/恢复事务回滚和并发CAS、Redis中断503/恢复UP也通过。
- 实际开发入口init-user/run验收登录、标签、软删恢复、空附件与注销；测试数据精确清除，自身进程及开发容器停止，原配置和卷保留。未在开发桶上传测试对象。
- 修复集成子进程继承宿主Spring/JVM配置的问题；开发Java入口同样清除覆盖并固定classpath配置。脚本12项回归通过，文档链接和差异检查通过。
- 当前JAR与源OpenAPI字节一致：25路径、32操作、46schema。所有源码迁移后重新clean，避免旧包class残留。
- 最初候选MinIO镜像不可拉取，改用固定SeaweedFS 4.52的标准S3接口，已真实验证条件写入等能力；此选择是本地开发基建，不绑定生产存储供应商。
- 本批完成上述功能闭环；富文本节点扩展、正文内联附件、Markdown交换及前端接入仍待实施，Agent仍延后。未提交、推送或部署。
