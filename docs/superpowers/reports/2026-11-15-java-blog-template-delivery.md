# Java 博客模板交付与验收（2026-11-15）

## 当前结果

按用户最终确认，公开博客由现有 Java 模块化单体提供完整页面：读取数据库公开版本中已经保存的受控正文 HTML，用 Thymeleaf 拼装布局、导航、目录及 SEO 元信息。文章正文不在浏览器二次取数，也不重新转换 Tiptap JSON。保留 Tiptap JSON 作为编辑源，HTML 继续是公开版本的派生产物。

确认发布 → 事务内切换公开版本 → 后续请求直接读取该版本。没有整站构建队列、Python 发布脚本、Astro 构建、目录激活或构建状态轮询。更新、撤回、附件授权仍由现有业务服务处理。正常发布与撤回不再需要经过构建中的 503 等待期；运行故障仍有独立美化 503 页面。

Node/pnpm 仅在软件资源构建时运行 Vite，生成哈希 CSS/JS、动态依赖与 manifest。整份产物由 Maven 纳入 JAR 的 `static/blog-assets/`，Java 提供资源，Caddy/Vite 仅代理 Java。没有 reader 进程、4321 端口或博客 Node 容器。

没有提交、推送、合并或部署；未修改 `.env`、模型/E2B/Tavily 配置、Agent 业务或其他会话验收服务。隔离验收只清理本轮创建的进程、容器、镜像及临时凭据，保留已有工作树、静态产物、日志和截图。

## 实现与关键文件

服务端：

- `blog/interfaces/http/BlogHtmlController.java`：公开页面、预览、RSS/sitemap/robots 与 HTML 错误响应，调用原 PublicBlogService 和 BlogSyndication。保留首页、文章、列表、标签、归档、关于、搜索的既有 URL 与分页链接，并兼容尾斜杠。
- `blog/interfaces/http/BlogAssets.java` 与 `blog/src/main/resources/templates/blog/`：manifest 解析、页面/文章/列表/预览模板和独立错误模板。选择 Boot BOM 的 `spring-boot-starter-thymeleaf`，复用 MVC、默认模板解析缓存与字段转义；仅受控正文使用 HTML 输出。
- `PublicBlogService`、`PublicationService`、发布存储与 mapper：保留公开快照和授权；移除构建代数、入队、部署状态门禁。删除 staticbuild 的 worker、service、controller、DTO 及对应旧测试。
- `backend-app/configuration/BlogBrowserResources.java`：哈希资源一年 immutable，固定图标 no-store，正确 MIME、nosniff 与允许 opaque 预览加载的 CORS；`.vite/manifest.json` 不公开。
- `backend-app/pom.xml`：通过 `blog.assets.directory` 引入外部资源产物；prepare-package 使用现有 Maven Enforcer 检查输入与 JAR 资源目录中的 manifest，缺资源不能静默打出不完整 JAR。
- `scripts/build_blog_static.py` 及其专用测试已删除；`scripts/workspace.py`、`test_blog.py`、`test_client.py`、Compose、Docker 和软件部署工作流不再配置博客整站构建。

客户端：

- `apps/blog`：删除 Astro 页面、布局、组件、SSG 脚本与无消费者依赖，保留 CSS/阅读脚本，新增 Vite entries、预览桥协议与资源构建测试。`dist-assets` 被忽略，旧本地产物保留。
- `apps/web/blog-proxy.ts`、`Caddyfile`：直接代理 Java，公开请求去掉 Authorization/Cookie、响应去掉 Set-Cookie；保留已有美化的离线故障页及旧搜索 JSON 语义。
- `publication-result.tsx`、`blog-settings.tsx`、`publish-dialog.tsx`、`blog-api.ts`：确认后立即提供页面链接，移除独立构建状态与重试 UI/API。`client-acceptance.mjs` 的三个构建轮询消费者也已删除。
- Web Docker 镜像不再构建或携带 Astro 页面。软件版本构建时，服务端工作流显式检出前端资源源码、记录实际 SHA、构建资源后打包 JAR；不改变部署触发条件。

没有新增数据库迁移或持久化页面缓存表。已有 V65 构建表迁移作为历史保留，运行代码不再读写；没有 DROP 表或重写迁移。使用模板自身缓存，没有为未经测量的规模增加整页缓存失效系统。

## URL、协议与安全

公开页面 URL、分页 `?page=N`、原搜索 JSON URL、RSS、sitemap 和 robots 保留。canonical、社交 URL、RSS/sitemap 使用可信 `BACKEND_BLOG_PUBLIC_ORIGIN`，不从任意请求 Host 拼接；分页 canonical 保留页码。非法分页按旧页面语义规范化，超出有效范围与非法 sitemap 页码返回 404。

预览继续使用 `allow-scripts` opaque iframe，以及父窗口 origin/window/nonce 校验；`BACKEND_BLOG_APP_ORIGINS` 同时用于严格来源列表与 frame-ancestors。私有图片仍由父窗口桥传递所需字节；应用 Bearer 不进入公开页面、iframe 消息和公开附件请求。预览不进入公共缓存。

公开页面路由在 `/api/**` 业务认证边界之外；发布管理和私有附件认证未放宽。公开 HTML 为 no-store，撤回后的文章、旧封面及下载 URL 立即不可读，列表直接查询当前公开状态。HTML 模板字段转义，正文只来自已存储的受控投影。

业务 JSON API 继续保留原响应封装。移除前一轮临时引入的 `/api/v1/publishing/site/build`、`/api/v1/public/blog/page-access`、构建世代头及 schema；服务端 OpenAPI 已同步并用正式生成命令更新客户端镜像/类型，未手改生成文件。

## 本次实际验证

| 命令或检查 | 结果 |
| --- | --- |
| `corepack pnpm --filter @dontskb/blog build`，独立输出目录 | 通过；保留 Mermaid 分块超过 500 kB 的体积警告 |
| `corepack pnpm --filter @dontskb/blog check` / `test` | 类型检查通过；34 项测试通过 |
| `corepack pnpm --filter @dontskb/web check` | 通过 |
| Web 博客与代理 Vitest | 8 个文件、64 项通过 |
| Web `vite build --outDir <独立目录>` | 通过；保留已有大分块警告 |
| tooling：personal-blog、Docker 工作区依赖、真实 Caddy | 6 项通过 |
| `./mvnw -q -pl blog -am test`，最终独立源码快照 | 361 项通过：blog 34、上游 327；无跳过 |
| `./mvnw -q -pl backend-app -am -Dmaven.test.skip=true -Dblog.assets.directory=<资源目录> package` | 通过；main 编译、格式/Checkstyle 与 JAR 打包，不冒充全量测试 |
| Maven Enforcer manifest guard | 缺资源负例被拒绝；有效资源通过 |
| 服务端 launcher、deploy、工作流与文档检查测试 | 18 项通过 |
| Web Docker 镜像、生产 Java Docker 镜像 | 实际构建通过；Java 镜像非 root、JAR 可读且无 Node；只删除本轮镜像 |
| OpenAPI 正式生成、源文件与客户端镜像 cmp | 通过 |
| 相关 JS/TS Biome lint/format、两仓库 diff --check | 通过 |
| 客户端/服务端文档本地链接 | 通过，最终数量以检查输出为准 |

完整 `./mvnw verify` 在独立源码快照中实际执行，1172 项中 1 项失败、43 项环境门控跳过；失败是既有并行 Agent 文件 `SettlementFeedback.java:59` 触发 `ProductionExpressionStyleTest.productionCallsReceiveNamedBuildersOrBuiltObjects`。未修改 Agent 或跳过该失败来宣称全绿。后续只重跑本次修复涉及的博客测试、打包和真实验收。

先失败再修复的证据包括：发布结果仍依赖构建轮询时新增 UI 测试失败；真实 Java 首页发现模板替换先于条件执行的 500；实际资源响应缺 no-store 的失败。均完成修复并在最终验收通过。扩展目录验证时，脚本曾错误地在桌面寻找仅移动端显示的按钮，已按桌面侧栏/移动抽屉分别验证，没有改变产品以迁就脚本。

## 真实 Java 与浏览器证据

最终命令从服务端执行：

```bash
python3 scripts/test_blog.py \
  --client-root /Users/donts/Desktop/DontsKb \
  --jar /Users/donts/Desktop/DontsKb-server/.local/blog-builds/templates-v2-04/backend-app/target/donts-backend.jar \
  --caddy
```

最终证据目录：`/Users/donts/Desktop/DontsKb-server/.local/blog-tests/de96b1d919e3/`。

本轮新建专用 PostgreSQL/Redis/S3、临时账号和独立端口；明确注入本轮 `TEST_DATABASE_URL`，不回退任何日常数据库。JAR 冻结后运行。浏览器报告 8 组通过；停止 Vite 后，真实 Caddy 对同一 Java 的 7 项检查通过。runtime-report 记录最终 HTTP 进程仅 Java/Caddy、无博客 Node、Java 子进程为空。

18 张截图包含首页 1440/390、文章深浅色、真实发布前预览、图片查看、长文章、第二页、搜索失败、404、更新立即生效和撤回。实际交互覆盖代码高亮与剪贴板复制、桌面目录与移动目录抽屉、Mermaid、图片查看、主题、导航、分页；禁用 JS 时正文可读。匿名未发布/私有预览/附件被拒绝，伪造 origin/window/nonce 消息无效；发布和更新立即返回正文，私有编辑不改变公开版本，撤回立即撤销页面、媒体、下载和列表元信息。

## 限制与复核边界

- 未提交、推送、部署，未触发真实远程 CI。私有跨仓库 checkout 若现有 GitHub token 无读取授权，软件流水线会明确失败，需要仓库管理员另行授权。
- 浏览器移动视口不代表物理手机、中文输入法或屏幕阅读器验收；没有真实低配服务器压力基准，不承诺固定耗时或内存。
- 本轮未重跑完整 CLI/扩展/Agent 端到端矩阵；博客专项覆盖了真实发布向导及公开阅读关键路径，通用客户端验收脚本已做相应去轮询与语法检查。
- 镜像中的 Python 仍供既有 Compose readiness 健康检查使用，开发/部署/测试助手也仍有 Python；已删除的是文章发布的 Python 构建编排，没有为消除字符串改动无关运维逻辑。
- 本地新产物与隔离源码、失败和成功日志保留在客户端 `.local/blog-templates-v2/`、服务端 `.local/blog-builds/templates-v2-*/` 及上述验收目录，未清理其他会话数据。
