# 架构技术债整改记录

2026 年 10 月 7 日。对应[原始诊断](2026-10-07-architecture-review.md)，R01–R13 已在当前工作树实施，六个任务及最终整体复核通过。实际验证与复核结果见下表；后续本地提交、合并以 Git 记录为准，未执行生产部署。期间其他 actor 的 README/文档导航提交及 beui 规格不属于本轮整改。

## 结果与代码边界

路径相对仓库根目录；表中模块名对应 `apps/api/src/modules`，Web 功能对应 `apps/web/src/features`。

| 编号 | 当前结果 | 关键实现 |
| --- | --- | --- |
| R01 | IndexedDB v2 按 documentId/sessionId 保留独立草稿；失败使保护失效；确认仅清理匹配 draftRevision。恢复候选、副本输入和回执绑定同一来源。 | Web `documents/draft-store.ts`、`save-controller.ts`、`use-document-editing-session.ts` |
| R02 | 审批身份由 proposal/digest/action 稳定派生；公开已持久 decisionOperationId，刷新和重挂载可核实旧 intent。 | Web `agent/use-agent-conversation.ts`；`agent/application/agent-proposal-service.ts`、`agent-public-state.ts` |
| R03 | Run 结束与审批 settlement 共用 checkAgentTaskBoundary，完成必须满足当前目标、完整验收、交付和必要回执。waiting_confirmation 是允许的中间状态。 | `agent/application/agent-task-completion.ts` |
| R04 | 中断/撤销同步 Task；继续创建的新 Run 同事务更新 Task.runId，旧 Run 不能覆盖最新 Task。 | `agent/application/agent-service.ts`、`agent/infrastructure/agent-relational-state.ts` |
| R05 | PageCreation 冻结完整输入/operationId，先保存 sessionStorage intent；已有回执复用，导航和清理分别重试。账号作用域经公开认证边界取得。 | Web `documents/page-creation.ts`、`use-create-page.ts`、`use-document-editing-session.ts`、`auth/draft-account.ts` |
| R06 | multipart/local/S3 先登记 pending，再领取 claim、上传和原子激活；禁止未登记 fallback。 | `assets/application/asset-service.ts`、`assets/domain/asset-upload.ts` |
| R07 | 短事务领取和确认所有权，事务外 HEAD/GET/PUT/DELETE；terminal cleaning 永不激活，active 退休保留或补建精确登记。 | `assets/infrastructure/drizzle-asset-upload-repository.ts`、`drizzle-asset-cleanup-repository.ts` |
| R08 | 管理文章及标签采用服务器过滤/计数/keyset 分页，超过 1000 仍可找到并撤回；每批标签回执更新所有已载入页，发布候选等待成功权威查询。 | `publishing/infrastructure/drizzle-publishing-store.ts`；Web `blog/blog-settings-posts.tsx`、`blog-tag-manager.tsx`、`publish-dialog.tsx` |
| R09 | RR/read-only 事务先读引用关系，再按唯一来源读正文；保留每处出现、分组、块定位及摘录。 | `knowledge/infrastructure/drizzle-document-link-repository.ts` |
| R10 | hostname 回填退出搜索热路径，由显式可恢复升级完成；未验证时 readiness/相关搜索返回 503，不静默返回部分结果。 | `search/infrastructure/capture-source-hostname-projection.ts`、`postgres-search-adapter.ts`；`apps/api/scripts/backfill-capture-source-hostnames.ts` |
| R11 | 归档每页 20、RSS 最近 50、sitemap 根索引及 UUID 区间分片；每入口有界请求。BlogReader 使用生成契约并共享涵盖正文读取的 6 秒截止时间。 | `apps/blog/src/lib/api.ts`、`pages/archive.astro`、`rss.xml.ts`、`sitemap.xml.ts`；publishing public routes |
| R12 | snapshot 同事务返回 sequence 与未落最终消息的 active live；SSE 从权威游标继续，历史事件不追加到 live，过期 snapshot 不覆盖新文本。 | `agent/infrastructure/drizzle-agent-store.ts`；Web `agent/use-agent-conversation.ts` |
| R13 | 移除无消费者 checkpoint 抽象、运行实现和状态字段；后续用户明确授权，由 0024 增量迁移删除旧 checkpoint 两表及数据，已应用历史迁移保留。 | `agent/application/agent-store.ts`、`agent/domain/agent-state.ts`、`agent/infrastructure/drizzle-agent-store.ts` |

收尾另修复已确认的导航 React 告警：QueryCache 在另一个组件 render 中创建 query 会同步通知。`navigation/document-display-title.ts` 使用 TanStack `notifyManager.batchCalls` 调度订阅刷新；保留已有缓存预览、workspace 校验和不请求正文的行为。真实 React/QueryClient 挂载再 rerender 回归先观察到 `Cannot update ConnectedPageTree while rendering DocumentPageEntry`，修改后通过，并验证缓存更新、工作区隔离和移除恢复冷预览。

## 架构收束与升级

操作入口沿用现有冻结输入、稳定业务身份、回执核实契约，具体领域各自维护事务；编辑会话仍由 SaveController 串行保护本地草稿。Agent 业务完成只有一个权威判定，Run/Task 关联持久化，Pi Harness/Storage 保留原子提交与 fencing。附件通过持久 claim 和 terminal registration 把外部 I/O 移出锁事务。读取通过有界分页、唯一来源传输及显式投影升级控制成本。没有增加通用操作框架、第二套模型循环或后台恢复系统。

- `0022_asset_upload_claims.sql` 增量增加 claim/清理调度字段、约束和索引；兼容旧 pending/completed。active 退休在最终事务内更新 completed 登记或补建旧 multipart 登记，然后退休 asset 元数据。旧迁移不改写，未知提交不会以补偿删除破坏 active 字节。
- `0023_agent_task_latest_run.sql` 只修复历史 Task.run_id 到同 conversation/task 的最新 sequence Run；原请求、检查、结果、状态、时间以及 Run/message 历史保留。运行时 continuation 同事务更新关联。
- `db:migrate` 顺序为 SQL → `captures:upgrade-hostnames` → `links:rebuild`。升级每批 100、独立提交、可重跑，最后验证无积压；WHATWG hostname 与 invalid 空字符串 sentinel 规则保留。部署前必须停止旧 writer、完成显式升级，再启动新 API。listener/liveness 不因数据库不可达而无法启动；readiness 和相关搜索 fail closed。成功校验缓存依赖现代 writer 维持投影。
- OpenAPI 已按累计 HTTP 契约重新生成；Web 与 Blog 使用公开 API/生成类型。正文版本、未来草稿、workspace 写锁/CAS、事务内投影/历史/回执、私有媒体归属及不可变字节保持。

## 实际验证

专项结果有先后时点，不能相加视为同次完整运行。详细红绿与修复记录保留于 `.superpowers/sdd/2026-10-07-architecture-debt-clearing/` 各任务报告、差异快照和独立复核。

| 范围 | 已执行结果与证据边界 |
| --- | --- |
| Task 1 草稿/创建 | documents 173 通过；来源绑定修后 controller/UI 96 通过、Web check 通过。控制器在最终 Task1 源码 fresh Vite 上 Chromium IndexedDB/离开 11/11 通过；当时发现导航告警，后由 Task6 修复。 |
| Task 2 Agent | 初版 API Agent 186、Web 最终 hook 17、专用 PostgreSQL 48；继续 Run 修后 API Agent 193、store 15、类型/专项 lint 通过。独立复核通过。 |
| Task 3 附件 | 最终退休修后真实 PostgreSQL+MinIO 45、cleanup unit 5、API check 通过。原 API 900、build/artifact 5、backup 23 发生在该修复前，不冒充最终累计重跑。独立复核通过。 |
| Task 4 查询/升级 | 新专用空库 migrate → exports 3 → writer/backlink/search/旧 Agent 升级 29 通过；API 903、check、tooling 33、fresh build/artifact 5 通过；随后仅 fixture cleanup。独立复核通过。 |
| Task 5 博客 | 初版 API 907、Web 47、Blog 34、三包 check/build；专用库 publishing 5 连续两次通过。重要项修后 Web 49、HTTP 17、PG 2、check/Web build、focused browser 通过；最后浏览器测试等待修复后原 publishing wizard 与 tag lookup focused exit0。独立复核通过。 |
| Task 5 浏览器时点 | 原完整主脚本阅读/搜索/预览/归档/feed/sitemap/发布/settings 前段通过，但在标签焦点断言非零退出。修后相关标签/1005 分页/1000+5 批次、后页回执与候选 lookup 聚焦段 exit0；未声称同次完整主脚本全绿。 |
| Task 6 导航 | `corepack pnpm --filter @dontskb/web test tests/unit/features/navigation`：5 文件/17 通过；Web check、2 文件 Biome check、diff-check 通过。红灯 `/tmp/task6-red.log`，绿灯 `/tmp/task6-green.log`。 |
| 最终新空库累计验证 | 控制器在 `architecture_final_validation_20261007` 执行完整 db:migrate，SQL → hostname verified → links 0，exit0；随后根 integration `--no-file-parallelism`，42 文件/223 通过，含真实 S3 未跳过（17:48:56 开始，26.07s）。日志 `/tmp/architecture-final-migrate.log`、`/tmp/architecture-final-integration.log`。 |
| 最终根质量/单元/类型/构建/artifact/tooling | 根 lint 1236、format 1205 文件、deprecations 472 源文件、backup 23、tooling 78 通过。根 check 12 tasks 通过：check 新执行，1 缓存仅为 SDK build 依赖；force build 10 tasks/0 cache 通过（14.906s），artifact API 5+SDK 2 通过。根 diff-check 通过。 |
| 最终 unit 时点 | 根运行 10/11 tasks 成功，其中含 shared 0 tests 与 SDK build 依赖；9 个 Vitest 包共 2600 例，2599 通过/1 app 旧 expect 失败。仅补创建参数 UUID 契约后，17:56:46 定向 app.test 22/22 通过（`/tmp/task6-app-test.log`），当时其余源码/测试未变；不声称原根 unit 同次 exit0。 |
| 最终 fresh Vite 浏览器与告警 | 新 Vite 5198 + Chromium 草稿/离开 11/11 通过（23.8s），`/tmp/architecture-final-browser-approved.log`；对应 Vite 日志无 Cannot update/Warning/Error 匹配，服务已停。默认 sandbox 首次因 Chromium MachPort 权限拒绝尚未运行业务断言，经自动审核批准同隔离测试 escalation 后通过。 |
| 最终独立整体复核 | 初次整体复核无 Critical/Important；Minor M1 为回执后管理筛选/total 未刷新。已定向修复：当前分页随 posts 回执重读、较高 revision 覆盖保持；blog-settings 16/16、Web check、文件 Biome/diff-check 通过。定向独立复核确认 M1 ADDRESSED，无新增问题，Task6 最终 gate 通过。 |

末轮 M1 发生在累计构建和根套件之后，仅影响 Web 查询刷新，已执行对应组件 16/16、Web check 和文件检查；未重复全套或声称同次全绿。

隔离环境只使用明确专用 PostgreSQL/MinIO 与合成数据；未读写日常或生产库，未改 `.env`。累计 unit 有 260 条 act 测试 harness 提示、无跨 render 告警；另有既有 bundle size、UI 无输出及 NO_COLOR 提示，未扩大无关清理。有失败的夹具清理过程保留现场，新空库累计验证避免旧污染；不以缓存/历史报告代替当前执行。浏览器通过 HTTP fixture 和真实 Chromium/IndexedDB 验证，不宣称真实 API 双标签在线 CAS 或物理中文输入法验收。

## 保留的明确取舍

应用中断后由用户继续创建新 Run；没有自动接管同 Run 的应用入口。Pi 仍完整重放提交日志，只新增 commits/bytes/durationMs 观测，未设计压缩协议。当前 live 对应 Pi submission 后持久 text_delta/assistant_message 之间窗口，不扩展为逐 token streaming。

terminal cleaning 登记持续保留；成功 DELETE 后 24 小时再次可清理晚 PUT，需再次执行现有 CLI，没有新增自动调度或墓碑自动退休。CLI processed/failed 只描述本批尝试，不代表永久清除登记。

博客 live keyset 与 sitemap 独立当前快照不提供跨页全局一致性；标签每批最多 1000 且原子，跨批不是全局事务。旧分片超过预算明确 503。PageCreation 的 sessionStorage intent 覆盖刷新/重挂载，关闭标签页后的永久创建日志不在范围。hostname 正向缓存依赖停旧 writer 和正常写端维护，不检测运行中人为 SQL 引入缺失投影。

以上限制已写入相应专题文档。本轮未执行真实备份恢复或生产部署，不宣称生产技术债已经完成上线。

后续旧 checkpoint 表清理：用户明确授权后新增 `0024_remove_legacy_agent_checkpoints`，移除两张表的 schema 定义及现有测试中的旧表引用。临时带数据升级校验和现有空库 schema 校验均通过，API check、差异检查通过；新专用库完整 db:migrate 成功。临时升级夹具未纳入源码，日常/生产库未执行删除迁移。

本地 main 整合验证：整改提交 `521b9a00` 与 main 的博客条件缓存、草稿测试修正合并；草稿失败夹具按当前 list 读取接口适配后 72/72 通过。合并结果 API 911、Blog 41、API/Blog/Web check 通过，重新生成 OpenAPI 无额外差异，相关文件 Biome 与 diff-check 通过。此轮仅本地合并，未推送或部署。
