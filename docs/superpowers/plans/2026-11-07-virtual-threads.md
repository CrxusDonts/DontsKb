# Virtual Threads Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline; one final read-only review. No commit, push or
> deployment.

**Goal:** HTTP请求与单任务网页预览轮询使用Java25虚拟线程，保留既有业务与安全边界。

**Architecture:** Spring
Boot官方配置启用Tomcat虚拟请求线程；CapturePreviewRunner使用一个命名虚拟线程按完成后间隔1秒循环。DNS/HTTP有界隔离池和绝对deadline定时器保留平台线程；不池化虚拟线程、不新增并发预览、不修改事务或资源限额。

**Tech Stack:** Java25、Spring Boot4.1.2、JUnit5、Mockito、现有Testcontainers。

**Spec:** [已确认并发规范](../../coding-conventions.md#84-并发与虚拟线程)

## Global Constraints

- 起点bfcb78f；保留上一轮AGENTS/开发规范/网页预览三个未提交文档修改。复用当前codex分支，不创建新工作树。
- 不改HTTP/JSON、SQL、租约、Hikari连接池10、抓取隔离池4/无队列、15秒deadline、30秒任务租约。
- 不盲目设置全局keep-alive：Web由嵌入Tomcat维持生命周期，账号初始化仍需自行关闭进程；使用正式JAR/容器验收两种启动方式。
- 不新增生产诊断端点，不自动提交。本次只调整有明确I/O等待的执行边界。

## Review Focus

- 后台异常后继续轮询，停止会请求中断，轮询观察到停止状态后不再启动下一轮；重复启动与停止安全。
- HTTP鉴权与事务仍在同一请求线程；真实CAS冲突和回滚不变。
- 平台隔离线程数量与超时取消保持原实现，不因虚拟线程放开DNS占用。
- 测试使用真实Tomcat证明处理线程为virtual，测试servlet不进入产物；Mock仅隔离轮询的服务边界。
- 维护/初始化命令正常退出，容器和应用关闭时只清理本次资源。

## Tasks

- [x]
    1. 新增CapturePreviewRunnerTest及VirtualThreadsConfigurationTest：先观察执行线程为平台线程的RED。
- [x]
    2. 以Thread.ofVirtual构造单个可停止轮询线程；启用spring.threads.virtual.enabled，运行聚焦测试GREEN。
- [x]
    3. 更新网页预览、开发指南、测试矩阵及本次验证记录，区分已启用HTTP/轮询与仍为平台线程的隔离/定时器。
- [x]
    4. verify全快速检查及相关真实IT、正式镜像与客户端验收；一次独立只读复核，修复本次问题后交付。

## Execution ledger

- Ruling: 用户已明确授权“合适的地方改为虚拟线程”；实施边界依据前述已确认规范，无需重新审批技术方案。
- Ruling: 保留单任务吞吐和1秒固定延迟，不把线程替换扩展成多任务消费者重设计；没有性能提升承诺。
- Pre-flight: HTTP属性只影响Boot管理执行器；现有手动DNS隔离与socket取消不受该属性自动替换。无需新依赖。

-
RED：CapturePreviewRunnerTest两个场景均在isVirtual断言失败；实际Tomcat探测返回false，VirtualThreadsConfigurationTest按预期失败。先遇到一次新测试格式门禁，格式化后重跑取得真实RED。

- Ruling: 虚拟请求线程使Tomcat工作线程池200上限失效，显式采用max-connections=200、accept-count=
  100约束连接/accept排队，Hikari10不变。连接上限包含空闲keep-alive连接；这是以原平台工作线程默认上限为参考的保守资源预算，不等同于请求并发信号量。
-
测试修正：默认WebApplicationContextRunner的MockServletContext被Boot识别为WAR而跳过嵌入Tomcat配置；改用Boot的无MockServletContext通用Web上下文，仍真实启动Tomcat。旧连接上限8192在期望200断言取得RED；早期格式、上下文与类型导入失败不记作业务RED。

- GREEN：聚焦两个测试类共3个场景通过；真实TomcatHTTP响应isVirtual=true，运行时连接上限200/accept-count100；轮询虚拟线程与生命周期测试通过。

- 只读复核：无阻断实现缺陷；已同步停止文档为非等待取消语义。Ruling:
  保持旧shutdownNow的在途任务收尾行为；不宣称stop返回与任务认领之间有原子化保证，不扩成关闭/认领协议重设计。

-
验证发现：首轮完整IT中KnowledgeLifecycleIT在alice初始化进程退出码1而失败；后续各组继续执行。原初始化日志使用固定用户名路径而被后续初始化覆盖，当前无法从原日志判定原因。按实际失败增加UUID日志文件名保留每次诊断；等待首轮完成后只定向复现失败组，不将重试当作原因已确认。

-
最终验证：363项快速测试、26项真实客户端验收通过；完整IT首轮17组62个场景通过，KnowledgeLifecycle初始化失败一次，独立重跑8场景通过，合计70个不同业务场景。首轮不是一次全绿；未知初始化退出原因未确认，已修复日志覆盖，未加自动重试。
- 交付：代码、规范、专题与验证记录完成；不提交、推送或部署。
