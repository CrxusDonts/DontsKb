# AGENTS.md

适用于整个 DontsKb 仓库；子目录规则按路径适用，用户当前要求优先。默认使用中文。

## 工作与完成边界

- 开始时检查 `git status --short` 和相关差异，保留无关修改、工作树与本地产物；不覆盖、重置或清理他人的工作。
- 在当前请求与已授权范围内完成实现、相关文档和必要验证，修复本次改动引起的失败后交付。已确认隔离的本地测试可直接运行、修复并重跑，无需逐步确认；受阻时说明具体环境缺项。
- 只有新的重大产品取舍、超出授权的数据删除/覆盖或生产变更、归属无法确定的资源需要用户决定。已有明确授权无需重复索取。
- 以当前代码、公开契约与专题文档核实行为。历史计划只提供背景，不继承其中的执行方式、批准、停止点或验收状态。

## 按任务查阅

无需每次通读文档；只在任务需要时进入对应专题，其他主题从[文档导航](docs/README.md)查找。

| 任务 | 入口 |
| --- | --- |
| 产品范围与体验取舍 | [产品共识](docs/product.md) |
| 初始化、环境、实现约定 | [开发指南](docs/development.md) |
| 模块职责、保存与编辑会话 | [架构](docs/architecture.md)、[保存与恢复](docs/document-save.md) |
| 正文格式、块操作与投影 | [内容契约](docs/content-contracts.md)、[变更 API](docs/content-changes-api.md) |
| 认证、附件访问与生命周期 | [认证](docs/operations.md#authentication-lifecycle)、[附件 API](docs/assets-api.md)、[媒体操作](docs/media-operations.md) |
| 内置助手与外部 CLI | [Agent 运行](docs/agent-runtime.md)、[CLI](docs/cli.md) |
| 新增或更新文档 | [写作、维护与样例验证](docs/documentation.md) |
| 测试选择与隔离环境 | [测试说明](docs/testing-and-environments.md) |
| 部署、备份、恢复与清理 | [运维手册](docs/operations.md) |

## 工程与数据底线

- 保持安静、内容优先的写作工作区；沿用现有模块、严格 TypeScript 和工作区包导入，不顺带重构或批量格式化。单生产源文件控制在 600 行以内（后端由 Checkstyle `FileLength` 守卫，Web/Flutter 由 `corepack pnpm check:file-length` / `scripts/check-file-length.mjs` 守卫），超限按单一职责内聚拆分；通用能力优先复用标准库与共享工具（后端复用 JDK 25、Spring、`commons-lang3`、`commons-io`、`guava`；Web 复用 `apps/web/src/ui/format-utils.ts`；Flutter 复用 `apps/flutter_client/lib/ui/core/kb_formatters.dart`），禁止重复造轮子。
- 本仓库维护完整产品；唯一业务后端为 backend/ 中的 Java 模块化单体，遵守 backend/AGENTS.md。Web 复用 Java 公开 API 与统一鉴权客户端，不恢复 Nest/Pi 或依赖后端内部实现。
- Java 公开 HTTP 契约以服务端 OpenAPI 为准；改动后运行 `corepack pnpm --filter @dontskb/api-client backend:generate --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"`，纳入镜像和类型差异，不手改生成文件；CLI schema 按 CLI 文档同步。
- 正文权威数据是版本化 Tiptap JSON。保留 blockId、baseRevision、事务内投影与不可变历史；Markdown 是交换格式。先持久化本地草稿再提交，服务器确认只能清理对应草稿，未来版本草稿原样保留。
- 数据库结构在已应用基线上只新增增量迁移，不重写已应用基线，不通过重建日常库验证改动（2026-12-06 V1 归并基线与切库边界见 `backend/AGENTS.md`）。数据库测试只使用显式专用 `TEST_DATABASE_URL`，不回退日常或生产连接。
- 业务认证使用 Java 的 opaque Bearer，不恢复 JWT/刷新请求或 Cookie 授权。Web 沿既有 origin 绑定的 opaque 会话存储，原生壳/CLI/扩展沿现有安全存储与独立命名空间；应用凭据不进入 URL、对象存储请求或日志。私有附件必须校验归属，原始字节不可变；认证 E2E 禁用 trace/HAR，使用凭据安全辅助。
- 不覆盖 `.env`、打印或提交真实凭据。不得擅自重启 Docker Desktop、删除容器/卷、用户附件或已有测试数据库。备份暂停所有写入和资源清理，联合保存数据库与附件；恢复只接受空目标，先恢复再迁移。

## 验证与交付

- 使用仓库固定的 `corepack pnpm` 与 Node >=22.22；命令及前提以 package.json 和对应专题为准。
- 按影响范围选择验证；小改动先运行受影响测试和必要类型检查。纯文档核对链接、路径与命令即可。跨包或发布按测试矩阵扩大范围；检查通过后仅在新增改动或未解决失败需要时重跑。
- 保存、焦点、选区或输入事件顺序变更需要对应真实浏览器证据；浏览器自动化不能冒充物理中文输入法验收。报告实际执行结果和限制，不把缓存或历史报告当成当前重跑。
- 用户可见行为变化时，同步更新读者会打开的专题。用同一案例说明正常结果与易误判的分支，细节链接到契约和测试。按[文档维护指南](docs/documentation.md#让例子接受检查)核对入口、图和报文，执行 `corepack pnpm check:docs`。
- 检查差异与 `git diff --check`。提交遵循[中文 Conventional Commits](docs/commit-convention.md)，只暂存本次文件或差异；提交、推送、合并与部署分别按当前授权执行。
- 已授权工作树清理按[清理边界](docs/development.md#工作树清理)核实数据与服务归属；生产交付以指定 SHA、服务健康及公网 readiness 共同确认。
