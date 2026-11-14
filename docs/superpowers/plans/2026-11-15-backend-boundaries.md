# 后端职责与目录整理实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 落实后端评审的四项建议，缩小职责边界，保持现有公开行为和事务语义。

**Architecture:** 保留八个 Maven 业务模块。沙箱按适配、会话和文件职责归组；任务存储拆能力接口；博客按用例拆服务；附件持久化按功能分包。

**Tech Stack:** Java 25、Spring Boot、MyBatis、ArchUnit、JUnit、仓库 Maven Wrapper。

**Spec:** 本文“范围与验收”落实本次已获用户授权的后端架构评审建议。

## 范围与验收

- 保留业务模块和公开 HTTP/OpenAPI；不改变数据库结构、响应内容、幂等键、修订比较或对象键。
- 沙箱不再在同一包混放所有 SDK、会话和工作区文件实现；共享契约和装配方向清晰，不能用循环包依赖替代原平铺。
- TaskStore 的具体能力由小接口声明；生产调用者按所需能力依赖；关键执行记录方法不再有空默认实现。可保留组合入口以避免拆散事务适配器。
- 博客站点管理、草稿、准备/预览、发布/撤回、公开读取和媒体授权有明确用例归属。写事务仍覆盖原完整用例，保留 owner 锁、CAS 和回执。
- 附件持久化按元数据、直传、上传请求、临时对象分包，保留映射器扫描和 SQL 行为。
- 不机械拆 DTO/节点模型族；不引入新依赖、Maven 模块或外部服务调用。

## Global Constraints

- 当前工作区基线 `07a3670`，分支 `codex/agent-e2b-rendering`；开始时干净。
- 复用当前合适的功能分支检出，保留所有本地资源。只改后端仓库。
- 生产环境、日常服务、凭据、数据库和容器不在修改范围。
- 保留租约、fencing、执行预算、不可变字节和历史一致性。
- 不自动提交、推送、合并或部署本轮新改动；上轮“全部提交”已完成。
- 代理不运行 Maven、不提交或派遣子代理；控制器统一格式化受影响 Java 文件并运行检查。
- 沙箱代理与任务接口代理的重叠文件由控制器整合：沙箱代理只报告这些文件的导入替换。

## Review Focus

1. Spring 代理外部调用能否继续覆盖原写事务，不能依赖同类自调用补事务。
2. 沙箱懒启动、关闭、失败锁存、检查点和唯一 SDK 入口保持。
3. Mapper 扫描和组件装配在包移动后仍能发现真实适配器。
4. 任务执行记录接口漏实现时编译必须失败；生产记录仍写入原围栏。
5. 博客所有者隔离、发布/撤回幂等、媒体授权和预览期限保持。

## Task 1: 沙箱功能包

**Files:** `agent/.../infrastructure/sandbox/**`、引用这些类型的调用点与测试导入。

**Interfaces:** 公开方法签名保持；新包以真实 SDK/会话/文件职责划分，不创建只为转发的服务。

- [x] 检查包内依赖和 package-private 协作，确定无循环的共享契约与实现归属。
- [x] 移动文件并调整导入、装配和原有测试；重叠 TaskStore/MybatisTaskStore 与 TaskStore 代理修改的测试只报告导入清单。
- [x] 控制器运行沙箱相关测试与 `SandboxRuntimeArchitectureTest`，检查懒启动/恢复/关闭语义。
- [x] 复核差异只涉及结构及必要访问性，记录新依赖方向。

## Task 2: 任务存储能力接口

**Files:** `agent/.../application/task/port/TaskStore.java`、新功能端口、调用者、`MybatisTaskStore` 与相关测试夹具。

**Interfaces:** 按会话读取、任务命令、执行/租约、材料、执行历史职责抽取端口，生产适配仍保持一个事务一致实现。

- [x] 按实际调用点确定能力分组，避免只是把大接口声明搬入父接口。
- [x] 移除执行记录空默认实现；确定性测试夹具显式实现所用能力。
- [x] 收窄真实生产消费者的依赖类型，保持所有操作语义与调用次序。
- [x] 控制器运行 Agent 测试、架构检查与类型编译。

## Task 3: 博客应用用例

**Files:** `blog/**` 与 backend-app 内引用 PublishingService 的调用点/测试；不修改共享架构测试。

**Interfaces:** 按站点、草稿、准备/预览、发布、公开读取和媒体访问拆用例服务；接口层直接依赖所属用例，可保留确有意义的编排入口。

- [x] 列出原方法、事务属性、辅助方法和共享规则归属。
- [x] 提取用例和必要规则，更新控制器/测试，保留所有事务、锁和校验顺序。
- [x] 控制器运行博客功能测试和真实 Spring 组件装配检查。
- [x] 复核无一层纯转发外壳或重复媒体鉴权逻辑。

## Task 4: 附件持久化功能包与最终集成

**Files:** `asset/.../infrastructure/persistence/**`、相关导入；`docs/architecture.md` 和必要架构检查。

**Interfaces:** metadata/directupload/uploadrequest/ephemeral 四组，SQL 与 Repository 签名保持。

- [x] 移动四组 Row、Mapper 和 MyBatis 实现并修正所有引用。
- [x] 整合代理交接的跨范围导入与更新架构文档。
- [x] 对受影响 Java 运行限定格式修复；运行 `./mvnw -q verify`、工具测试、文档检查及 `git diff --check`。
- [x] 派独立代理只读复核，修复实际发现并按影响复验。
- [x] 交付实际完成项、验证结果与未覆盖边界。
