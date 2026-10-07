# 架构评审整改 Implementation Plan

> **For agentic workers:** 使用 superpowers:subagent-driven-development 逐项实现、任务复核和最终整体复核。

**Goal:** 修复架构评审 R01–R13，收束导致这些缺陷的操作身份、草稿所有权、任务验收与附件生命周期边界。

**Architecture:** 保留模块化单体、唯一正文写入、Pi Durable 和版本化内容；失败恢复围绕稳定身份和持久事实。网络 I/O 位于短数据库事务之外。列表和公开聚合采用有界读取。

**Tech Stack:** TypeScript、React、Dexie、Nest、Drizzle/PostgreSQL、Pi Durable、Astro、Vitest、Playwright。

**Spec:** [用户已确认的架构评审](../../reviews/2026-10-07-architecture-review.md)。用户“都搞吧”批准其中整改建议。

## Global Constraints

- 保留无关修改；只修改本任务文件，不提交、不推送、不部署。
- 严格遵循根 AGENTS.md；不修改 .env、不输出凭据、不读写日常数据库。
- 不删除历史正文、草稿、checkpoint 数据和已应用迁移。新增数据库结构使用增量迁移。
- 保留正文版本与未来草稿保护、私有媒体归属、不可变字节、workspace 写锁、CAS、事务内历史/投影/回执。
- HTTP 契约变更后生成 OpenAPI；不手改生成类型。应用使用公开边界。
- 先建立真实行为回归并观察失败，再实现。按风险运行相关测试、类型检查；集成仅显式专用 TEST_DATABASE_URL。
- 保存/离开行为要有真实浏览器 IndexedDB 证据；不得声称物理输入法验收。
- 不另建通用操作框架或第二套模型循环；复用已有生命周期和领域契约。
- 实现任务顺序执行；实现者不派遣子代理。报告保留执行命令、结果、未验证部分。

## Review Focus

异常重试与重挂载、并发标签页、回执落盘失败、Run/Task 一致性、complete/cleanup 竞态、历史数据升级、分页完整性、生成客户端和公开媒体撤回语义。

### Task 1: 编辑会话草稿与可恢复页面创建（R01、R05）

**Files:** apps/web/src/features/documents/{draft-store,save-controller,use-document-editing-session,use-create-page}.ts、相关单元/浏览器测试、架构/开发文档；可在 documents 内提取职责明确的 helper。

**Interfaces:** 草稿按编辑会话保留独立快照；恢复可发现多个会话，保存确认只清理对应快照。现存单槽草稿与未知未来版本无损保留。当前会话内容用于冲突副本。创建请求冻结 operationId 与全部输入，已确认回执和后续导航/清理分别重试。

- [ ] 回归覆盖两会话离线同文档互不覆盖、保存只清理自己、重开恢复与未来版本。
- [ ] 回归覆盖 autosave rebase false/error 使保护失效，retryDraftStorage 能重新持久化。
- [ ] 回归覆盖新建/副本响应丢失、导航失败、草稿清理失败无重复页面。
- [ ] 实现必要存储升级与职责提取，保留明确恢复入口和诚实状态。
- [ ] 运行受影响测试和 Web 类型检查；新增真实两标签页 IndexedDB 浏览器用例并执行。
- [ ] 更新受影响文档，报告细节与限制。

### Task 2: Agent 操作恢复、统一验收与运行边界（R02、R03、R04、R12、R13）

**Files:** apps/api/src/modules/agent/{application,infrastructure,interfaces}、apps/web/src/features/agent、相关测试、docs/agent-runtime.md 和 docs/testing-and-environments.md。

**Interfaces:** 审批 intent 保持稳定 operationId/digest/action，刷新/重挂载也可核实。Task 完成只有一个权威判定，同时使用完整验收、当前目标版本、最终交付和必要回执；Run 终态事务同步 Task。SSE snapshot 游标与尚未落最终消息的活跃文本一致，历史不能进入 live 尾部。

- [ ] 建立上述失败路径回归；审批需涵盖真实前端身份与后端绑定规则。
- [ ] Run 租约丢失设 blocked、撤销设 cancelled，排队撤销和无 proposal 也一致；手动继续创建新 Run，不引入自动宿主接管产品语义。
- [ ] 删除无消费者 checkpoint 抽象、实现和运行字段；保留历史表/数据，调整旧测试。
- [ ] Pi 日志打开增加有界观测（提交数、字节数、耗时）；不在未设计情况下压缩历史。文档诚实标明日志增长与应用手动续跑边界。
- [ ] 运行 Agent API/Web 测试、类型检查；公开 DTO 变更生成 OpenAPI；有环境则跑对应专用 DB 集成。

### Task 3: 可恢复附件生命周期与短事务（R06、R07）

**Files:** apps/api/src/modules/assets、db/schema.ts、新增增量迁移、清理脚本、相关单元/集成测试、docs/assets-api.md 和 docs/operations.md。

**Interfaces:** multipart 与直传均先持久 pending，再写/验证对象，最后激活。领取持久租约/状态在短事务内，HEAD/GET/PUT/DELETE 在事务外，最终 CAS 检查所有权。清理和完成互斥、签名过期宽限和 immutable ETag 校验保留。

- [ ] 回归覆盖写对象后数据库失败/宿主中断仍可枚举清理、即时补偿失败可再次回收。
- [ ] 回归覆盖慢对象请求不占事务、过期租约恢复、complete/cleanup 竞态、重复完成与隔离归属。
- [ ] 实现端口和仓库、必要迁移；每批清理有界且不对未过期活动写入误删。
- [ ] 运行 assets 测试/API 类型检查、迁移/集成；同步操作文档。

### Task 4: 读取投影与显式历史迁移（R09、R10）

**Files:** knowledge/infrastructure/drizzle-document-link-repository.ts、search/infrastructure、迁移/部署前置入口及相关测试、架构/运维文档。

**Interfaces:** 引用关系保留全部 occurrences 与目标块，正文按唯一来源读取或复用已有块投影。hostname 回填通过显式可恢复升级任务完成并验证，不在用户搜索热路径排空；升级阶段不得静默漏匹配。

- [ ] 回归覆盖多处引用摘录正确且正文读取不随 occurrence 次数放大。
- [ ] 回归覆盖历史 hostname 数据升级、无效 URL、重复运行、搜索不触发回填与升级完整性检查。
- [ ] 接入现有迁移交付边界；不重写已应用迁移；保留内容/历史不变。
- [ ] 运行 knowledge/search 测试/API 类型和相关工具测试、专用 DB 升级回归。

### Task 5: 博客完整管理分页与有界公开聚合（R08、R11）

**Files:** apps/api/src/modules/publishing、apps/web/src/features/blog、apps/blog/src/lib/api.ts 与 archive/RSS/sitemap 入口、相关测试和 docs/personal-blog.md。

**Interfaces:** 管理端公开分页契约，能访问超过 1000 篇且完整标签计数；来源已删除文章仍可撤回。归档分页，RSS 限近期，sitemap 分页索引或有界专用批量页；总请求预算明确。HTTP 类型使用生成契约，blog-content 留纯投影。no-store 和撤回当前版本检查保留。

- [ ] 回归覆盖超过 1000 篇管理/标签/撤回、稳定分页边界。
- [ ] 回归覆盖聚合请求数上界、整体 timeout、公开读取错误映射、发布/撤回途中不重复遗漏的分页策略。
- [ ] 实现 API/Web/Blog 及生成类型，保持安静的现有 UI 模式。
- [ ] 运行 publishing/Web/Blog 测试与类型/构建；执行博客浏览器 acceptance。

### Task 6: 跨包验收与整体验证

**Files:** 本次涉及代码、文档、测试；新增 docs/reviews/2026-10-07-architecture-remediation.md 记录逐项结果。

- [ ] 独立整体复核，检查所有 R01–R13 和任务间共享接口；修复确定缺陷。
- [ ] 按跨包影响运行 lint/format/deprecations、单元/HTTP、类型、构建、artifact/tooling 和必要隔离 DB/browser 验证。
- [ ] 检查差异、文档路径链接和 git diff --check。
- [ ] 留存逐项实现/验证证据，说明 DB/浏览器/模型/生产边界；不把历史绿灯当成本次执行。
