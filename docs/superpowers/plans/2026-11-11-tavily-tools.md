# Tavily 工具接入实施计划

> 执行：按 superpowers:executing-plans 在当前已授权工作区连续实现，使用 TDD；不提交、推送或部署，不覆盖并行模型适配工作和环境文件。

**Goal:** Java Agent 支持 Tavily Search、Extract、Crawl、异步 Research，并能把实际结果作为持久化材料引用。

**Architecture:** 增加应用层 Tavily 端口/研究用例、固定端点的基础设施 HTTP 适配和 AgentScope Toolkit。Search/Extract/Crawl 为有界同步工具；Research 拆为提交和查询，PG 保存本人任务/目标修订范围的唯一作业、请求指纹与状态。不得仅因模型停止就完成未结束的研究。

**Tech Stack:** Java25、既有 Spring MVC/MyBatis/Flyway、JDK HttpClient、AgentScope2.0.4、统一 Jackson3 JsonUtils；不加供应商 SDK 或 HTTP 服务端接口。

**Spec:** 用户要求四种 Tavily 能力，密钥置于后端 Agent 环境文件。官方协议：https://docs.tavily.com/documentation/api-reference/endpoint/search 、同目录 extract/crawl/research/research-get。

## 固定边界

- 密钥使用 BACKEND_AGENT_TAVILY_API_KEY；默认可用性由显式 enabled 与非空密钥共同决定。既有主 Agent 开关保持关闭；本地 DEV 预览沿现有流程。
- 只调用 https://api.tavily.com，不接受模型指定端点或凭据；关闭重定向、隐式重试与代理。并发4、单请求最多60秒、响应最多512KiB，取消关闭真实请求。
- Search basic，最多5结果；Extract basic，最多3个公开HTTP(S) URL；Crawl basic，深度1、分支5、最多5页、禁止外域。Research mini/short，一个任务目标修订最多一个研究作业，非流式提交。
- 预留工具预算/验证会话及fencing后派发，完成后再次核验。原始错误/密钥不返回给模型、浏览器或日志。外部内容是数据，不能扩大工具权限。
- Research 先持久化提交意图，未知派发结果不自动重试；仅按本人当前任务/修订已绑定的ID查询。恢复/并发幂等，旧目标和其他owner不能查询。未知或进行中作业不能完成任务，可沿已有继续流程恢复。
- 结果保留链接与限制标记，通过现有材料服务保存PG/S3及正式引用；单份不超过64KiB，不扩张产品正文或附件权限。
- HTTP契约不改；数据库只加V36增量迁移，不改既有迁移。DB验证使用独立临时资源与显式TEST_DATABASE_URL，不在日常库跑测试。

## Tasks

- [x] 1. 工具目录红测；输入/URL/配置和真实HTTP适配红→绿，覆盖五个API请求、凭据位置、重定向、超大响应、状态错误、超时与取消。
- [x] 2. Research状态机/存储红→绿：唯一指纹、并发、owner/任务/修订隔离、派发前拒绝与派发后unknown、重放和恢复。V36与实际PG适配验证。
- [x] 3. Toolkit、ACL、预算、材料与Harness红→绿：未配置不装配、配置后五工具可用、预留失败不派发、失租/取消丢弃结果、研究未结束阻止完成；保留原正式写入ASK。
- [x] 4. 客户端中文动作名称与现有材料交互测试，不引入页面/新视觉系统；运行后端回归、客户端类型/定向测试、文档检查。使用已授权本地密钥做受控真实四接口验证，清楚标记外部服务失败边界。
- [x] 5. 独立最终评审及一轮重要问题修复；记录实际命令、红绿日志、截图（若UI变化需要）、配置方式和已验证边界。保留证据与未提交工作。

## Ledger

- 用户直接要求在既有Java Agent里实现，不重新设计Agent平台、不启用托管web_search。现有MCP为通用外接服务路径；本切片采用固定Tavily应用工具，不伪装成MCP已验收。
- 本轮仅添加4类Tavily API的受控子集，不提供Map、文件上传、任意crawl参数或主动后台自动化。Research的远端作业不等同于本地任务完成。
- 已安全检查：agent-model.env已有BACKEND_AGENT_TAVILY_API_KEY；不读取到公开输出、不改写文件。并行修改已记录起始diff与哈希。

- 进度：目录红测（1失败）、输入/HTTP接口红测（缺少新能力类）、研究状态红测与lease后提交回执丢失红测已保存。修复后Tavily全套与UnifiedHarness合计33测试通过；客户端动作/阻塞文案33测试通过。后续真实PG、真实Tavily与最终评审已完成；全回归有独立基线失败，详见后续记录。
- 格式化参数spotlessFiles使用匹配绝对路径的正则；此前glob未选中文件，已改为 .*/tavily/.*[.]java，仅触碰本切片新类。并行模型适配文件未格式化。

- Task 1–3: complete — 最终Agent 33类101项通过（Tavily确定性30项），V1–V36实际PG迁移与3项存储测试通过；真实HTTP取消、Research派发分类与完成门禁均验证。
- Task 4: complete with reported validation limits — Web全量1372项、类型检查和Biome通过；真实Tavily四API最终实测通过。完整后端回归剩原有ReasoningTextTranslator:28规范失败；隔离HTTP/SSE的21项检查通过，浏览器停在既有kind=auto断言（实际agent），未称全绿。
- Task 5: complete — fresh独立评审无Critical/Important，当前本地预览已重启并验证JAR与实际Tavily环境。细节、命令与证据见[验证报告](../../verification/2026-11-11-tavily-tools.md)。不提交、不推送、不部署，保留证据。
- Final: minor (deferred): 异常供应商返回大量无效来源可重复limitations至材料硬上限以上，被现有64KiB校验拒绝；后续去重并补大数组测试，不超限落库。
- Final: Ruling: 评审未判断的并行模型违规与旧浏览器kind断言保留并报告 — 本次没有修改其语义且保留原工作；代价是整仓回归和完整浏览器验收不能报全绿。
- Final: Ruling: 自动轮询、远端取消、跨凭据恢复和真实模型联合验收不扩为本次功能 — 保持已限定的手动继续/同凭据查询范围，准确记录验证边界；代价是需要用户稍后继续研究，远端已接收作业可能继续计费。
