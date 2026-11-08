# Agent 分包、职责与可读性整理计划

> **For agentic workers:** 使用 superpowers:subagent-driven-development 执行独立目录任务；主 Agent
> 负责统一迁移、集成与验证。沿用已确认的编码规范，不引入新产品设计。

**Goal:** 新增 Agent 模块遵守既有功能分包、完整职责、显式类型和中文字段/流程注释约定。

**Architecture:** 保留 application/domain/infrastructure/interfaces
分层，在层内按实际功能分包。框架执行、产品完成判定和权威持久化继续分离；只抽取有完整职责的协作者，不新增通用基类或逐步转发对象。

**Tech Stack:** 现有 Java 25、Spring MVC、AgentScope Java 2.0.4、MyBatis、PostgreSQL、统一 JsonUtils；不新增依赖。

**Spec:** [编码规范](../../coding-conventions.md)、[Agent 当前边界](../../agent-runtime.md)。

## 全局约束

- 保留全部未提交修改，先协调另一个聊天的审批、未知结果和大正文完成修复，源码释放后再统一移动。
- 保持 HTTP JSON、SQL/迁移、任务/审批状态编码、幂等键、目标修订、预算、会话归属、fencing 和事务边界。
- 真实模型、外部 MCP 与生产能力开关不在本轮范围；不提交、推送或部署。
- Agent 不机械套用领域聚合；领域纯规则按 model/service 组织，基础设施适配按实际变化点拆分。

## 目录与职责

| 层                         | 实际功能                                                                                  |
|----------------------------|-------------------------------------------------------------------------------------------|
| application                | task、conversation、material、approval、capture、mcp、memory、model；DTO/port 归所属功能  |
| domain                     | task、mcp、memory；纯模型与策略分别放 model/service                                       |
| infrastructure.engine      | 执行装配，以及 model、checkpoint、completion、research、contentedit、capture、mcp、memory |
| infrastructure.persistence | task、conversation、material、approval、capture、mcp、memory、model                       |
| infrastructure.execution   | task、externalaction 两类后台生命周期                                                     |
| infrastructure.mcp         | 连接协调，以及 transport、credential                                                      |
| interfaces.http            | conversation、approval、capture、mcp、memory；请求 DTO 随功能归属                         |

## 检查重点

1. 任务提交先做精确幂等回放，再检查模型和冻结材料，重复请求不产生外部读取或新材料。
2. 外部动作发送前失败与发送后结果未知继续分开；确认/取消不能抹掉既成回执。
3. 完成复核继续复用计费模型与原任务预算，完整保留已批准变更的证据限制和最多一次补交。
4. 材料先获得持久 ID，再以稳定键上传；校验字节/hash、代理对边界、连续阅读和失租拒绝。
5. 任务/审批写入和事件序号同事务回滚，提取事件追加职责不得异步或开启新事务。

## 实施任务

- [x] 协调并确认并行修复源码稳定，保留整理前源码及现有测试基线。
- [x] 一次性迁移包声明、显式导入和必要引用；不保留旧包兼容壳。
- [x] 提取完成复核与共享事件追加完整职责；任务编排保留直观主流程。
- [x] 清理生产代码 var、通配符、全限定引用与无大括号控制块；补齐字段/record 参数注释。
- [x] 为执行、审批、材料、持久化、MCP 传输和 SSE 添加解释真实顺序的阶段注释。
- [x] 运行现有功能组、架构门禁和专用 PostgreSQL/Redis/S3 的 Agent 验收，不按 getter 增加测试。
- [x] 同步运行文档与验证记录，检查本地链接和限定差异，不宣称无关并行改动已通过。

实际结果见[本轮验证记录](../../verification/2026-11-08-agent-code-organization.md)。
