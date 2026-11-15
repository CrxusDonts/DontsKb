# 0008 知识库生命周期、私有附件与基础设施

> 模块清单及错误类型工程归属已由 [ADR 0013](0013-consolidate-business-modules.md)
> 接续；本页保留原始取舍，当前结构见[架构](../architecture.md)。

- 状态：accepted（用户授权继续实施的本批范围）
- 日期：2026-11-07
-
关联：[ADR 0004](0004-business-modules-pragmatic-ddd.md)、[ADR 0007](0007-common-json-and-dto.md)、[本批计划](../plans/2026-11-07-knowledge-completion-batch.md)

## 背景与约束

知识库已有正文、搜索、历史和页面树。本批补齐回收站、标签与私有附件的后端链路，仍按个人账号归属、新系统与新接口设计；前端和独立个人
Agent 不在本轮。既有开发凭据、用户数据和卷保留，不通过删除重建验证功能。

## 决定与理由

- 新增有实际职责的 asset 模块，形成 core/common/identity/asset/knowledge/app 六个 Maven 模块，仍只部署一个 Boot 应用。asset
  管不可变私有字节与元数据，knowledge 通过公开 AssetApi 管文档附件关系。
- 领域按功能与 model/repository/service 职责分包，接口与持久化按功能组织，DTO 按实际职责归组；不全平铺、不预建空目录。Java 使用
  import 和简单类名，跨模块只引用公开 API，不导入私有存储实现。
- 活动文档以 trashed_at IS NULL 定义。回收站只删除单篇状态，保留正文、历史、标签和附件关系；直接孩子升为根，深层后代跟随。恢复目标为根，不重挂旧孩子。状态转换
  revision CAS、导航与新历史同事务提交，无永久删除。
- 标签在账号内 lower(name) 唯一，每篇最多 20 个，整集合替换。文档附件最多 100
  个，引用已上传的本人附件，绑定/解绑不改变正文历史；回收站保留关系。附件列表闭环不代表已经实现内联图片节点或编辑器渲染。
- 树、回收站、标签和附件关系写入通过同一账号行 FOR NO KEY UPDATE 串行协调；普通正文保存继续使用数据库修订 CAS。数据库事务留在
  application 完整用例，远程对象存储调用不放入数据库长事务。
- 业务 JSON 使用 common.dto.ApiResponse 和统一 JsonUtils。明确的附件下载为 void HttpServletResponse 二进制例外，固定
  attachment、octet-stream、no-store、nosniff；不用 ResponseEntity 或 base64 JSON。health/static 也保持独立协议。
- 附件用 AWS SDK v2 2.57.4 的 S3 与 URLConnection 客户端、静态凭据和有限超时。随机键条件新建、不覆盖原始字节；下载先校验归属、长度与
  SHA-256。元数据写失败先复查结果再补偿本次未发布对象，不自动清理结果不明或已有字节。
- 本次环境无法拉取原候选 MinIO 官方镜像，实际使用 chrislusf/seaweedfs:4.52。开发栈三服务仅映射宿主回环 15432/16379/19000；新
  S3 凭据写独立 assets.env，保留原 development.env，开发入口初始化私有桶。
- Redis 使用单一 Redisson 4.8.0 客户端、官方 Sa-Token 1.46.0 Redisson DAO/Jackson3 插件；RRateLimiter OVERALL 提供账号
  10/60 秒、直接地址 60/60 秒额度，空闲 5 分钟清理。替换旧 Lettuce/RedisTemplate 与手写 Lua 限流，复用成熟能力。readiness
  只探测数据库和 Redis，不声明 S3 就绪。

## 引用与契约

文档归属、标签和附件引用均来自可信会话或经过归属验证的公开 API，客户端自报 owner、桶或对象键不能成为授权依据。关联 SQL 再次限定
owner/active，并以复合外键保护跨资源归属；标签删除清关联、附件解绑不删字节，正文历史不会暗中恢复旧关系集合。

机器契约为[静态 OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml)，专题从[公开契约](../contracts.md)
进入。引用代码使用当前功能包路径；历史计划、旧镜像名称和旧测试数字只保留其原始时点，不代表当前源码、运行依赖或本次验收。

## 后果与验证

增加 V3 回收站、V4 标签、V5 附件元数据与 V6 文档附件关系迁移，不重写已应用基线。附件与数据库不是分布式事务，结果不明可能留下孤立对象；本批没有自动
GC、公共分享、Range 缓存、永久删除或生产保留期方案。

快速回归按业务功能使用 Mockito 隔离外部存储。真实验收由 BackendTestSupport 创建专用
PostgreSQL/Redis/SeaweedFS，BackendHttpIT、KnowledgeLifecycleIT 和正式镜像启动用例覆盖 HTTP、SQL、字节、归属、并发与回滚。执行入口为
`./mvnw verify -Pintegration`，本次结果由[实施记录](../plans/2026-11-07-knowledge-completion-batch.md)记录，不在 ADR
中预写通过数量。

## 替代关系

本决定扩展 ADR 0007 的五模块为六模块，其 common/JSON 与 core 边界继续有效；ADR 0006 的初始链路取舍保留。旧计划中的 MinIO 和
RedisTemplate/Lua 描述属于历史实现，当前依赖与运行方式以本 ADR、源码及[开发指南](../development.md)为准。
