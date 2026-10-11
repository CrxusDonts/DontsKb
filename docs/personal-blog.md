# 个人博客

博客是与知识库分开的 Astro 站点，用独立域名阅读手动发布的文章。首页保留头像、About 简介与文章列表；另有文章页、关于、归档、标签、中文搜索、RSS 和 sitemap。站点没有登录、评论和自动同步。

## 使用

1. 打开“设置 → 博客”，通过“站点资料 / 文章管理 / 标签管理”切换管理范围。站点资料按“基本资料 → 关于与链接 → 预览发布”逐步填写；外部链接可逐项添加或移除。保存草稿不会公开；在实际页面预览加载完成后，点击“确认发布站点资料”才更新首页。成功进入独立结果页；失败保留输入并显示可操作提示。切换管理分区保留尚未保存的站点资料。
2. 打开知识文章，点击右上角的“发布”（地球图标；窄屏下从页面操作菜单进入），进入三步发布向导。“文章信息”自动填写标题、摘要和唯一网址，检查 AI 整理结果并补充标签；点击“下一步”进入“发布范围”，选择可选封面和下载附件。附件下载默认关闭，需要逐项允许。
3. 在“发布范围”点击“保存文章并预览”，进入“预览发布”。保存失败、冲突、草稿恢复、上传未完成或助手仍在应用修改时不能生成预览。
4. 阅读预览与告警，核对当前公开版本，等预览加载完成后点击“确认发布这个版本”。可通过顶部步骤或“返回修改”检查前两步，填写的信息会保留；改动后需要重新生成预览。发布成功显示独立结果页和文章链接，点击“完成”退出。继续修改知识文章不会改变博客，更新需要重新预览并确认。首次发布后的文章网址保持固定。
5. 在“文章管理”按标题或标签搜索、按状态筛选，打开来源、阅读或撤回文章。来源文章删除不会撤回已发布版本；撤回后文章、搜索结果、标签计数与当前媒体都停止公开读取。

发布弹窗自动填写标题、正文摘要和唯一网址；新文章会复用设置中的 AI 模型整理标题、摘要与标签，也可点击“AI 整理”重做。AI 读取当前本机草稿，结果只填写发布表单，不修改原文或自动公开。等待期间手动改过的字段会保留；AI 未配置、失败或超时时仍可使用默认信息继续预览。标签只需输入名称并按 Enter 添加，标签网址自动生成；可选用已有标签，重命名后的标签仍复用原网址，AI 建议在复用网址后去重；封面通过统一上传按钮和图片预览管理。文章网址与首页置顶放在“更多选项”，已发布网址保持固定。自动网址使用独立的公开标识，不暴露知识库文章编号。

弹窗顶部进度、关闭按钮和底部操作栏保持固定，仅中间内容滚动。错误提示在固定反馈区显示，不随内容滚走；失败保留已填信息。请求结果未知时保留原操作编号并显示重试入口，确认前不能关闭弹窗，避免误发第二次请求。服务端成功回执直接进入结果页，不依赖再次读取资料。

自动整理记录保存在助手历史的「功能任务」中，以标题、摘要、网址和标签展示结果。内部指令与原始响应默认折叠；记录只供查看，检查、重新整理及发布确认仍在文章发布窗口完成。

## 标签管理

“标签管理”汇总文章发布草稿中的标签，显示使用篇数并支持搜索、查看关联文章、重命名、合并与移除。重命名保持原标签网址，合并复用目标标签并对每篇文章去重，移除只删除标签关联。操作前显示涉及的文章和准确篇数，确认后显示结果；来源已删除的博客文章也可整理标签。新标签在文章发布表单中添加，不维护独立的空标签目录。

这些操作仅修改发布草稿；已公开快照、搜索和标签页保持当前版本，重新发布相关文章才会生效。站点操作、文章撤回和标签请求共享忙碌保护，标签请求期间不能切换管理分区。修订冲突或响应不确定时保留输入，必须成功重新读取当前标签后才能再次提交；读取失败不会解除保护。

管理接口 `POST /api/v1/blog/tags/changes` 接收 `{slug, replacement: {name,slug}|null, posts: {id,baseRevision}[]}`，一次最多 1000 篇。相同网址表示重命名，不同网址表示合并，null 表示移除。每篇必须属于当前工作区、包含原标签且基础修订一致；事务内先全部校验，再一起更新标签及文章修订。任何一篇冲突都会拒绝整个请求。正文、来源、媒体许可和公开版本均保持原样；旧预览因修订变化不能再次确认。

预览有效期为 24 小时。确认检查来源修订、博客资料修订、链接目标和资源状态。任何变化都要求重新预览。发布请求若结果未知，同一登录会话的当前浏览器标签页保留原操作编号，刷新后可以重试；服务端先重放成功回执，再检查过期或修订。退出登录清除本地待确认操作。撤回重试在当前设置页保留原编号。

预览页没有匿名草稿接口。知识库父窗口检查独立 origin、iframe window 和随机 nonce，鉴权读取图片后 transfer 字节；博客 iframe 只创建 Blob URL，不接收 JWT、私有附件 URL 或完整知识文档。预览最多传输 64 MiB 图片；过大的预览会显示资源加载错误，需缩减图片。

## 发布内容与数据

`packages/blog-content` 直接读取版本化 Tiptap JSON，生成净化 HTML、目录与公开 anchors，不经过 Markdown。发布版本记录 `rendererVersion=1`；升级前须继续支持已有版本。未知节点与版本、HTML 嵌入会阻止发布；Draw.io 只公开已生成的 PNG 预览图，图源文件保持私有。知识库链接只在目标已发布时转为博客 URL，其余私人站点链接转成文字并给出告警。

文章、About 和发布预览共用阅读增强。`mermaid` 代码块（含已有快照与大小写语言名）按需加载本地 Mermaid 渲染为图像，支持明暗主题、放大和查看源码；图表语法错误或超过 50,000 字符时显示提示与原始源码，正文继续可读。禁用 JavaScript 时仍能阅读代码和 Draw.io 静态图。常用语言代码块按需高亮，未知语言保留原文。图片和 Draw.io 预览支持键盘打开大图、放大、缩小、适应窗口及 Escape 关闭后返回焦点。发布预览等图表和本地图片解码结束后才发出完成消息。

“查看源码”显示可旋转的展开箭头，支持键盘操作。所有代码块（包括 Mermaid 源码、无语言标记和高亮代码）顶部常显复制按钮，复制原始代码及其换行、缩进。成功显示“已复制”，剪贴板不可用或被拒绝时显示“重试复制”，不误报成功；可以选择原文手动复制。此增强同时用于文章、About 和发布预览，不需要重发文章。

投影保留现有内容契约中的媒体宽度与对齐、分栏比例、提示块类型、文字颜色与高亮、段落与标题对齐、列表编号样式、表格列宽与对齐。新属性只在下一次手动发布时进入快照；已有 Mermaid 和图片放大直接获得阅读支持，不自动改写或重发旧文章。图表渲染使用严格安全配置、固定主题和有界输入，SVG 仅通过 Blob 图像显示，不插入正文 DOM；发布端仍拒绝任意 HTML 嵌入。实现依据 [Astro 浏览器脚本](https://docs.astro.build/en/guides/client-side-scripts/) 与 [Mermaid 安全配置](https://mermaid.js.org/config/schema-docs/config-properties-secure.html)。

`publishing` 模块通过工作区事务锁管理站点、文章、预览、不可变版本、媒体清单、搜索与幂等回执。来源读取经过 knowledge/public，资源读取经过 assets/public。来源永久删除时仅清空关联列，公开快照仍然存在。文章资料草稿不会进入匿名读取或搜索。公共 DTO 不含工作区、账号、来源文档或私有 blockId。

匿名 API 只有六条 GET 认证例外：`/api/v1/public/blog/site`、`posts`、`posts/:slug`、`tags`、`search`、`media/:ownerId/:version/:key`。管理 API `/api/v1/blog/*` 继续使用 Bearer JWT。搜索与读取有有界参数和请求限流；数据库错误不输出内部原因。

媒体服务仅允许当前公开版本的清单项，使用服务器流式代理并限制大小；不改变私有 Bucket 权限，不返回原对象 key 或预签名 URL。图片与下载使用不同公开 key。预览和所有历史发布版本都保留底层资源，附件清理在同一工作区锁下排除这些引用。孤立资源清理的执行模式先移除最多 100 条过期预览及其临时引用；历史发布版本持续保留，首版没有历史删除功能。

## 本地开发

从仓库根目录启动 API 时设置 `BLOG_ORIGIN=http://localhost:4321`。另开终端：

```sh
BLOG_ORIGIN=http://localhost:4321 APP_ORIGIN=http://localhost:5173 BLOG_API_ORIGIN=http://localhost:3000 corepack pnpm --filter @dontskb/blog dev
```

`BLOG_API_ORIGIN` 仅在 Astro 服务器使用，不能由查询参数或请求 Host 覆盖。Astro 不持有数据库、应用认证或 S3 凭据。API 不可用返回 503，未发布或撤回返回 404。

不连接知识库的示例预览：先执行 `corepack pnpm --filter @dontskb/blog build`，再执行 `corepack pnpm --filter @dontskb/blog preview:sample`，打开终端输出的本地地址。关闭进程即停止示例服务。

## 可选生产部署

在生产环境配置中填写三个非秘密变量：

```dotenv
BLOG_ORIGIN=https://blog.example.com
BLOG_HOST=blog.example.com
COMPOSE_PROFILES=blog
```

生产博客必须使用 HTTPS、独立 hostname，且 `BLOG_HOST` 与 `BLOG_ORIGIN` 一致。现有 `APP_ORIGIN` 保持知识库地址。未开启 blog profile 时无需博客域名，现有 API / Web 栈照常工作。部署脚本会从同一环境文件显式导出 COMPOSE_PROFILES，以兼容旧版 Compose。开启时部署脚本构建 blog 镜像，Caddy 等待其健康；部署主机需有 Python 3；部署脚本通过内部入口及公网 `/health` 核对 API、投影版本与本次发布 SHA，站点尚未发布的 404 不视为服务故障。

将博客域名的 DNS 和 HTTPS 入口指向现有 Caddy 的 HTTP 转发端口，保留 Host。博客 Host 拒绝写请求和 `/api/*`，其余请求只到 Astro。不要把知识库管理接口暴露在博客 Host。Caddy 从 APP_ORIGIN 自动推导知识库 hostname，未知 Host 返回 421。入口使用连接来源做基础限流，不读取 Cloudflare / X-Forwarded-For 中的真实访客 IP，也不需要配置可信代理或识别 Docker 网关。Caddy 覆盖访客标识，Astro 通过请求级 AsyncLocalStorage 转发；同一 Tunnel 入口共享限流额度，健康探针使用独立通道。API 和 Astro 容器端口不得直接暴露到公网。

HTML、JSON、RSS、sitemap、下载附件和非图片媒体使用 `Cache-Control: no-store`。文章图片与封面使用 `private, no-cache` 配合 ETag：浏览器可以保存字节，每次复用前向服务器校验当前发布状态，内容未变返回 304；更新后使用新版本 URL，撤回或版本过期后的网络请求返回 404。站点头像使用 `private, max-age=86400`，仅在浏览器缓存一天，ETag 校验命中返回 304；换头像后发布版本 URL 改变。媒体请求仍校验当前发布状态，撤回后访问原 URL 返回 404，但读者已缓存的头像可能保留至一天期满。媒体代理的上游请求使用 `no-cache` 模式并转发 `If-None-Match`，允许匹配的校验返回 304。CDN 必须绕过上述路径的缓存；只有 `/_astro/` 哈希静态资源允许长期缓存。撤回不能追回读者已下载的字节。首次上线核对站点 origin、文章 canonical、RSS、sitemap、当前媒体、撤回后的 404，以及 API 不可用时的 503。

新增迁移 `0019_personal_blog.sql` 随现有迁移流程执行。博客七张表进入现有 PostgreSQL 联合备份；媒体继续在原附件存储，不添加第二套 Bucket。备份暂停 API 写入与资源清理，联合保存数据库和附件；恢复仍只接受空目标，先恢复再迁移。

## 验证与主题来源

```sh
corepack pnpm --filter @dontskb/blog-content test
corepack pnpm --filter @dontskb/blog check
corepack pnpm --filter @dontskb/blog build
corepack pnpm --filter @dontskb/blog test:browser
corepack pnpm --filter @dontskb/blog test:publishing
corepack pnpm --filter @dontskb/web test tests/unit/features/blog
TEST_DATABASE_URL=专用测试库 corepack pnpm test:integration tests/integration/modules/publishing --maxWorkers=1
```

博客浏览器验收脚本创建本地公共 API 夹具和独立 SSR 进程，覆盖 320 / 390 / 768 / 1440px、浅深色、阅读路由、空站、404、503、RSS / sitemap，以及多图并发、Mermaid 失败与限额降级、主题重绘、恶意图表输入、图片与 Draw.io 放大及焦点、无脚本阅读和发布预览完成时机。示例姓名、头像字母与文章只存在于测试夹具，不会成为生产站点资料。

`test:publishing` 聚焦应用内文章发布向导，独立运行 Chromium / WebKit，验证真实保存与预览确认顺序、附件许可、封面重试、更新固定网址、原请求恢复和成功回执。截图在 `apps/blog/.data/publishing/`；设计与实现说明见[博客文章发布流程改版](design/blog-publishing-redesign.md)。

视觉借鉴 [Astro Theme Pure v4.1.6](https://github.com/cworld1/astro-theme-pure/tree/394834030faf2e707ac9e3c3c79022418c539868)，上游采用 Apache-2.0。本站组件和样式为独立实现，借鉴其居中个人资料、About 分栏和文章行布局。技术依赖固定为 Astro 6.4.8、官方 Node adapter 10.1.4；没有复制上游示例作者资料或文章。

### 外部链接图标

站点资料的“关于与链接 → 外部链接”继续填写名称和网址；首页、About 与发布预览根据 URL hostname 自动显示本地 SVG。支持 GitHub、GitLab、B 站、知乎、微博、YouTube、X/Twitter、Telegram、Discord、Reddit、Facebook、Instagram 及常见网页邮箱，未知域名使用通用链接图标。已保存的链接无需重新填写或增加图标字段；图标和文字跟随当前主题，链接名称保留为可访问名称。

域名匹配接受明确的别名及正规子域名，不根据标题、路径或查询参数推断。此功能不改变现有 HTTP(S) 网址校验或手动发布规则。品牌 SVG 来自 [Simple Icons](https://github.com/simple-icons/simple-icons/tree/98820a4dc8c363ca72fa2c0d294ea4a0a9bba75d)，按其 CC0 许可静态内嵌，不发起 favicon 或第三方图标请求。

博客使用冷蓝色 D 标识作为网站图标，所有页面共用 SVG favicon、16/32/48px ICO 和 180px Apple 触摸图标。资产保存在 `apps/blog/public/`，不依赖站点资料发布或第三方图标服务。

### 管理分页与公开读取预算

文章管理按不可变博客文章 UUID 游标分页，每页默认 50 篇；标题/标签搜索与状态过滤在服务器对整个工作区执行。来源已删除的文章仍可搜索和撤回。`GET /api/v1/blog/posts` 返回 `{items,total,nextCursor}`，支持 `cursor/q/status/tag/limit`，关联标签批次最多读取 1000 篇。`GET /api/v1/blog/tags` 返回完整草稿标签计数、名称变体与分页目录（每页 50 个），支持搜索与游标；发布标签建议直接查询该目录。

标签操作明确显示本批篇数和全部关联篇数。确认只修改本批最多 1000 篇，成功后继续显示下一个未处理 UUID 范围供再次确认；各批事务独立，并非全目录原子操作。重命名保留原 slug，游标仍前进；合并、移除也不使用会因前批删除关联而跳项的 offset。冲突或结果不确定时保留输入，成功重新读取当前批次后才能继续。

归档每次读取一个按发布时间排列的 20 篇页面，置顶不影响时间顺序；RSS 只包含最近发布的 50 篇。sitemap 根入口返回索引，按一次数据库快照划定约 1000 篇的 UUID 区间，覆盖全部 UUID 范围；每个分片在独立只读 repeatable-read 事务中有界读取当前公开文章的 slug/更新时间。分片放在站点根路径 `/sitemap.xml?shard=1&lower=…&upper=…`，遵守 [Sitemaps 官方协议](https://www.sitemaps.org/protocol.html) 的同站、目录范围、50000 条及 50 MiB 上限。索引自身同样限制条目与 UTF-8 字节数，不再因全站超过 10000 篇直接失败。

归档、RSS、sitemap 索引或单个分片各只发起一次数据 API 和一次站点 API；同一个 BlogReader 从创建起共享 6 秒截止时间，包含响应正文读取。列表摘要只取公开元数据子字段，不传输全文 HTML。HTTP 路径、参数与响应类型使用生成 OpenAPI 契约，并在运行时验证返回数据。

分页和独立分片是当前公开状态的实时视图，不承诺整个浏览或抓取期间的全局快照。管理 UUID 游标避免前页删除导致 offset 跳项，游标之前的新文章需刷新第一页；旧 sitemap 区间若因新增文章超过分片容量，明确返回 503，抓取方应重新读取索引。所有读取保留 `no-store`，撤回文章及其旧媒体继续按当前公开版本拒绝访问。
