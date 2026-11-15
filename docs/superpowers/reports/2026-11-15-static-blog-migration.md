# 博客静态交付迁移与验收（2026-11-15）

## 最终范围

本次对话中，用户将最初的“Java 托管完整页面及资源”修正为前后端分离：Java 只提供业务 API；低配服务器不运行博客 Node SSR；公开文章需要 SEO。已确认采用 Astro 静态生成，确认公开或更新后等待构建完成再上线。前端 HTML/CSS/JS 不进入 Java JAR。

没有提交、推送、合并或部署；没有修改 `.env`、模型/E2B/Tavily 配置，没有操作已有数据库、卷、附件或其他会话服务。两仓库既有 Agent/编辑器/博客管理等修改被保留。

## 请求与发布链路

确认发布 → Java 在同一事务保存不可变公开快照并递增构建世代 → 单并发限时作业执行一次构建命令 → Astro 从匿名公开 API 取得世代及公开快照 → 生成完整 HTML、分页与资源 → 校验世代及不可变资源 → 原子切换单站点目录 → 作业回执标记上线。

访客 → Caddy 静态入口 → Java 的公开状态门禁 → 读取静态 HTML。门禁仅检查当前公开指针与撤回世代，不渲染页面，也不读取或解析正文快照。CSS/JS/图标直接由静态入口提供；搜索请求 Java 公开 API。Java 的受控 HTML 投影继续用于正文，未引入第二套转换器。

新增文章的构建失败保留原站点。更新已有文章/站点会立即切换媒体版本，旧 HTML 不能继续引用已失效资源，因此新世代构建完成前暂时返回 503；失败时保持阻断，重试成功后恢复。撤回文章后，详情和媒体立即拒绝；为避免旧列表仍泄露已撤回标题/摘要，在撤回后的构建成功前，其余该站点页面返回 503。整个站点撤回返回 404，不回退历史版本。页面 no-store；当前配置不允许 CDN 绕过门禁缓存整页，哈希资源可以长期缓存。

前端区分公开快照确认、页面生成中、页面上线与失败。重新打开博客管理可读取持久状态；重试仅重跑构建，不重新发布快照。

## 路由、SEO 与预览

保留 `/blog/{siteKey}`、文章详情与 `/-/posts`、标签列表/标签页、归档、关于、搜索、RSS、sitemap，以及 `/blog-preview`、`/robots.txt`。分页公开 URL 仍为 `?page=N`，静态服务器将其映射到 `_page/N/index.html`；sitemap query 映射到 sitemap-pages 文件。

文章 HTML 已含正文、标题、摘要、canonical、OG/Twitter 分享信息；封面使用绝对分享 URL。搜索页通过匿名 API 取结果并标记 noindex，避免无限查询页被索引。预览沿用 opaque sandbox、父窗口来源/source/nonce 校验、图片字节桥及 frame-ancestors；不传应用 Bearer。

原布局、图标、颜色、响应式和浏览器交互保留。实际浏览器发现 Java 使用 `data-language`、原 reader 只识别语言类名的缺口，已补红绿测试并兼容 Java 投影，恢复代码高亮和 Mermaid。

## 关键实现

客户端：

- `apps/blog/astro.config.mjs`：静态输出，移除 Node adapter。
- `apps/blog/scripts/build-site.mjs`：仅构建；按站点枚举全路由，比较前后世代与公开快照，每次使用独立 Astro 工作目录/缓存。
- `apps/blog/src/pages/[...route].astro`、`src/layouts/BlogLayout.astro`、`src/components`：保留页面结构与 SEO；`blog-preview.astro` 保留预览协议。
- `apps/web/blog-static-middleware.ts`、`apps/web/Caddyfile`：开发/生产静态交付、访问门禁、query 映射、中文 404/503、CORS/CSP、缓存。
- `apps/web/src/features/blog/static-build-status.tsx` 与发布结果/博客管理：上线状态和构建重试。
- `apps/web/scripts/blog-java-acceptance.mjs`：专用真实 API/Chromium 验收与截图。
- `packages/api-client/backend-openapi.yaml`、`src/backend-schema.d.ts`：从服务端生成，保留并行协议修改。

服务端：

- `blog/.../application/staticbuild`、`infrastructure/staticbuild`：持久队列、合并世代、租约恢复、退出码与取消/超时、白名单子进程环境。
- `blog/.../interfaces/http/BlogPageAccess.java`：只读公开门禁。
- `PublicationService`、发布仓储/Mapper：公开操作与构建请求同事务；幂等重放不重复入队。
- `V65__blog_static_builds.sql`：新增增量迁移。持久化构建/已部署/撤回阻断世代、状态及租约；已有公开站点回填待构建。不重写基线。
- `scripts/build_blog_static.py`：一次性构建、私有诊断目录、原子激活、哈希字节不可覆盖、托管路径/符号链接和归属检查。只保留旧版本，不自动清理。
- `scripts/workspace.py`、`scripts/test_client.py`、`scripts/test_blog.py`：Java/Web 两个常驻开发进程；预览与发布期间才运行构建命令。

移除了独立博客 Dockerfile/容器、4321 端口、Node SSR entry、reader 健康检查、旧代理上游和无消费者的旧服务端/验收 fixture。Astro 6.4.8 保留为构建工具，移除 `@astrojs/node`；CSS/JS 不再同步到后端资源目录。`scripts/test_agent.py` 只删除两个已无消费者的旧博客上游环境字段，未改变 Agent 逻辑。

## 验证记录

以下为本次实际执行。验收结束后只回收本轮进程、容器与临时凭据，截图、报告、构建日志和隔离源码副本保留。

- 正常 `./mvnw -q -pl blog -am test` 已通过，包含格式与 Checkstyle。
- 完整 `./mvnw -q verify` 停在并行 Agent 的格式问题；显式跳过该格式后又停在 Agent 测试对 `CandidateTools`/`ArtifactTools` 方法的编译不一致。没有覆盖这些修改来获得全绿。
- 验收 JAR 来自隔离源码副本，使用 `-Dspotless.check.skip=true -Dmaven.test.skip=true package`；这仅证明 main 编译与打包，不能算全量测试通过。最终副本保留先前可编译的并行 Agent 源码，仅更新本任务 blog 文件，避免争用其他会话 target。
- `BlogStaticBuildPersistenceTest` 在本次新建 PostgreSQL 的显式 `TEST_DATABASE_URL` 下执行：1 项通过、0 跳过。为绕过无关测试编译，私有副本限定该测试源；格式绕过已单独记录，不修改日常源码/数据库。测试只清理自己的随机 schema。
- 博客构建测试覆盖完整静态文章、分页、分享元信息、预览、无凭据公开取数、世代变化拒绝激活、重复构建目录保护，以及并发构建隔离。
- Web 博客测试、类型检查、实际 Web bundle、构建/启动 Python 测试、代理/tooling、真实 Caddy 容器与 Web 镜像构建均已执行；最终数量见后续结果。
- 文档链接检查与两仓库 `git diff --check` 已执行。

## 部署约定与限制

运行由 Java API 与 Web/Caddy 组成，没有博客 Node 服务。前端静态目录独立于 JAR/镜像中的业务代码，运行卷由 Java 构建器写、Caddy 只读。预览基础可在 Web 镜像构建时生成。

`BACKEND_BLOG_STATIC_COMMAND` 指定可执行构建命令；本地默认脚本配合显式客户端目录、静态根、公开/API origin 与可信父窗口列表。返回 0 必须表示产物已经激活，不能把“CI 已接受任务”当作上线。可以配置外部构建执行器；本次只做本地隔离执行，没有配置或验收真实远程 CI/CD、域名/CDN、生产缓存清除。

前端构建仍需 Node/pnpm，且本机构建期间有 CPU/内存峰值；需要减轻该峰值时应将构建移到独立机器。当前没有真实低配服务器性能基准，不承诺具体内存、CPU 或构建等待时间。旧版本与构建诊断按任务要求保留，磁盘保留策略需另行制定。

浏览器移动视口不代表真实手机、原生壳、物理中文输入法或屏幕阅读器验收。


## 最终结果与实际命令

| 检查 | 本次结果 |
| --- | --- |
| `./mvnw -q -pl blog -am test`（最终隔离源码） | blog 36 项、上游 327 项，全部通过；不跳过格式/Checkstyle |
| `BlogStaticBuildPersistenceTest` | 专用 PG、显式 TEST_DATABASE_URL；1 项通过、0 跳过 |
| `corepack pnpm --filter @dontskb/blog test` / `check` | 37 项通过；Astro 0 errors / warnings / hints |
| Web 博客 + 静态代理 Vitest | 67 项通过 |
| `corepack pnpm --filter @dontskb/web check` | 通过 |
| `corepack pnpm --filter @dontskb/web exec vite build --outDir /tmp/dontskb-blog-web-build-20261115-1200` | 通过，未覆盖已有 dist；保留大 chunk 警告 |
| `python3 -m unittest discover -s scripts/tests` | 90 项通过 |
| 两项静态 Caddy 容器测试 | 通过；含原 JSON URL、无凭据代理、404/503、缓存、分页和错误页样式 |
| 两项其他 tooling 文件 | 4 项通过 |
| 最终 Web Dockerfile 镜像构建 | 通过；包括容器内独立 Astro 工作目录与静态预览；仅清理本次测试镜像 |
| 最终真实浏览器 | 9 组通过；额外停 Vite 后 Java + Caddy 7 项检查通过 |
| 文档链接 / 两仓库 `git diff --check` | 客户端 304 文件、服务端 170 文件，0 broken links；差异检查通过 |

最终浏览器命令（服务端目录）：

```bash
python3 scripts/test_blog.py --client-root /Users/donts/Desktop/DontsKb \
  --jar /Users/donts/Desktop/DontsKb-server/.local/blog-builds/source-final-api/backend-app/target/donts-backend.jar \
  --caddy
```

主要证据：`/Users/donts/Desktop/DontsKb-server/.local/blog-tests/607c530f8d4c/`。

- `browser-report.json`：9 组真实 Java/PG/Redis/S3/Chromium 流程通过，包括原搜索 JSON URL、第二页 canonical、更新保护和撤回。
- `caddy-report.json`：停止本轮 Vite 后，相同 URL 由真实 Caddy + Java 提供完整 HTML、CSS/JS、主题、预览、旧搜索 JSON GET/HEAD 与撤回 404。
- `runtime-report.json`：最终 HTTP 服务为 Java/Caddy；无博客 Node 服务，Java 验收结束后没有残留子进程。
- `screenshots/`：21 张，包括桌面/移动、浅色/深色、无 JS 正文、预览、分页、图片查看、搜索失败、构建失败/重试、已有快照更新 503、撤回与 Caddy 直供页面。已人工查看关键截图。
- `.local/blog-builds/blog-tests-delivery-final.log`、`update-fence-red.log`：当前模块通过记录和更新阻断缺口的失败测试；完整 verify 的并行 Agent 失败日志也保留在同目录。
- JDBC 证据位于 `.local/blog-tests/de48b6649f35/jdbc.log`，JUnit 详情在 `.local/blog-builds/jdbc-0aa465d0/backend-app/target/surefire-reports/`。

没有启动 Node 博客 HTTP 服务。构建时和 Playwright 驱动临时使用 Node；最终阶段已停止本轮 Vite，再由 Caddy 在同一端口接管公开页面。测试结束后这些服务与本轮容器均已停止。

## 独立复核与边界

独立复核发现的两项 P2 均已通过失败测试修复：静态根目录的上层符号链接可越界写入、分页 canonical/OG URL 错指第一页。此前也修复了 Astro 共享中间目录并发冲突和 Java 代码语言属性不匹配。未覆盖或重置并行 Agent 文件来消除全量验证失败。

复核提出的“空查询会返回全部文章”经当前 `publicSearch` 的 `isBlank → 空列表` 分支、单测和 HTTP 契约核对不成立，因此未照该建议改成全量查询。兼容 JSON 保留 items/page/total 并增加 pageSize；未公开站点的空查询现在也校验公开状态并安全失败。正式 `/api` 接口继续使用原包络。

本次浏览器正文覆盖标题/段落/代码/Mermaid/图片/下载。表格、多栏、draw.io 和 HTML 下载继续复用未改变的 Java 投影与既有测试，但没有逐块新增浏览器视觉验收。没有真实低配服务器、物理输入法、原生设备、远程 CI 或生产部署验收。

旧 ignored dist/node_modules、本地数据和历史镜像/服务没有为了移除源码链路而清理。生产首次迁移必须配置构建命令和静态目录，并先完成静态构建；更新已有快照或撤回期间可能暂时 503，这保留了旧媒体版本立即失效的原有授权语义。
