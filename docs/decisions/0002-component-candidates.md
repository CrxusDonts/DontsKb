# 0002 业务组件和基础工具候选

- 状态：proposed；AgentScope Java 2 的框架方向已由用户明确选定
- 日期：2026-11-07

> 当前执行范围由 [ADR 0005](0005-knowledge-first-fresh-start.md) 更新：知识库优先、无需旧协议或旧库兼容，Agent
> 延后。下文保留此前候选背景，其中旧协议保留和旧库接管不再作为要求。

## 背景与候选

后端需要减少 CRUD、认证和通用工具样板代码，并承接现有业务语义。讨论过原生 MyBatis 与 MyBatis-Plus、Spring Security 与
Sa-Token，以及现有 Pi 与 Java Agent 框架的边界。

## 当前方向

- 持久层优先 MyBatis-Plus；复杂 SQL、事务、版本控制和幂等仍按业务契约实现。
- 认证优先评估 Sa-Token；保留 Bearer JWT、opaque 刷新凭据和工作区授权语义。
- AI 使用 AgentScope Java 2；Harness、Provider、存储与任务恢复的具体集成方式后续讨论。
- 通用库以 JDK、Apache Commons、Guava 为主要入口；缓存等专用能力按需选成熟组件。
- Flyway 已用于测试设施；是否及如何接管旧库的生产迁移另立 ADR。

## 验证与代价

候选正式版本与官方资料见[依赖指南](../dependencies.md)。版本已核对 Maven Central
产物，但尚未验证所有候选框架组合运行。接入时需要实际启动、类路径冲突、认证语义、并发和恢复测试。

Sa-Token 会话若使用 Redis，会增加运维依赖；AgentScope 存储不能直接假定与旧 Pi 数据兼容；Commons/Guava 的使用需避免与 JDK
和彼此重复。以上事项由下一轮架构讨论落实。
