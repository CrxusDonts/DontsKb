# 2026-11-15 后端职责与目录整理

基线为 `07a3670`，实施范围见[计划](../superpowers/plans/2026-11-15-backend-boundaries.md)。三个 Terra 代理并行整理沙箱、任务存储端口和博客用例，控制器整理附件持久化并统一构建。独立代理分别复核三个范围，最后检查整合结果；运行时验证仍由实际构建与集成测试判定。

## 实现

- 沙箱新增 `infrastructure.sandbox.e2b`、`shared` 和 `workspace` 功能包。SDK/HTTP、配置与路径、归档与材料投影分别集中，按需会话、围栏、桥接和状态加密保留原协作。移动的实现方法体保持，`WorkspaceFiles` 的依赖收窄为冻结材料与围栏能力。
- TaskStore 按会话、任务命令、执行、材料、执行历史和围栏拆成六类基础能力。消费者使用所需能力或组合接口；TaskStore 作为单一 Mybatis 事务适配器的组合入口。执行记录不再提供空默认实现，已由生产实现支持的记录查询和执行材料接纳也不再用默认异常回退。
- 原 PublishingService 移除，站点、草稿、预览、发布/撤回和公开读取由对应服务负责。媒体清单与授权集中到 PublicationMedia，公共归属与状态校验由 PublishingAccess 复用。原事务、owner 锁、CAS、预览消费和回执次序保留，控制器直接调用用例服务。
- 附件持久化按 `metadata`、`directupload`、`uploadrequest` 和 `ephemeral` 归组。更新测试引用及 MyBatis 映射语句全限定名，SQL 和 Repository 协议保持。

没有新增 Maven 模块、依赖、数据库迁移或 HTTP/OpenAPI 变更。本轮未修改前端源码、日常服务或生产环境，也未提交、推送、合并或部署。

## 整合中发现并修复的问题

1. 附件包移动后，上传请求 Mapper 需要显式导入临时对象 Row，已补齐并通过附件模块测试。
2. 新博客文件存在字段间距格式问题。限定格式修复使用 `spotlessFiles` 正则，未格式化其他源码。
3. 执行中间件既需要预算/进度也需要执行记录，初稿只声明前者。新增明确的 TaskExecutionContext 能力组合，保持原调用路径。
4. 博客真实 JAR 初始化发现 TaskMaterialContext 无法注入。Java 的基础接口集合不等于组合接口的名义子类型；TaskManagementStore 已显式继承 TaskMaterialContext。新增 TaskCapabilityArchitectureTest 扫描生产消费者的实际字段类型，先复现缺失能力，再验证修复。

前三轮静态复核未发现后两处接缝问题，不能据此代替编译和真实启动证据。

## 当前验证

| 检查 | 实际结果 |
| --- | --- |
| `./mvnw -q -pl asset -am test` | 通过 |
| `TaskCapabilityArchitectureTest` 红绿 | 修复前精确报告 KnowledgeMaterials 缺 TaskMaterialContext；修复后通过 |
| `-Pintegration`，选择 PublishingIT / PublishingTagsIT | 5 项通过，0 失败、错误或跳过；使用本次 Testcontainers PostgreSQL、Redis 和 S3 |
| 最终全量 `./mvnw -q verify` | 910 项，0 失败、0 错误，33 项环境门控跳过；只统计本次生成报告 |
| ManagedAssetPersistenceTest / AssetSafetyPersistenceTest 专用数据库入口 | 2 + 8 项通过，0 失败、错误或跳过；实际专用 PostgreSQL / Redis / S3，运行标识 `9b59c0b7db53` / `8a5e3b7b9667` |
| 文档本地链接与 `git diff --check` | 165 篇 Markdown，0 断链；差异检查通过 |

外部 E2B、真实模型、浏览器和生产环境本次未重跑。沙箱生命周期由现有确定性测试和原方法体比对覆盖，不能冒充远端执行验收。

## 本地历史快照误扫

沙箱导入脚本误遍历了被忽略的 `.local` 历史源码快照。已停止该目录写入，并独立核对 88 个候选：87 个文件与既有 SHA-256 清单一致。

剩余文件为 `.local/agentscope-usage-audit-20261114/task-4-before/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/sandbox/SandboxExecution.java`。其结构符合正反脚本的预期，但没有已确认的事故前专用哈希或精确原本，不能证明逐字恢复；没有猜测性覆盖。精确脚本、候选清单和复核依据保留在本轮忽略的 SDD 记录中。该限制不涉及当前源码和提交基线，但必须随本次交付说明。
