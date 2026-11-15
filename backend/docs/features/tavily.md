# Tavily 联网工具

数据库编号说明：本文旧 Vxx 是历史切片编号，现已并入 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)。当前 V1 只用于全新空库，后续从 V2 起增量追加；历史编号和验收引用不表示当前基线已重跑。

[文档导航](../README.md) · [Agent运行](../agent-runtime.md) · [测试](../testing.md)

Java Agent直接接入Tavily官方HTTP API，提供Search、Extract、Crawl和异步Research。它们是受控应用函数工具，不需要MCP，不启用模型供应商的托管web_search。工具返回是外部数据，不能改变权限或触发正式业务写入。

## 配置

Key只在页面输入和后端请求内存短暂持有，不放入浏览器持久存储、URL、Git或日志。

在「设置 → 连接与授权 → Tavily」保存API Key并启用；按账号隔离，使用后端独立部署主密钥加密，密码框不预填。具体保存、版本绑定、停用与恢复边界见[工具服务设置](tool-service-settings.md)。部署环境不再提供Tavily业务Key。

普通启动器不再从agent-model.env注入工具业务Key；显式真实验收使用独立TEST_TAVILY_API_KEY，详见[服务设置](tool-service-settings.md)。任务仍受现有鉴权和预算约束。

未配置/关闭时不向模型提供这五个工具。服务端固定访问https://api.tavily.com；模型不能指定端点、API密钥、代理、文件或请求头。

## 实际工具子集

| 工具 | 输入与硬边界 | 结果 |
| --- | --- | --- |
| tavily_search | query最多400码点；maxResults为1..5，缺省5；可选timeRange为day/week/month/year；basic/general，关闭auto_parameters与自动答案 | 摘要、来源URL、限制 |
| tavily_extract | urls为1..3个公开HTTP(S) URL，每个最多2048字符；不接收query；basic/markdown、timeout20秒 | 完整提取正文、来源与部分失败标记 |
| tavily_crawl | url；可选instructions最多500码点；limit为1..5，缺省3；固定深度1、分支5、不跨域、basic、timeout45秒 | 实际站内页面 |
| tavily_research | input最多3000码点；固定mini/short/非流式；每任务目标修订最多一笔研究 | 本地researchId和状态，不是完成报告 |
| tavily_research_result | 原工具返回的本地researchId | 按绑定的原始供应商ID查询；完成后保存实际报告 |

这是有界子集，不代表全部Tavily参数开放。不提供Map、Research文件上传、自定义模型或主动自动化。URL拒绝明显的本机/私网字面量、内部主机名、userinfo与常见凭据参数；应用只连接固定Tavily端点，不在本机直接抓取用户URL。

官方协议：[Search](https://docs.tavily.com/documentation/api-reference/endpoint/search)、[Extract](https://docs.tavily.com/documentation/api-reference/endpoint/extract)、[Crawl](https://docs.tavily.com/documentation/api-reference/endpoint/crawl)、[创建Research](https://docs.tavily.com/documentation/api-reference/endpoint/research)、[查询Research](https://docs.tavily.com/documentation/api-reference/endpoint/research-get)。

## 授权、预算与取消

沿用TaskExecutionMiddleware的固定ACL与工具预算预留，再在实际派发前校验可信会话和租约；返回后重新核对，失租结果不能发布为当前任务证据。HTTP不占用Servlet线程，使用JDK虚拟线程，最多4个并发请求，不另建无界等待队列。单请求最多60秒，原始响应最多512KiB；关闭代理、Cookie、重定向，不做应用级自动重试。

本地预算限制调用数、并发、时长和字节，不等于Tavily账单额度。固定basic与mini以限制可选模式，实际credits如供应商返回则保存在材料中。远端已接受的Research不因本地停止而撤销，本切片没有供应商作业取消接口；取消会中止当前本地HTTP等待，不能宣称退回已产生的费用。

## 幂等、隔离与恢复

V36新增agent_tavily_research，保存本地ID、owner/task/goalRevision、输入指纹、凭据版本摘要、状态及已确认的远端ID。唯一键(task_id,goal_revision)阻止并发双提交，owner/task有组合外键。原始密钥与研究输入不写入该表。

先提交PREPARED意图，再进行HTTP，不把网络调用放进JDBC事务。明确派发前拒绝或供应商4xx记FAILED；派发后失联或无效确认记UNKNOWN，不重发。崩溃遗留PREPARED也不能当作“从未提交”。收到真实ID后立即持久绑定，即使随后取消或失租也保留，不复活原任务。CAS阻止迟到执行者覆盖已完成报告。

查询只接受当前本人任务/目标修订下的本地ID，并核对凭据版本，不能用任意远端ID枚举共享账号的研究。恢复时查原请求，不创建新作业。未知且无远端ID时不能伪造核实成功，需要人工核对供应商后明确调整目标或新建任务。

研究未完成、失败或未知时，模型输出最终文本也不能使任务completed。产品显示对应阻塞原因；进行中作业可稍后用既有“继续任务”获取报告。没有定时任务或后台轮询自动化。

## 材料与引用

结果复用KnowledgeMaterials.external与现有PG/S3，具有材料ID、摘要和字节预算。模型用dontskb-material引用，Web沿原来源卡与查看器展示。Search保留最多3000 UTF-8字节的搜索摘要、最多5来源；Research报告仍最多16000字节及10来源，节选与部分失败显式标注limitations。Extract/Crawl清理控制字符后保留供应商返回的完整正文，不再做3000字节裁短。Extract仅接受urls，避免query把完整提取改成相关性分块；已读到正文时无需再用Crawl补同页。

网页正文保存走专用材料入口，单份最多1MiB，任务仍最多20份/1MiB；其他知识/连接材料仍最多64KiB。超过16KiB复用既有私有S3保存、SHA-256完整性校验及owner隔离。V3增量迁移只提高Tavily Extract/Crawl材料的数据库容量，V1不变；公开AgentMaterial.byteSize上限与生成客户端同步。超出供应商512KiB响应或材料/任务预算时明确失败，不静默截断。

“完整提取正文”表示本地不裁短Tavily返回的raw_content，不代表供应商能获取所有动态、登录或受限页面；空正文、失败来源和搜索摘要不能冒充全文。

## 验证

```bash
# 无密钥的确定性权限、状态、框架与真实回环HTTP故障测试
./mvnw -q -pl agent -am -Dspotless.check.skip=true \
  -Dtest='Tavily*Test,UnifiedHarnessTest' -Dsurefire.failIfNoSpecifiedTests=false test

# 创建本轮专用PostgreSQL，显式传TEST_DATABASE_URL，只清理自身资源
python3 scripts/test_tavily.py

# 显式调用真实Tavily；不使用日常数据库或真实模型
python3 scripts/test_tavily.py --live --agent-env agent-model.env
```

TavilyLiveTest默认跳过；真实接口必须单独启用，不把测试定义当作供应商验收。真实模型如何选择工具、物理设备/输入法/屏幕阅读器和生产发布仍需分别验收。本轮结果与限制见[验证记录](../verification/2026-11-11-tavily-tools.md)。

本轮全文、中文交互与减少往返的验证见[修复记录](../verification/2026-11-15-agent-web-reading.md)。
