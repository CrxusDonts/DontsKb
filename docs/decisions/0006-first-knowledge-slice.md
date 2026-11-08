# 0006 知识库首条后端链路的技术选择

- 状态：accepted（用户授权直接实施后采用，范围为当前基础链路）
- 日期：2026-11-07
- 关联：[ADR 0005](0005-knowledge-first-fresh-start.md)、[实施计划](../plans/2026-11-07-knowledge-first-slice.md)

## 选择

- 先建立 platform-core、identity、knowledge、backend-app 四个有实际代码的 Maven 模块；目录暂不移动，项目与包采用
  DontsBackend / com.donts.backend。
- 使用新账号归属模型，暂不建设多人工作区。账号只能通过本地维护入口初始化，HTTP 无注册接口。
- 采用成熟 BCrypt 摘要与 Sa-Token 不透明 Bearer 会话，12 小时有效期；官方 Redis 适配负责会话数据，应用重启后仍可读取。Redis
  持久性需由部署保障，不自动保证机器故障后恢复。
- 使用 MyBatis-Plus 普通 CRUD 与明确的 PostgreSQL JSONB/修订条件 SQL；Flyway 建立新表，文档和每次成功修订的历史同事务保存。
- 首版采用明确受限的新正文 JSON v1。段落、标题、文字、换行和四种样式形成最小契约，高级内容按新需求扩展；不建立旧格式适配器。
- 首次交付后端 API，不改旧前端，不宣称完成整套知识库产品。前端通过新契约后续接入。

## 验证与代价

快速功能测试使用 Mockito 替换外部边界，真实验收使用 Testcontainers PostgreSQL/Redis、独立 JAR 进程与正式 Dockerfile
镜像。验证修订冲突、真实回滚、归属、注销、登录限流及进程重启后的读取。

此模型简化了第一条链路；未来多人空间需要明确新模型和新接口演进，不能仅依靠新增 ownerId
过滤假装完成协作。当前历史每次保存一份快照，客户端高频自动保存接入前需评估合并、保留和容量策略。
