# 个人博客实施计划

> **For agentic workers:** 使用 superpowers:executing-plans 在当前 worktree 内连续实施；仅最终整体验收使用独立 reviewer。用户已授权从最新 main 创建 worktree 并开始开发，不重复请求执行确认。提交、推送、合并与生产部署仍按用户当前授权分别执行。

**Goal:** 在独立 Astro 个人站点阅读用户手动发布的知识文章，保留 Pure 首页 About 与文章列表。

**Architecture:** 新增 publishing 模块管理不可变公开快照及资源授权，Astro 只读取公共契约。知识库通过既有保存会话创建预览并确认发布，来源编辑、删除与公开版本分离。

**Tech Stack:** TypeScript、Astro / Node adapter、NestJS、PostgreSQL / Drizzle、Tiptap、Vitest、Playwright。

**Spec:** [个人博客设计](../specs/2026-10-06-personal-blog-design.md)

## Global Constraints

- 从 origin/main `0e6a33b982386c00e22da49c8fcfd4137941f9a7` 开始；隔离路径 `/Users/donts/.codex/worktrees/personal-blog/DontsKb`，分支 `codex/personal-blog`。用户随后授权同步 main，已快进至 `77505b422510bd76965d0fc6d9ec872716a889f7` 并重新应用博客修改，随后同步本地 main `b678410b153c8cd4691e06fae5300039e91241eb`，保留账号偏好迁移，博客迁移顺延为 0019。
- Node >=22.22，corepack pnpm 11.25.0；保留主 checkout 所有修改。
- 明确手动发布；Tiptap JSON 权威，来源修订与博客修订双重检查，operationId 幂等。
- API domain/application 纯 TypeScript；跨模块仅使用 public 组合边界。
- 公共 DTO 不含私有标识；附件以发布版本清单授权，不改变 Bucket 权限。
- 新增增量迁移；集成测试只使用新建专用 TEST_DATABASE_URL，不清空既有库。
- Pure 独立样式；发布控件复用 @dontskb/ui，不修改正在优化的全局样式。
- 用户已授权合并本地 main、审阅修复后部署生产；保留其他工作树修改，按现有 verify → deploy 工作流交付。

## Review Focus

- 私有普通链接、节点 attrs、附件文件名不能意外公开账号 / 工作区 / 私有路径。
- 网络丢失重试遇到过期预览或已变来源时必须先重放成功回执。
- 来源永久删除与附件清理竞争不能损坏最近公开版本。
- 未发布图片的预览不得转为匿名可下载的公共文件。
- API 不可用时 Astro 必须返回 503，不能展示空站；撤回不能被 CDN 旧内容覆盖。

## Task 1: 公共内容投影与共享契约

**Files:** 新增 `packages/blog-content/{package.json,tsconfig.json,tsconfig.test.json,src/index.ts,src/types.ts,src/project.ts,tests/unit/project.test.ts}`。

**Interfaces:** `projectBlogContent({content,contentSchemaVersion,resolveLink,resolveAsset,downloadAssetIds}): BlogProjection`；输出净化 HTML、目录、公开 anchors、纯文本、资源清单与链接告警；未知节点 / HTML 阻止发布。公开 `BlogSite`、`BlogPost`、`BlogPostSummary` 类型供 API 与 Astro 使用。

- [x] 测试中文 / 转义 / 基础块、当前 schema、internalLink + 普通知识库 URL 转换、图表仅预览、附件选项、HTML 拒绝和来源不变；运行看到缺失实现失败。
- [x] 实现版本校验与白名单投影，不经 Markdown；限定节点数与文字长度，公共 anchor 不使用私有 blockId。
- [x] 运行新包测试和类型检查，记录结果。

## Task 2: 发布模型、事务和生命周期

**Files:** 新增 `apps/api/src/modules/publishing/{domain/blog.ts,application/publishing-service.ts,application/publishing-port.ts,infrastructure/drizzle-publishing-store.ts,infrastructure/publishing-schema.ts}`；新增增量迁移；修改 `db/schema.ts`、`knowledge/public/transactions.ts`、新增 `assets/public/publication.ts`；修改 `assets/infrastructure/drizzle-asset-cleanup-repository.ts`。

**Interfaces:** `PublishingService` 通过 `PublishingPort` 完成站点草稿 / 发布、文章草稿、预览 / 确认 / 撤回、管理列表、公共读取。事务端口持有工作区锁，来源确切修订校验，资源归属检查，存版本 / 清单 / 回执 / 搜索，保留来源删除后的快照。

- [x] 先写服务行为测试，验证只有确认改变公开版本、双 CAS、slug / 来源唯一、过期、operationId 重放与同 ID 异请求拒绝。
- [x] 实现领域输入与服务端口、Drizzle 原子事务、资源保留以及公共过滤；新增 narrow public 事务读取与流式资产读取。
- [x] 新建专用测试库执行迁移，验证发布 / 更新 / 撤回、删除来源、事务失败回滚、并发 slug 与清理保护。
- [x] 运行对应单元、集成及类型检查，记录结果。

## Task 3: 管理与匿名 HTTP 契约

**Files:** 新增 `publishing/{publishing.module.ts,interfaces/http/blog.controller.ts,interfaces/http/public-blog.controller.ts,interfaces/http/blog.dto.ts,interfaces/http/blog.filter.ts}`；修改 `app.module.ts`、`scripts/generate-openapi.ts`；生成 api-client schema；新增 publishing HTTP 测试。

**Interfaces:** `/api/v1/blog/*` 保留 Bearer；`/api/v1/public/blog/{site,posts,posts/:slug,tags,search,media/...}` 逐条 GET 例外。公共输出白名单且 no-store；请求限流、有界分页，错误不透出 SQL / 私有数据。

- [x] 写匿名读取 / 管理 401 / POST 不放行 / 旧版本媒体 404 / 搜索隐私 / 响应字段测试并观察失败。
- [x] 实现 HTTP DTO、解析、状态映射、逐条认证例外及媒体流；OpenAPI 明确公共 security。
- [x] 生成 OpenAPI，运行 HTTP 与 API check。

## Task 4: Pure Astro 博客

**Files:** 新增 `apps/blog/{package.json,astro.config.mjs,tsconfig.json,Dockerfile,src/lib/api.ts,src/styles/blog.css,src/layouts/BlogLayout.astro,src/components/Article.astro,src/pages/...}`；新增 public rendering 单元与浏览器验收。

**Interfaces:** 仅使用 Task 1 公共类型与 Task 3 GET 契约，内部 API origin 不得被用户控制。首页 About / Posts、长文目录、分页、归档、标签、关于、搜索、主题、RSS / sitemap、预览空壳与双向 origin / nonce 消息协议。

- [x] API 读取测试先验证服务失败为 503、404 与 no-store，RSS GUID / canonical 与公开数据；观察缺失实现失败。
- [x] 从固定 Pure 上游审阅 / 记录主题借鉴与许可，实现独立布局及 SSR 路由；预览接收公开产物与转移图片字节，不发送 JWT。
- [x] 运行 Astro check / build / 单元；本地公共 API 夹具做 390 / 768 / 1440px、浅深色、无文章 / 长标题 / 目录 / 代码表格视觉检查。

## Task 5: 知识库发布入口

**Files:** 新增 `apps/web/src/features/blog/{blog-api.ts,publish-dialog.tsx,blog-settings.tsx,preview-frame.tsx}` 及对应 tests；在页面菜单和设置中增加入口，复用 `save-controller` / 编辑会话接口。

**Interfaces:** api-client 管理契约；previewFrame 白名单数据、窗口 / nonce 绑定，图片父窗口鉴权读取后 transfer。发布只在保存确认后 prepare，资料或正文改变使预览失效；网络未知保留原 operationId 恢复。

- [x] 写保存失败 / 冲突不准备、正文变化失效、确认后仅一次提交 / 重试保留 ID、附件公开默认关闭等行为测试并观察失败。
- [x] 实现表单、公开资料独立草稿、预览与差异 / 告警、发布 / 撤回状态、已发布列表和站点资料管理。
- [x] 运行 Web tests / check；用真实浏览器隔离夹具验证输入到保存再预览的顺序、保存冲突、主题预览。

## Task 6: 可选部署、文档与整体验收

**Files:** 修改 `compose.yaml`、`ops/Caddyfile`、相关 Dockerfile 包清单、CI 变更检测；更新 product / architecture / usage / operations / testing 文档；新增 tooling 与 operations 验证。

**Interfaces:** BLOG_ORIGIN 可选，开启时验证独立 Host；现有 APP_ORIGIN 语义保持。blog 无密钥或 DB；only-public blog Host 路由，no-store CDN 规则，readiness 检查 projection version。新模型和资源进入现有联合备份。

- [x] 先验证 Compose 可选组件与 Host 隔离、公共写拒绝、镜像包清单和迁移 / 备份保护；观察新增配置缺失失败。
- [x] 实现可选部署、容器健康和资料配置文档；未配置站点不妨碍现有知识库。
- [x] 运行跨包 verify、专项数据库 / 浏览器 / Docker / 备份验证；说明外部环境确实缺失的边界。
- [x] 用独立 reviewer 审查全差异，修复重要发现并重跑覆盖验证；保留工作树，交付路径与实际结果。

## Progress

实施记录位于本 worktree 的 `.superpowers/sdd/2026-10-06-personal-blog/progress.md`，每个任务记录失败 / 通过证据和必要调整。所有任务完成前不报告博客功能已经交付。
