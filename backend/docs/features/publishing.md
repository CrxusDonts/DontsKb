# 独立博客发布

数据库编号说明：本文旧 Vxx 是历史切片编号，现已并入 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)。当前 V1 只用于全新空库，后续从 V2 起增量追加；历史编号和验收引用不表示当前基线已重跑。

[文档导航](../README.md) · [公开契约片段](../contracts/publishing-openapi.yaml) · [原生正文](rich-content.md)

博客归独立Maven业务模块 `blog`，包前缀为 `com.donts.backend.blog`。HTTP继续使用 `/api/v1/publishing/**` 管理路径和
`/api/v1/public/blog/**`
公开路径，业务类型及数据库表名不随工程名调整。管理接口使用可信登录账号，来源仅通过KnowledgeApi公开快照读取，资源仅通过AssetApi元数据/字节读取。不会访问知识或附件的仓储实现，也不会把私人编辑自动同步到博客。

## 草稿、预览和确认

发布表单可调用 `POST /api/v1/publishing/metadata-suggestions`，以当前账号的 Bearer 会话提交 `{title, text}`。标题可为空，最多 200 个 UTF-16 码元；正文需包含可读文本，最多 16000 个码元。服务使用该账号的默认模型，返回可编辑的 `{title, summary, slug, tags}`，其中标签为最多五个名称。此调用只生成建议。草稿写入、预览和公开发布分别使用下面的接口。默认模型不可用、达到并发上限或生成失败时，客户端允许继续手动填写。

1. `GET/PUT /api/v1/publishing/site`
   读取或CAS保存完整站点资料，首次baseRevision为0。资料包含siteKey、名称、标语、身份说明、简介、版本化About正文、可选头像和外链。siteKey作为稳定公开路由，创建后不能改名；名称和其余资料可以继续保存草稿。
2. `POST /site/previews {baseRevision}`生成10分钟有效的独立站点快照。`POST /publications {previewId,operationId}`
   明确确认后才更新公开站点。保存草稿不改变公开内容。
3. `GET /sources/{documentId}`读取来源与现有发布草稿状态；`POST /posts/drafts {sourceDocumentId,baseRevision,metadata}`
   保存公开标题、slug、摘要、公开标签、置顶、封面及明确下载资源。首次baseRevision为0；私人标签和发布标签分别保存在快照中，不自动对外继承所有私人标签。
4. `POST /previews {postId,baseRevision,sourceRevision}`生成可检查预览。响应包含完整独立preview快照、资源清单、固定告警和用于鉴权预览媒体的html。
   `GET /previews/{id}`可以重新读取尚未消费且未过期的预览。
5. 确认复用`POST /publications`
   。operationId必须是客户端UUID；同账号相同操作与输入重试返回原回执，复用到不同输入返回409。确认验证发布资料修订、原文修订和站点修订，重新批量校验资源元数据；任何变化都要求重新预览。明确保存的原文、标签、公开资料、HTML投影和资源清单成为不可变发布版本。

公开版本不从私人页面重建。私人页面重命名、修改、移动或进入回收站，不会自动更新或撤回已发布内容；发布管理列表仍可撤回这份独立文章。文章首次发布冻结slug；后续编辑资料也不会悄悄改变已有网址。再次发布创建新版本并替换当前指针，旧版本保留内部记录但不再开放匿名读取。

## 撤回与站点开关

`POST /posts/{id}/withdrawals {baseRevision,operationId}`撤回文章。`POST /site/withdrawals`
使用同样输入关闭整个站点；公开站点、文章、列表、标签、搜索、feed、sitemap及媒体都会变为不可读。站点关闭递增修订，旧站点和文章预览都不能继续确认。两种撤回均校验归属、CAS和幂等输入，不删除私人原文、历史发布版本或字节。

关闭后可以保存新的站点草稿、重新预览并确认公开。公开读取只跟随站点与文章当前指针，绝不因当前内容不可见而回退到旧版本。正在进行的网络响应不等同于可撤销的缓存；所有入口使用no-store，后续请求重新判断当前状态。

## 匿名入口与资源

匿名GET路径统一为`/api/v1/public/blog/{siteKey}`：

- `/site`、`/posts`、`/posts/{slug}`、`/tags`、`/archive`、`/search`、`/feed`返回统一ApiResponse。列表采用PageResult
  (items,total,page,pageSize)，page从1开始，每页1–100，筛选后在SQL分页。空搜索返回空页。列表及搜索读取摘要时，由数据库省略正文 HTML，详情返回完整投影。
- `/feed.xml`返回RSS最新50篇；`/sitemap.xml`返回索引，`/sitemap/{page}.xml`每片100篇。XML由安全JDK
  DOM与Transformer构造，不加载外部实体或样式表。公开文章链接使用`/blog/{siteKey}/{slug}`，不同账号的相同slug不会冲突。
- `/media/{versionId}/{key}`只接受当前公开版本的独立清单key，key与私人assetId不同。不提供私人资源ID直读、重定向、签名地址或公开桶。当前指针替换、文章撤回或站点关闭后，旧媒体路径404。

正文图片、图表 PNG 预览、封面和头像按安全图片元数据白名单开放。每个 `htmlEmbed` 在正文原位置显示作品、标题和说明。预览和公开页使用同一份 `iframe srcdoc`，沿用作品高度，支持内联 SVG、CSS、JavaScript 和用户交互。普通附件、HTML 原文件和图表源文件的独立下载入口仍由 `metadata.downloadAssetIds` 控制。

公开作品采用独立沙箱来源，只启用 `allow-scripts` 并使用 `no-referrer`。子文档策略允许内联脚本、样式和内嵌媒体。父页策略限制框架导航，作品在隔离来源下离线运行。若作品开启 `externalResources` 且静态声明了外部脚本、样式、图片等资源，预览会显示 `html_external_resources_blocked` 提示，作者可在源码中内嵌所需资源后重新预览。旧快照仍可带有 `html_download_only` 提示。

博客阅读页的 HTML 图块右上角提供放大图标。查看器沿用 Mermaid 的缩放、适应窗口和关闭操作，支持双指捏合和触控板缩放，放大后可用鼠标或手指拖动查看。大图以相同的沙箱配置加载，正文里的作品可继续交互。Mermaid 图表底部可展开源码并复制。

媒体清单的 `downloadAllowed` 表示显式下载授权，`download` 只表示 HTTP
是否强制附件下载。同一资源同时作为安全图片和附件时，图片可以内联展示，明确选择后也保留下载入口；公开图片本身不自动增加附件下载入口。
`MediaBinding` 封装两种用途的判断，并拒绝无公开键却声明下载授权、强制下载却未授权的矛盾状态。

每份预览最多 100 个唯一资源，包含正文引用、封面、头像和下载集合。服务通过 `AssetApi.requireOwned` 一次核实归属，缺失或他人资源统一返回 404。准备预览时按 HTML 块声明核对文件名、类型和大小，再以当前账号读取不可变字节。重复作品只读一次。含 HTML 作品的正文投影上限是 8 MiB UTF-8，重复图按出现次数计入，超过上限返回 413。发布确认直接冻结预览。后续独立媒体请求仍按清单检查，并通过 `AssetApi.read` 验证相应资源。安全图片可以inline；其他内容始终attachment/application/octet-stream，并设置nosniff和no-store。原始二进制及XML是业务JSON包装的明确例外。

## 内容投影与存储

权威正文保存在独立JSON快照，HTML仅作只读投影。渲染使用JDK
DOM显式构造节点和安全Transformer，文字、标签、HTML字面内容由库转义，不手写HTML解析器、不执行输入HTML、不请求外链。保留原生任务、表格跨度、提示、折叠、分栏、颜色、代码和布局。内部文档链接只映射到本账号已公开的文章；无法映射则保留文字并告警。块定位使用公开哈希锚点，不把私人blockId直接放入HTML。

V14新增站点、文章草稿、预览、不可变版本、资源保留与幂等回执表。写入先锁定本账号identity行的FOR NO KEY
UPDATE，使发布资料、确认、关闭与撤回串行化；不自写分布式锁。当前公开指针与版本以归属及主体复合FK约束；资源以owner复合FK保护。版本及清单与指针更新在同一事务提交，失败不产生部分公开。预览保留引用；本批不实现预览清理、永久删除或资源GC。

[PublishingFlowTest](../../blog/src/test/java/com/donts/backend/blog/PublishingFlowTest.java)
使用真实服务/DOM与外部边界Mockito，覆盖独立预览、双修订、幂等输入、元数据/URL、清单键、私人变化冻结、站点关闭与权限。[PublishingIT](../../backend-app/src/test/java/com/donts/backend/integration/PublishingIT.java)
使用本次专用PG/Redis/S3和真实JAR验证发布、媒体、冻结、检索、feed/sitemap、撤回和关闭。局部测试已执行；真实集成结果以根代理当次报告为准，不以测试文件存在冒充验收。

## 私有发布标签目录与批量变更

`GET /api/v1/publishing/tags?q=&page=1&pageSize=50`
按当前账号全部文章草稿metadata聚合slug，返回PageResult。每项name为稳定代表名、names为同slug全部名称、count为草稿文章数；q筛选slug或全部名称。SQL先聚合/筛选再分页，total不会从截断的文章列表推导。公开标签目录仍只读取当前公开快照。

`POST /tags/changes {slug,replacement,posts:[{id,baseRevision}]}`
明确选择1..1000篇文章。replacement必须提供：同slug可改名，不同slug合并并去重，显式null删除。owner锁下先校验每篇归属、修订及原slug仍存在，再在一个事务保存全部草稿与各自revision+1；最后一项冲突也不能保存前面的修改。外归属404，任一过期修订/原标签变化409，重复文章400。当前公开指针与不可变快照不变，重新预览确认后才公开新标签，既有预览因CAS失效。PublishingTagsIT通过真实HTTP验证完整目录total、最后一项冲突全批不变、跨账号拒绝、合并/删除与已发布标签不变。


## 公开页面交付

Java 基于已确认的公开快照和存储的正文 HTML 渲染页面、分页、RSS 与 sitemap，发布和撤回无需启动外部构建器。Caddy 将公开路径转发 Java，并移除应用凭据。预览父页面来源由 Java 配置。

公开HTML使用已有Redis/Redisson的独立缓存，全应用最多20页LRU、10分钟TTL，单页UTF-8最大1MiB。超过缓存上限的文章正常完整返回，由 Java 在请求时渲染。命中直接返回完整HTML，不查数据库、不执行模板；未命中才进入原MVC查询、渲染并写回缓存。

发布、更新、文章撤回和站点撤回在事务提交后统一清空这20页缓存，回滚不清理。缓存使用本地标记隔离清理前的在途响应，没有额外数据库或Redis版本查询。当前按单Java实例运行，没有新增跨实例失效协议。预览、搜索、JSON/XML、错误、非GET及携带Authorization/Cookie的直接请求不缓存；HTML继续no-store。

既有 `/blog/{siteKey}/-/search/results.json` 是公开的原始分页 JSON，复用公开搜索服务；正式业务 API 继续使用统一包络。
