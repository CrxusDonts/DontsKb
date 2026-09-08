# DontsKb

DontsKb 是一个面向个人、支持自托管的知识工作区。它以块编辑器为核心，用页面树整理内容，通过标签、内部链接、反向链接和全文搜索连接知识，并提供附件管理、本地草稿保护与版本历史。

项目目前提供 Web 应用，采用单用户、单工作区模式，账号由部署者初始化。登录使用可撤销的 JWT 会话，支持正常关闭浏览器后恢复登录。服务端保存正式内容，浏览器保存尚未同步的本地草稿；正文以带版本的 Tiptap / ProseMirror JSON 存储在 PostgreSQL 中。

附件支持 local 与私有 S3 存储；Web 根据存储能力使用 multipart 或预签名直传，并通过短期读取地址加载图片、附件与历史资源。直传申请、完成确认及读取地址接口见[附件 API](docs/assets-api.md)。

资源文件统一按 `workspaces/<workspaceId>/assets/YYYY/MM/DD/<assetId>/original.<ext>` 存储，日期使用申请上传时的 UTC 日期，扩展名按校验后的类型生成；S3 在前面增加可选 `S3_PREFIX`。原始文件名保存在元数据中，正文只引用 `assetId`，复制块与恢复历史不会改变文件路径。开发阶段已移除旧的纯 UUID 路径支持；已有文件不会自动迁移或删除。

Agent / CLI 的服务端内容基础已提供按块读取、变更预览及幂等原子提交；接口、并发与历史规则见[文档变更 API](docs/content-changes-api.md)。CLI 和 Agent 运行时尚未提供。

## 当前功能

| 能力 | 已实现内容 |
| --- | --- |
| 块编辑 | 段落、标题、列表、任务列表、引用、代码块（支持 Mermaid 图表预览）、表格、提示块、折叠块、分隔线；文字对齐、链接与高亮控件、连续块选择、移动、缩进和拖拽 |
| 内容交换 | 选择页面的 Markdown 与附件 ZIP 导出、多文件/ZIP 导入预览与新建、Markdown 转换接口、网页与 Markdown 结构化粘贴；应用内复制保留图片、附件与内部链接，转换损失返回告警 |
| 页面组织 | 创建根页面与子页面、重命名、折叠页面树、拖拽排序与调整层级；页面子树回收站与恢复 |
| 知识关联 | 页面标签、`[[` 内部链接、反向链接，以及定位到内容块的页面大纲 |
| 搜索 | 搜索标题、标签和正文，支持中文；结果可跳转并高亮对应内容块 |
| 图片与附件 | 本地上传或私有 S3 预签名直传，上传状态与失败重试，完成校验、短期读取授权及历史资源下载 |
| 保存与恢复 | 自动保存、IndexedDB 本地草稿、重新打开后的草稿恢复、修订冲突提示与保留副本 |
| 版本历史 | 自动检查点、手动检查点、历史版本只读预览与恢复；恢复前保留当前版本 |
| 自托管运维 | 共用 HTTP Docker Compose、Cloudflare 公网代理、增量迁移；数据库与 local/S3 附件联合备份、空目标恢复及过期上传清理 |
| 身份认证 | 请求头中的 JWT、刷新凭据轮换与会话撤销；正常关闭浏览器重开保持登录，不依赖 Cookie |

### 当前阶段与边界

截至 2026-09-07，当前版本包含页面组织、版本历史、JWT 持久登录、第四阶段编辑能力及私有 S3 运维，并已加入中文界面、附件目录规则、图片签名加载、页面创建及侧栏交互改进。下文功能说明按当前代码整理；历史验收报告仅覆盖其标注的版本，不代表后续改动已经完成相同范围的验收。

当前内容格式为 `contentSchemaVersion: 5`，兼容读取旧版正文、历史快照和草稿。结构化 JSON 是正文的权威数据源，Markdown 用于内容交换。

- 当前提供 Web 端；CLI、原生移动端、Agent 接入和多人协作尚未提供。
- 本地草稿用于保护未保存修改，尚不构成完整的离线工作区；冲突需要用户选择，不会自动合并结构化正文。
- 已提供独立 Markdown 转换接口和结构化粘贴；行内代码与链接/强调冲突时保留代码和文字并返回 `LOSSY_FORMAT`。同源同工作区的应用内复制会保留图片、附件及内部链接；外部或无法识别的结构化载荷按安全 HTML/文本规则降级。已提供 选择页面的 Markdown 加附件导出、批量导入及页面回收站。导入默认创建新副本，回收站不提供永久删除。规则与限制见[导入与回收站说明](docs/imports-and-trash.md)。现有备份用于完整恢复服务。
- `040f8b8e` 已有 Chromium / WebKit 完整 local 用例和 500 段落性能证据，后续中文界面与布局改进另有专项记录。S3 与真实备份恢复已有本地 MinIO / PostgreSQL 证据；物理中文输入法、实际 Safari 应用和真实 R2 部署仍待单独验收，详细范围见下方验收结果。

阶段细节见文末的进展与验收记录。

## 登录与会话

首次使用需要初始化所有者账号，应用不开放自行注册。登录后，浏览器按用途保存两类凭据：

| 凭据 | 存放位置与用途 | 有效期 |
| --- | --- | --- |
| 访问 JWT | 仅保存在内存，通过 `Authorization: Bearer` 访问业务 API、附件签名申请及 local 文件读取 | 15 分钟 |
| 刷新凭据 | localStorage 保存刷新凭据及到期时间，用于重新获取访问 JWT；服务器仅保存其摘要 | 会话建立后固定 30 天，每次刷新轮换凭据但不延长期限 |

重新打开页面或浏览器时，应用先恢复会话，再展示私有内容。多标签页通过 Web Locks 协调刷新，因此登录需要支持 Web Locks 的浏览器、可用的本地存储，以及 HTTPS 或 localhost 访问环境。

点击 **退出登录** 时，会先处理当前编辑与上传的离开检查，再清除本机凭据、隐藏私有内容并请求撤销服务端会话；未提交的草稿保留。服务器确认撤销后，该会话中尚未过期的访问 JWT 也立即失效。网络异常时，界面会明确提示仅完成本机退出，不能据此认定远端已撤销。

认证入口统一为 `/api/v1/auth/login`、`refresh`、`logout`、`me`。业务请求和 `me` 使用访问 JWT，`refresh` 与 `logout` 使用刷新凭据作为 Bearer；旧 Cookie 登录入口已移除。受保护图片与附件先通过统一鉴权请求获取读取地址：跨源 S3 图片使用原生匿名图片请求，设置 `crossOrigin="anonymous"` 和 `referrerPolicy="no-referrer"`；local 图片、同源授权地址及附件下载使用受控 fetch / Blob。对象请求不携带应用 JWT/Cookie，退出或卸载时清理图片及临时资源。

退出会撤销应用会话并阻止申请新授权，但已签发的 S3 GET 地址仍可能有效至到期。当前读取授权默认有效 24 小时，可通过 `ASSET_READ_URL_TTL_SECONDS` 缩短；签名地址仅用于临时访问，不写入正文、浏览器持久化存储或日志。

若刷新已在服务器完成但响应永久丢失，重用旧刷新凭据会撤销会话，需要重新登录。刷新凭据的本地存储风险、多实例登录限流等部署边界见[认证发布报告](docs/superpowers/reports/2026-09-06-jwt-authentication.md)。

## 快速启动

使用 Docker Compose 在本机运行完整服务，需要 Docker 和 Compose，且 `8080` 端口可用。在仓库根目录执行：

```bash
docker compose --env-file .env.test.example up -d --build
bash scripts/smoke.sh
docker compose --env-file .env.test.example run --rm migrate corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
```

初始化命令会提示输入密码，输入时不回显。完成后访问 <http://localhost:8080>，使用刚创建的邮箱和密码登录。服务尚未就绪时，等待启动完成后再运行冒烟检查。

默认配置只将 Caddy 暴露到宿主机，数据库、API 和 Web 通过 Compose 网络通信。Compose 会等待 PostgreSQL 健康检查通过和迁移成功，再启动 API；数据库使用持久化数据卷；附件可选择 local 持久化卷或私有 S3 Bucket。

此模板使用本地 HTTP 和仅限本机的测试密钥。测试和生产共用 `compose.yaml`，通过环境文件区分；公网 HTTPS 由 Cloudflare 提供，项目不维护证书。生产需替换全部测试凭据，并保护回源链路。完整测试栈默认项目名为 `dontskb-test`，日常热更新数据库另用 `dontskb-dev`。旧开发卷已在用户授权的无数据重置中清理；今后切换项目出现空库时，应先核对项目名，不擅自删除持久卷。

## 开始使用

1. **创建与组织页面**：点击 **新建页面** 创建顶层页面；点击页面行旁的 **＋** 创建子页面，该入口在桌面悬停或键盘聚焦时显示，触屏直接显示。创建期间禁用入口，失败后可重试。新页面直接展示画布，草稿检查完成前暂时只读。拖动行右侧六点手柄排序，水平拖动调整层级。
2. **编写内容**：输入 `/` 选择内容块，选中文字打开格式工具栏。块手柄菜单支持前后插入、移动、缩进和复制块链接；正文、标题、列表、待办和引用可相互转换，连续块选区支持批量转换、复制和删除，操作可一次撤销；菜单使用方向键、Home/End 导航，Escape 返回手柄。正文中按 Escape 进入块选择模式，再用 Shift+↑/↓ 扩展连续兄弟块，Escape 返回文字编辑。Cmd/Ctrl+Shift+↑/↓ 移动当前块或选中的连续块；列表用 Tab/Shift+Tab 调整层级，代码块保留代码缩进。拖拽手柄可移动连续块和嵌套列表项，落点指示器显示目标层级。正文自动保存，看到 **已保存** 表示服务器已确认本次修改。
3. **关联知识**：在 **页面详情 → 属性** 中添加标签。输入 `[[` 并搜索已有标题可插入内部链接；在目标页面的 **反向链接** 中查看引用来源。每页最多 20 个标签，每个标签最多 64 个字符；标签独立保存。
4. **搜索与定位**：按 `Cmd/Ctrl+K` 打开搜索，通过方向键和 Enter 选择结果。右侧 **大纲** 可立即跳转到标题，并短暂高亮目标；同页定位无需等待保存或历史检查点，重复点击也会重新定位。大纲会随正文滚动标记当前位置；省略的标题可悬停查看，键盘聚焦时会展开完整文字。搜索和反向链接也支持内容块定位。
5. **添加资源**：通过斜杠菜单选择图片或附件，也可粘贴图片或拖入文件。单文件上限为 **20 MiB**，允许 PNG、JPEG、GIF、WebP、PDF、纯文本、Markdown、CSV、JSON 和 ZIP。上传尚未完成时，离开页面会提示确认。
6. **恢复内容**：在 **历史** 中创建检查点、预览并恢复旧版本。恢复会保留恢复前的内容，页面位置和标签保持不变。若出现本地草稿或保存冲突提示，可恢复草稿、保留副本或使用服务器版本。

桌面页面树支持拖动右边缘调宽并记住设置，双击恢复默认；聚焦边界后可用左右方向键微调、Home/End 调到最小或最大宽度。页面名保持单行，省略的名称可通过悬停或键盘聚焦查看，Escape 关闭提示；触屏打开页面后可在正文顶部查看完整标题。目录采用暖白整行高亮与统一层级缩进，深层页面不撑宽侧栏，顶部创建入口保持固定。标题点击只打开正文，箭头只展开或折叠；方向键浏览层级，Enter 打开聚焦页面。切换文档、正文加载失败及收起后重新展开侧栏时，目录保留展开状态与滚动位置。

输入 `/表格` 或 `/table` 插入三行三列表格，也可直接粘贴 Markdown 或网页表格。点击单元格后，浮动工具栏提供 **＋ 行 / ＋ 列**，**更多** 中可以在前方插入、切换表头、合并/拆分单元格、删除当前行列；拖动单元格边界调整列宽，Tab/Shift+Tab 在单元格间移动。宽表格在正文内横向滚动，只读历史同样保留布局。单张表格最多 100 行、100 列；Markdown 导出不保留列宽，合并单元格及复杂单元格布局会降级并返回告警。

编辑页面的面包屑下方提供吸顶工具栏：撤销/重做、正文与标题、加粗/斜体/下划线/删除线、文字色与背景高亮、链接、列表及缩进，以及表格、图片、附件、代码、Mermaid、提示块和分隔线入口。“更多”提供行内代码、清除文字格式、快捷键说明及收起工具栏；收起后可在同一位置展开。选中文字后的浮条继续提供就近操作，窄屏工具栏自动换行，菜单保持在视口内。颜色使用有限色板，默认文字色与无背景高亮可分别恢复。对齐菜单提供左、中、右对齐；光标位于表格或折叠块内时，头部显示对应操作菜单。按住 Shift 点击相邻单元格可选择合并范围，拆分后内容留在原单元格，其他单元格为空；合并和拆分可分别撤销。

正文版本 6 增加 Draw.io 图表、图片布局属性和双/三列排版，兼容读取版本 1–5 的正文、历史及草稿；旧正文不会批量重写，正常编辑写入时升级。标题单独修改保留原内容版本，历史快照保持不可变。

在正文中按 **Cmd/Ctrl+F** 或点击工具栏的放大镜打开文档内查找替换：支持普通文本匹配、区分大小写、上一处/下一处、替换当前与全部替换。Enter / Shift+Enter 在结果间跳转，Escape 关闭并返回编辑器；每次替换可以独立撤销，留空替换值会删除匹配文字。查找不跨内容块匹配，也不搜索页面标题和附件字节内容。

通过 **插入 → 折叠块** 或 `/折叠` 包裹当前内容，输入标题后使用箭头展开正文；**折叠块操作 → 取消折叠，保留内容** 可恢复为普通内容。展开状态仅属于当前浏览状态，不产生保存修订。大纲或查找定位到折叠内容时会自动展开；标题和正文继续参与搜索、内链及资源投影。Markdown 导出将折叠块展开为引用内容、忽略对齐，保留文字和资源链接并返回转换告警。

代码块可选择 40 种常用语言进行语法高亮，覆盖 Java、TypeScript、Python、Kotlin、Go、Rust、C/C++、Shell、SQL，以及 YAML、Dockerfile、Nginx、Protocol Buffers 等配置和接口格式。`ts`、`js`、`py`、`yml`、`sh` 等别名会正确识别，已有源码与语言标记保持原样。关键字、字符串、数字、类型、函数和注释使用独立配色，只读历史同样显示高亮；纯文本与未知语言不自动猜测类型，仍可手动选择语言。

代码块选择 **Mermaid**，或粘贴语言标记为 `mermaid` 的 Markdown 围栏代码，即可查看图表。已有非空 Mermaid 块默认显示图表，空块先显示源码；源码支持关键字、字符串和注释高亮。使用块顶部的 **图表 / 源码** 切换，复制按钮始终复制原始代码。只读历史中同样可以查看图表和源码，语法错误会显示提示并保留原文。渲染库按需加载，正文仍保存代码文本与语言标记；SVG 仅作为临时图片显示，图中的脚本和点击回调不执行。预览限制为 50,000 字符、500 条边，超限时仍可查看源码。

通过头部 **插入 → Draw.io 图表** 或 `/drawio` 创建图表，点击块内 **创建图表 / 编辑图表** 打开官方在线画布。完成后点 **保存并退出**；源文件（`.drawio` XML，最多 2 MiB）和 PNG 预览分别存为私有不可变附件，两份上传成功后一次更新正文引用。失败可重试，离开未完成的画布会提示确认；历史只显示预览。编辑画布需要访问 `embed.diagrams.net`，图表内容会加载到该官方嵌入页；应用凭据不传入 iframe。Markdown/ZIP 导出保留预览和源文件链接，重新导入为图片及附件，不自动还原为可编辑图表。

图片下方提供说明文字；**图片设置** 可选 25/50/75/100% 宽度、输入 20–100% 的宽度和左/中/右对齐。拖动图片边缘调宽，释放时只产生一次可撤销修改；手柄支持左右方向键，Escape 取消未完成拖动。图片说明和布局随正文保存，只读历史保留展示。

内部页面链接悬停或键盘聚焦后显示标题与摘要；可进入预览卡片、按 Escape 关闭或点击 **打开页面**。桌面直接点击链接仍导航，触屏先展示预览。预览走现有鉴权接口，退出时清除，不持久化缓存正文。

通过 **插入 → 双列排版 / 三列排版** 或 `/分栏` 将当前块放入第一列，其余列可直接输入。分栏支持预设比例、拖动分隔条和方向键调宽；**取消分栏** 按列顺序展开全部内容。700px 以下自动纵向堆叠。此能力由现有 Tiptap/ProseMirror 自行实现，没有增加分栏依赖；禁止嵌套分栏，列内粘贴另一组分栏会降级为纯文本。Markdown 导出按列顺序展开并提示布局损失。

点击图片或 Mermaid 图表可放大查看，支持 **适应窗口 / 原始大小** 和加减缩放；放大后在画布内滚动查看细节，按 Escape 或关闭按钮返回原位置。查看器复用当前临时图片授权，不持久化签名；退出登录会一并清除放大中的私有图片。

顶部导航以不透明背景完整覆盖正文栏宽度，滚动时两侧不会透出正文；面包屑与右侧操作分别对齐正文栏两端的留白，正文保持适合阅读的宽度。导航展示实际的上级页面路径与当前页面名；深层路径通过 **…** 展开，可直接返回上级页面。右侧的 **页面详情** 图标标明面板开关状态。退出登录位于左下角 **我的账号 → 退出登录**；页面列表收起后仍保留账号图标，继续使用草稿保存和上传离开保护。

粘贴网页时保留段落、列表、强调和安全链接，并清理脚本、事件属性和无关样式；网页远程图片只保留说明，不自动读取或上传。粘贴 Markdown 可生成标题、任务列表、引用和代码块；在代码块内始终按纯文本插入。选中文字后粘贴安全 URL 会为原文字添加链接。

`@dontskb/editor` 提供 `fromMarkdown` / `toMarkdown`：导入生成新的块 ID 和版本 6 JSON；表格保留行列、表头与单元格格式，原始 HTML 保留为字面文本。导出使用调用方提供的资源/页面 URL，提示块转为带类型说明的引用，文字色、高亮与下划线保留文字；转换结果附带 `UNSUPPORTED_BLOCK`、`EXTERNAL_IMAGE` 或 `LOSSY_FORMAT` 告警。导出映射可用 `./`、`../` 相对链接；导入时无法解析的相对链接只保留标签。页面导出复用这些转换规则，并将告警写入归档清单。

窄屏下通过 **展开页面列表** 和 **展开页面详情** 打开侧边面板；手机宽度下同一时间只显示一个侧边面板。可按 Escape 或点击正文区域收起，选中页面或大纲项后也会收起浮层。正文左侧预留块操作空间；手机宽度仅显示块手柄，前后插入通过手柄菜单完成。块菜单自动避让屏幕边缘，内容较多时可滚动。页面详情在桌面吸顶，标题与标签固定，长大纲和其他详情在面板内独立滚动；收起后的展开入口也保持可见。页面详情使用中文标签，左右方向键切换标签，Home/End 跳到首尾，Tab 进入对应面板。界面与辅助标签统一为中文，斜杠菜单保留英文搜索词；已有页面标题和正文不会因语言调整而改写。

### 导出与跨页面复制

点击左下角 **我的账号 → 导出 Markdown 与附件**，先搜索并勾选需要的页面，再下载 ZIP。默认不选择任何页面；“包含子页面”默认关闭，开启后按去重后的实际页面数计算范围。回收站页面不参与导出。当前页面会先提交尚未保存的修改；存在待恢复草稿、修订冲突、未完成上传或保存失败时，界面说明原因，处理后可重试。首页也可导出。导出期间避免继续编辑；归档以服务器读取的正式内容快照为准，其他标签页尚未提交的草稿不会自动包含。

ZIP 包含可读的 `README.md` 索引、`documents/<页面 ID>.md`、去重的附件原文件及 `manifest.json`。清单保留页面标题、层级、排序、标签、修订号和转换告警；页面 ID 文件名避免重名覆盖，所选页面之间的链接和附件路径转换为归档内相对链接；未选目标保留原站绝对链接并告警，不自动扩展导出范围。未选中的父页面不会出现在清单中，对应所选页面作为归档根页面。块级定位及无法完整表达的格式会报告损失。导出不修改正文或历史。

每次最多导出 **100 个页面**（包含所选子页面，去重计数），最终 ZIP 文件最多 **20 MiB**，并包含 ZIP 元数据开销。正文与附件也在打包前限制总量；单份 Markdown 最多 8 MiB、去重附件最多 100 个，确保满足导入侧限制。界面显示页面计数与大小上限，服务端再次独立检查；超限、页面失效、附件缺失或校验失败会拒绝整个下载，不静默遗漏文件。导出用于阅读和迁移当前内容，不包含版本历史、账号或会话，不能代替下方的完整运行时备份，可以通过导入预览创建新副本，但不能一键还原完整工作区状态；导入另有 20 MiB 输入、64 MiB 解压和 100 页面限制，详见[导入说明](docs/imports-and-trash.md)。

在同源同工作区内复制或剪切正文，再粘贴到另一页，会保留图片、附件和内部链接的引用；副本中的内容块获得新 ID，原页面保持原有 ID。粘贴可撤销、重做，代码块内仍按纯文本插入。跨源、跨工作区、旧版或无法识别的剪贴板载荷按安全 HTML/文本处理；剪贴板不携带临时签名地址或登录凭据。

### 编辑内容如何保存

保存状态中的 **已保存** 表示服务器已确认；**尚未同步** 表示服务器写入未成功，并提供重试入口。冲突与本地保存失败分别显示处理方式；本地草稿未完整落盘时不会显示“已保存在本机”。

正文修改先写入本机草稿，再提交到服务端。下面展示一次修改的主要路径；服务器确认后，只清理对应的草稿，保存过程中产生的新修改会继续排队提交。

```mermaid
sequenceDiagram
    autonumber
    participant Web as Web 编辑器
    participant Draft as IndexedDB 草稿
    participant API as API 服务
    participant DB as PostgreSQL

    Web->>Draft: 写入正文、标题与基础修订号
    alt 本地草稿写入失败
        Draft-->>Web: 存储错误
        Note over Web: 保留当前页面修改，提示重试草稿保存
    else 本地草稿写入成功
        Draft-->>Web: 草稿已保存
        Web->>API: 提交修改与 baseRevision
        alt 保存成功
            API->>DB: 校验修订号，事务写入正文及关联数据
            DB-->>API: 提交成功
            API-->>Web: 返回新修订号
            Web->>Draft: 清理本次已确认的草稿
            Note over Web: 没有后续修改时显示“已保存”
        else 修订冲突
            API-->>Web: HTTP 409
            Note over Web,Draft: 保留草稿，等待选择副本或服务器版本
        else 网络或服务异常
            Note over Web,Draft: 保留草稿，等待重试或重新打开后恢复
        end
    end
```

## 本地开发

### 环境要求

- Node.js **22.22 或更新版本**，以及 Corepack。
- pnpm 版本由根目录 `package.json` 固定，使用 `corepack pnpm` 执行仓库命令。
- PostgreSQL **17**，可使用本机安装或 Docker 容器。
- 使用下方 `dev:infra` 管理 PostgreSQL 和 MinIO 时，需要 Docker 引擎与 Compose。

安装依赖并启动本地基础设施：

```bash
corepack pnpm install
if [ ! -e .env ]; then
  cp .env.example .env
fi
# 在 .env 中填写 BETTER_AUTH_SECRET、JWT_SECRET 和独立的 MINIO_ROOT_PASSWORD。
# S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY 填为相同的 MinIO 用户名 / 密码。
# 不要提交此文件；POSTGRES_* 必须与 DATABASE_URL 一致。
chmod 600 .env
corepack pnpm dev:infra
```

`dev:infra` 使用独立的 `compose.dev.yaml`，在固定的 `dontskb-dev` 项目中一起启动 PostgreSQL 和 MinIO，等待就绪并幂等初始化私有 Bucket。数据库、对象存储使用各自的持久化卷；Web/API 继续在本机热更新。首次启动后执行一次迁移与所有者初始化，再启动应用：

```bash
set -a
source .env
set +a
corepack pnpm --filter @dontskb/api db:migrate
corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local
corepack pnpm dev
```

打开 <http://localhost:5173>。`dev` 自动读取根目录 `.env`，本机前后端均热更新，开发模板默认通过 S3 协议将附件存入 MinIO；显式选择 `local` 时才使用忽略提交的 `.data/assets`。Vite 将 `/api` 代理到本机 `3000` 端口；`APP_ORIGIN` 必须与浏览器实际访问的源一致。使用本机 PostgreSQL 时，先创建专用空数据库，再将 `.env` 中 `DATABASE_URL` 改为对应连接地址，其余步骤相同。开发环境不需要常驻 migrate/API/Web 容器。

日常在一个终端启动基础设施，再运行前后端热更新：

```bash
corepack pnpm dev:infra          # PostgreSQL + MinIO + 本地 Bucket 检查
corepack pnpm dev                # Web + API 热更新
```

在另一个终端查看或停止基础设施（保留数据卷）：

```bash
corepack pnpm dev:infra:status
corepack pnpm dev:infra:stop
```

`dev:db` 保留为只启动 PostgreSQL 的兼容入口，也使用根 `.env` 和同一个开发项目。`compose.dev.yaml` 是独立的本地基础设施配置，不能再与 `compose.yaml` 合并；完整部署继续使用 `compose.yaml`。

已有开发环境应对照 `.env.example` 补齐 `POSTGRES_*` 和 `MINIO_*`，保留原有密钥与数据。已有 PostgreSQL 卷不会因修改 `POSTGRES_PASSWORD` 而自动修改库内密码，连接配置应匹配现有数据库。即使只运行 `dev:db`，Compose 也会解析整个配置文件，因此仍需填写必填的 MinIO 用户名和密码。

| 本地服务 | 默认地址 | 数据 |
| --- | --- | --- |
| PostgreSQL | `127.0.0.1:54329` | `dontskb-dev_postgres-data` 卷 |
| MinIO S3 API | `http://127.0.0.1:59020` | `dontskb-dev_minio-data` 卷 |
| MinIO 控制台 | `http://localhost:59021` | 使用根 `.env` 的 `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` 登录 |

MinIO 仅绑定本机地址；镜像通过 digest 固定，用于本机 S3 联调。`MINIO_BUCKET` 默认 `dontskb-local`，允许的浏览器源由 `MINIO_CORS_ALLOW_ORIGIN` 设置（多个源用逗号分隔）。修改端口或 Bucket 时，同步应用的 S3 配置。初始化脚本只检查/创建本机 Bucket，已有对象和访问策略保持不变，不会使用应用的远程 `S3_ENDPOINT`。

开发模板默认选择以下 MinIO S3 配置。启动 MinIO **不会自动切换已有 `.env` 的存储配置或迁移附件**；请核对根 `.env`：

```dotenv
ASSET_STORAGE_DRIVER=s3
S3_ENDPOINT=http://127.0.0.1:59020
S3_REGION=us-east-1
S3_BUCKET=dontskb-local
S3_PREFIX=dev
S3_FORCE_PATH_STYLE=true
```

再将 `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` 填为本机 MinIO 的用户名/密码后启动或重启 `dev`。这些管理员凭据只用于本机开发，不能用于共享或生产环境；`.env` 中填写实际值，不使用 `${变量}` 占位，因为原生 Node 环境文件不做变量展开。已有数据的切换流程见下方说明和运维手册。MinIO 协议测试通过不等于真实 R2 验收通过。

| 环境变量 | 用途 |
| --- | --- |
| `DATABASE_URL` | API、迁移和用户初始化使用的 PostgreSQL 连接地址 |
| `APP_ORIGIN` | 浏览器访问的完整源，包含协议、主机和必要的端口 |
| `BETTER_AUTH_SECRET` | 所有者初始化和既有密码兼容使用的密钥；部署时与 `JWT_SECRET` 分开配置至少 32 字节的随机值 |
| `JWT_SECRET` | 访问 JWT 签名密钥，显式配置至少 32 字节，与上项分开 |
| `ASSET_STORAGE_DRIVER` | `local` 或 `s3`（开发模板默认 MinIO；未配置时 API 回退 local）；S3 配置、CORS、清理及恢复步骤见[运维手册](docs/operations.md#private-s3--r2-storage) |
| `ASSET_STORAGE_PATH` | 上传文件的持久化目录；模板的 `../../.data/assets` 相对于 `apps/api`，也可指定绝对路径；不是可随意清理的构建缓存 |
| `S3_ENDPOINT` / `S3_REGION` / `S3_BUCKET` | s3 模式必填的服务地址、区域与私有 Bucket；完整部署的 API 要求 HTTPS，本机 development/test 允许 HTTP 回环地址 |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | s3 模式的服务端凭据，不传给浏览器 |
| `S3_PREFIX` / `S3_FORCE_PATH_STYLE` | 可选环境前缀与寻址方式；不同环境使用独立前缀，API 未配置 path style 时为 `false`，本机 MinIO 模板为 `true` |
| `ASSET_UPLOAD_URL_TTL_SECONDS` / `ASSET_READ_URL_TTL_SECONDS` | 上传 / 读取授权有效期，默认 600 秒 / 86400 秒（24 小时）；上传范围 60–3600 秒，读取范围 60–86400 秒 |

选择 S3 时还需在 Bucket 配置与 `APP_ORIGIN` 匹配的 CORS。**切换存储驱动或前缀不会搬迁已有附件**；已有数据应按运维手册备份、恢复到新的空目标并验证后再切换。

用户初始化对相同邮箱和工作区可重复执行，但不会重置已有密码；已初始化后会拒绝设置其他所有者。应用不开放自行注册。

### 环境文件的选择

| 文件 | 用途与读取方式 |
| --- | --- |
| `.env.example` → `.env` | 本机开发，默认连接 MinIO；`dev`、`dev:infra` 自动读取根 `.env` |
| `.env.test.example` → `.env.test` | 隔离的完整 Compose 测试栈，默认 local；通过 `--env-file` 指定 |
| `.env.production.example` → `.env.production` 或 `.env.prod` | 完整部署配置，模板默认 local；实际文件保持私有，通过 `--env-file` 指定 |

`.env.prod` 是可自选的文件名，`dev` 不会因文件名带 `prod` 自动切换环境。下文统一使用 `.env.production`；实际使用 `.env.prod` 时，将所有 Compose 命令中的 `--env-file .env.production` 替换为 `--env-file .env.prod`，例如只检查配置：

```bash
docker compose --env-file .env.prod -f compose.yaml config --quiet
```

此命令仅验证配置解析，不启动服务，也不证明数据库或 S3 可连接。本机迁移和用户初始化命令仍需显式加载所选环境；完整 Compose 的 API 固定运行在 production 模式，连接数据库时应使用容器内可达的地址。

### 数据库与内容升级

数据库迁移位于 `apps/api/src/db/migrations/`，基线 `0000_init.sql` 建立完整表结构、索引、约束、搜索投影及认证会话，并创建 `pg_trgm` 扩展；增量 `0001_asset_uploads.sql` 增加直传申请表，`0002_document_trash.sql` 增加删除时间、删除批次及生命周期约束，并补齐旧回收站记录的元数据。数据库角色需要创建扩展的相应权限。此前未发布的旧迁移链已压成 `0000` 基线，旧链备份不能直接用于新基线；这段历史不构成重建现有数据库的授权。基于当前 `0000` 的数据库正常执行增量升级，重复迁移不会重置业务数据。

数据库结构版本与正文格式版本分别管理。旧版正文和历史快照仍可读取；新建正文、正文写入和历史恢复使用当前格式。仅修改标题或页面位置不会重写正文版本。旧版无版本字段的本地草稿按版本 1 处理；遇到当前客户端无法读取的较新草稿时，会保留原始数据并阻止编辑，避免覆盖。

## 技术栈与目录

### 系统架构

下图展示 Compose 部署下的主要访问关系。Web 应用在浏览器中运行，Web 容器提供静态资源；API 是同一个 NestJS 服务，内部按业务模块组织。正文、资源元数据及认证会话存入 PostgreSQL，附件文件独立存储。Cloudflare 公网入口由部署者在仓库之外配置。

```mermaid
flowchart TB
    Web["浏览器中的 Web 应用<br/>React · Tiptap<br/>访问 JWT 仅存内存"]
    Draft[("浏览器 IndexedDB<br/>未同步的本地草稿")]
    Refresh[("浏览器 localStorage<br/>刷新凭据与到期时间")]
    Web <-->|"草稿写入与恢复"| Draft
    Web <-->|"登录恢复与凭据轮换"| Refresh

    subgraph Server["自托管服务 · Docker Compose"]
        Caddy["Caddy<br/>同源访问入口"]
        Static["Web 容器<br/>静态资源"]
        API["NestJS API<br/>身份验证 · 知识<br/>搜索 · 资源"]
        DB[("PostgreSQL<br/>正文 · 关系 · 搜索 · 历史<br/>资源元数据 · 认证会话")]
        Assets[("local 附件卷<br/>图片与文件原始内容")]

        Caddy -->|"页面与静态资源请求"| Static
        Caddy -->|"/api/* · /health/*"| API
        API -->|"Drizzle / SQL"| DB
        API -->|"local 模式 · 资源文件读写"| Assets
    end

    S3[("私有 S3 / R2 Bucket<br/>不可变原始字节")]
    API -->|"s3 模式 · 授权签名 / 完成校验读取"| S3
    Web -->|"短期 PUT / GET 对象授权 · 无应用 JWT/Cookie"| S3
    CF["Cloudflare<br/>公网 HTTPS 入口"]
    Web -->|"公网同源请求 · HTTPS"| CF
    CF -->|"HTTP 回源 · 部署侧保护链路"| Caddy
    Web -->|"本机完整栈 · HTTP"| Caddy
```

浏览器通过带 Bearer 的 API 请求访问正式内容；API 同时检查 JWT、服务端会话与当前工作区成员关系。Compose 仅暴露 Caddy 的 HTTP 入口；本机热更新开发由 Vite 提供前端入口及 `/api` 代理，不经过 Caddy。

### 私有附件直传与读取

S3 模式下，API 授权并验证文件，浏览器直接与对象存储传输字节。上传成功不等于附件可用，必须通过完成接口的内容校验才能引用；local 模式仍由 API 接收 multipart 上传并鉴权返回文件。

```mermaid
sequenceDiagram
    participant Web as Web 应用
    participant API as API 服务
    participant DB as PostgreSQL
    participant S3 as 私有对象存储

    Web->>API: Bearer 鉴权，申请上传
    API->>DB: 保存 pending 上传申请
    API-->>Web: 短期 PUT URL 与必需请求头
    Web->>S3: PUT 原始字节，不携带应用 JWT/Cookie
    S3-->>Web: 对象创建成功
    Web->>API: Bearer 鉴权，确认上传完成
    API->>S3: HEAD / GET 校验大小、内容与 SHA-256
    API->>DB: 事务创建 active 附件，申请标记 completed
    API-->>Web: 返回可引用的附件元数据
    Web->>API: Bearer 鉴权，申请读取地址
    API-->>Web: 短期 GET URL
    Web->>S3: GET 原始字节，不携带应用 JWT/Cookie
    S3-->>Web: 文件内容
    Note over Web: 跨源 S3 图片直接加载；local / 同源图片和附件下载使用 Blob
```

图中展示成功路径；PUT 绑定 `Content-Type` 和 `If-None-Match: *`，禁止覆盖已有对象。校验失败的上传不能激活，过期未完成申请通过显式清理命令处理。图片加载失败时最多自动刷新一次授权，仍失败则显示手动重试入口；同一签名地址重新返回时也会触发原生图片重载。接口与失败行为见[附件 API](docs/assets-api.md)。

### 技术选型

| 层次 | 技术与职责 |
| --- | --- |
| Web | React 19、Vite、TanStack Router / Query；Dexie 管理草稿，Web Locks 协调跨标签页的会话刷新 |
| 编辑器 | Tiptap 3 / ProseMirror；共享内容结构、版本校验和内容投影 |
| API | NestJS 12、Express 5、jose JWT；分层处理知识、搜索、资源与身份；Better Auth 仅保留初始化/密码兼容 |
| 数据库 | PostgreSQL 17、Drizzle ORM；保存正文、页面关系、搜索数据与历史快照 |
| 接口契约 | OpenAPI、openapi-typescript、openapi-fetch；Web 通过公开 HTTP API 访问数据 |
| 工程与部署 | pnpm workspace、Turborepo、TypeScript、Vitest、Playwright、Docker Compose、Caddy |

### 项目结构

```text
apps/
  web/
    src/
      features/         登录与会话、编辑器、页面、工作区、搜索与附件交互
      styles/           工作区样式与设计变量
    tests/unit/         组件、交互、状态与客户端测试
    tests/e2e/          真实服务环境下的 Playwright 测试及专用辅助
    tests/support/      模拟浏览器环境与公共准备
  api/
    src/
      modules/
        identity/       JWT 签发、刷新轮换、会话撤销与当前用户上下文
        knowledge/      页面、页面树、标签、链接与版本历史
        search/         搜索查询与 PostgreSQL 搜索适配
        exports/        选中页面的 Markdown 与附件导出
        imports/        Markdown/ZIP 预览、资源映射与批量新建
        assets/         本地上传、S3 直传授权、完成校验与私有读取
      db/               Drizzle 表定义、数据库连接与迁移
      scripts/          过期上传清理 CLI 入口
    scripts/            所有者初始化与 OpenAPI 生成
    tests/              unit、http、integration、artifact 和 support
packages/
  editor/               内容格式、版本迁移、块操作、Markdown 转换与投影
  api-client/           OpenAPI 契约与类型化 HTTP 客户端
  shared/               共享类型
  */tests/              按需提供包级 unit 测试与 fixtures，不混入 src
ops/                    Caddy 配置与运维镜像
scripts/                开发测试入口、冒烟检查、local/S3 备份与恢复
tests/                  工具配置与运维脚本测试
docs/                   运维手册、设计、计划与验收记录
```

知识、搜索、资源和身份模块均按 `interfaces/http`、`application`、`domain`、`infrastructure` 分离 HTTP 接口、应用流程、领域规则与具体存储实现。测试与 `src` 平级；API 的模拟 HTTP、真实数据库和构建产物测试分别执行。

### 应用与共享包的关系

实线表示工作区包依赖，虚线表示由 API 生成接口契约与客户端类型。`packages/editor` 同时供前后端使用，保证编辑器内容与服务端校验使用同一套格式定义；`packages/shared` 提供文档、用户、工作区标识和用户上下文类型。

```mermaid
flowchart TB
    Web["apps/web<br/>浏览器应用"]
    API["apps/api<br/>NestJS 服务"]
    Client["packages/api-client<br/>HTTP 客户端与接口类型"]
    Editor["packages/editor<br/>内容格式与编辑器能力"]
    Shared["packages/shared<br/>共享标识与上下文类型"]

    Web --> Client
    Web --> Editor
    API --> Editor
    API --> Shared
    API -.->|"生成 OpenAPI 与类型"| Client
```

Web 通过 HTTP 调用 API；图中的共享包依赖不代表在浏览器中运行后端服务。Markdown 作为交换格式由共享编辑器包转换；当前正文的权威数据源仍是数据库中的结构化 JSON。

### 数据模型：页面与知识关联

以下 ER 图按 [Drizzle 表定义](apps/api/src/db/schema.ts) 绘制，只列出关键字段。`PK` 表示主键，`FK` 表示参与数据库外键；未标记 `FK` 的逻辑引用不具有数据库外键约束。实线表示标识关系（父实体键参与子实体主键），虚线表示非标识关系。

```mermaid
erDiagram
    direction LR
    documents |o..o{ documents : "父页面与子页面"
    documents ||--o{ document_tags : "页面标签"
    tags ||--o{ document_tags : "标签关联"
    documents ||..o{ document_links : "链接来源"
    documents |o..o{ document_links : "链接目标（逻辑引用）"
    documents ||--o| document_search : "搜索投影"

    documents {
        uuid id PK
        uuid workspace_id FK "父子关系作用域"
        uuid parent_id FK "可空；同工作区父页面"
        text title
        jsonb content "结构化正文"
        integer revision "并发写入修订号"
        text status "active 或 trashed"
        timestamp trashed_at "删除时间，可空"
        uuid trash_batch_id "同次删除批次，可空"
    }
    tags {
        uuid id PK
        uuid workspace_id FK
        text normalized_name "工作区内唯一"
    }
    document_tags {
        uuid document_id PK, FK
        uuid tag_id PK, FK
    }
    document_links {
        uuid source_document_id FK
        text source_block_id
        uuid target_document_id "逻辑引用，无外键"
        text target_block_id "可空"
    }
    document_search {
        uuid document_id PK, FK
        text body_text
        jsonb blocks "内容块定位数据"
        tsvector search_vector
    }
```

页面的父子关系使用 `(workspace_id, parent_id)` 复合外键，限定父页面位于同一工作区。`documents.workspace_id` 本身没有指向 `workspaces` 的外键。内部链接保留来源内容块与目标位置，反向链接从同一张 `document_links` 表查询；搜索数据由正文派生。

### 数据模型：附件与版本历史

附件原始字节保存在 local 文件系统或私有 S3 对象存储中；数据库保存包含工作区、UTC 日期和附件 ID 的相对存储键，S3 环境前缀只由存储配置决定。附件 ID 本身仍为 UUID。上传申请保存在 `asset_uploads`，完成内容校验后才能成为 active 附件；历史版本保存独立的正文快照。

```mermaid
erDiagram
    documents ||--o{ document_asset_references : "内容块引用"
    assets ||--o{ document_asset_references : "被页面使用"
    documents ||..o{ document_versions : "历史快照"
    asset_uploads |o..o| assets : "完成后同 ID（逻辑关联）"

    documents {
        uuid id PK
        uuid workspace_id FK
        integer content_schema_version "正文格式版本"
        integer revision "当前修订号"
    }
    assets {
        uuid id PK
        uuid workspace_id FK
        uuid uploaded_by FK "上传用户"
        text storage_key UK "工作区 / 日期 / 附件路径，无 S3 前缀"
        text sha256 "文件校验值"
    }
    asset_uploads {
        uuid id PK "完成后用作附件 ID"
        uuid workspace_id FK
        uuid uploaded_by FK
        text storage_key UK "申请时生成，完成后保持不变"
        integer expected_size "声明大小，完成时校验"
        timestamp expires_at "上传授权到期时间"
        text status "pending 或 completed"
    }
    document_asset_references {
        uuid workspace_id FK "复合外键组成部分"
        uuid document_id PK, FK
        text block_id PK
        uuid asset_id PK, FK
    }
    document_versions {
        uuid id PK
        uuid workspace_id FK "复合外键组成部分"
        uuid document_id FK
        uuid actor_id FK "操作用户"
        integer revision "快照对应修订号"
        integer content_schema_version
        jsonb content "不可变正文快照"
    }
```

附件引用通过两组含 `workspace_id` 的复合外键关联页面和资源，历史版本也通过复合外键关联页面。`block_id` 定位 JSON 正文中的内容块，数据库没有独立的内容块表；历史正文中的资源引用随快照保留，`document_asset_references` 记录当前页面的引用。

`asset_uploads` 与 `assets` 没有数据库外键：直传完成时应用使用同一 ID 创建附件；pending 申请尚无附件，local 上传也不创建直传申请。因此图中两端均为可选关系。

### 数据模型：认证会话

JWT 会话关联用户与密码记录，初始迁移包含 `auth_sessions` 和 `auth_refresh_tokens`。一个会话关联历次轮换凭据的摘要，旧凭据的使用记录用于检测重放。

```mermaid
erDiagram
    user ||..o{ account : "登录凭据"
    user ||..o{ auth_sessions : "登录会话"
    auth_sessions ||..o{ auth_refresh_tokens : "轮换凭据记录"

    user {
        uuid id PK
        text email UK
    }
    account {
        uuid id PK
        uuid user_id FK
        text password "已有密码哈希"
    }
    auth_sessions {
        uuid id PK
        uuid user_id FK
        timestamp expires_at "固定会话期限"
        timestamp revoked_at "可空；撤销时间"
    }
    auth_refresh_tokens {
        uuid id PK
        uuid session_id FK
        text digest UK "刷新凭据摘要"
        timestamp used_at "可空；首次使用时间"
    }
```

刷新操作在事务中锁定会话、标记旧凭据已使用并写入新摘要；重用已使用的凭据会撤销整条会话。数据库不保存访问 JWT 或刷新凭据原文。旧 `session`、`verification` 表保留兼容，但不再用于公开 Cookie 登录。

工作区归属由 `workspaces` 和 `workspace_members` 管理。成员表的 `user_id` 唯一，一个用户最多关联一个工作区；每次业务鉴权重新读取成员关系，表结构不代表已开放多人协作。

## 检查与测试

小改动先运行对应测试文件或 `corepack pnpm test:changed` / `corepack pnpm check:changed`。这两个入口选择未提交改动涉及的包及消费者；根级运维脚本仍单独运行 `test:backup` / `test:tooling`。已经提交的改动需显式指定 Git 比较基点，详见[按影响范围验证](docs/testing-and-environments.md#按影响范围验证)。

跨包交付和发布前的统一验证入口：

```bash
corepack pnpm verify
```

`verify` 依次运行包级测试、类型检查、构建、Node 产物启动、备份逻辑和工具配置检查。产物检查复用刚构建的结果，不再重复构建；测试和类型检查始终真正执行。工具配置检查需要 Docker CLI 与 Compose，但不需要容器引擎运行。`test:docker`、真实数据库、浏览器和备份恢复演练另行执行。

| 单独执行 | 范围 |
| --- | --- |
| `corepack pnpm test:changed` / `check:changed` | 未提交改动及其消费者的测试 / 类型检查 |
| `corepack pnpm test:unit` | 包级单元、组件与进程内 HTTP 测试，无需数据库 |
| `corepack pnpm check` / `corepack pnpm build` | 类型检查 / 构建 |
| `corepack pnpm test:artifact` | 构建并启动实际 Node API 产物 |
| `corepack pnpm test:backup` / `corepack pnpm test:tooling` | 备份逻辑 / 测试入口、目录及 Compose 配置 |
| `corepack pnpm test:docker` | Docker 引擎和已构建的 `MIGRATION_TEST_IMAGE`；验证非 root 迁移工具完全断网可用 |
| `corepack pnpm test:integration` / `corepack pnpm test:auth` | 分别使用专用 PostgreSQL 数据库执行集成 / 认证测试 |
| `corepack pnpm test:e2e:chromium` / `corepack pnpm test:e2e:webkit` | 分别访问独立环境执行浏览器验收 |
| `corepack pnpm test:restore` | 使用两份专用数据库、附件目录和 PG 工具执行真实恢复演练 |

日常不必重复全量检查；若需要连构建也明确绕过缓存：

```bash
CI=true TURBO_FORCE=true corepack pnpm exec turbo run check --force
CI=true TURBO_FORCE=true env -u DATABASE_URL corepack pnpm exec turbo run test --force
CI=true TURBO_FORCE=true corepack pnpm exec turbo run build --force
```

普通测试不依赖数据库；上方强制测试示例额外移除 `DATABASE_URL`。真实数据库测试通过根入口显式读取 `TEST_DATABASE_URL`，不会回退到日常数据库。作为入口的专用测试库需手动创建并迁移；初始结构回归还会创建、迁移并删除它自己随机命名的临时数据库，需要测试角色具备 CREATEDB 权限，不会删除作为入口的测试库或其他数据库。完整目录和执行入口见[测试与环境说明](docs/testing-and-environments.md)。

修改 API 契约后，重新生成 OpenAPI 和客户端类型，并检查生成差异：

```bash
corepack pnpm --filter @dontskb/api openapi:generate
```

### PostgreSQL 集成测试

集成测试会写入测试数据，必须使用**独立的一次性数据库**。例如，在未占用的 `54330` 端口启动内存存储的测试实例：

```bash
validation_db="dontskb-validation-$(date +%Y%m%d%H%M%S)"
docker run -d --name "$validation_db" --tmpfs /var/lib/postgresql/data -e POSTGRES_USER=dontskb -e POSTGRES_PASSWORD=dontskb -e POSTGRES_DB=dontskb -p 127.0.0.1:54330:5432 postgres:17-alpine
docker exec "$validation_db" pg_isready -U dontskb -d dontskb
```

等待 `pg_isready` 报告接受连接后执行：

```bash
DATABASE_URL=postgres://dontskb:dontskb@localhost:54330/dontskb corepack pnpm --filter @dontskb/api db:migrate
TEST_DATABASE_URL=postgres://dontskb:dontskb@localhost:54330/dontskb corepack pnpm test:integration
```

测试涵盖空库初始化、写入后重复迁移的幂等性、页面树与并发写入、标签、搜索、资源引用、历史恢复及内容版本兼容。上方容器初始化的测试角色满足 CREATEDB 要求；使用自建 PostgreSQL 时需另行确认测试权限，不要将其照搬到生产角色。认证集成还需在另一份全新迁移的专用库设置 `TEST_DATABASE_URL` 并执行 `corepack pnpm test:auth`；常规无数据库测试通过不代表这些用例已执行。

### 迁移镜像断网验证

先在仓库根目录构建迁移镜像，再指定该镜像运行测试：

```bash
docker build --target migrate -f apps/api/Dockerfile -t dontskb-migrate-check .
MIGRATION_TEST_IMAGE=dontskb-migrate-check corepack pnpm test:docker
```

构建需要下载依赖；测试阶段以 `--network none` 运行临时容器，确认非 root 用户能使用构建时缓存的固定版本 pnpm 和 Drizzle，结束后清理自己创建的容器。此测试不连接数据库，不等同于真实迁移或完整 Compose 启动验收。

### 浏览器验收

Playwright 默认使用 Chromium，访问 `http://localhost:8080`，不会自动启动服务。先安装测试浏览器：

```bash
corepack pnpm --filter @dontskb/web exec playwright install chromium webkit
```

使用全新 Compose 项目启动服务，确保 `8080` 端口可用，并初始化测试账号：

```bash
acceptance_project="dontskb-acceptance-$(date +%Y%m%d%H%M%S)"
docker compose --env-file .env.test.example -p "$acceptance_project" up -d --build
bash scripts/smoke.sh
docker compose --env-file .env.test.example -p "$acceptance_project" run --rm -e NODE_ENV=test -e E2E_PASSWORD=dontskb-local-test migrate corepack pnpm --filter @dontskb/api user:bootstrap --email owner@dontskb.local --password-env E2E_PASSWORD
E2E_EMAIL=owner@dontskb.local E2E_PASSWORD=dontskb-local-test corepack pnpm test:e2e:chromium
```

环境变量传入密码的方式仅在 `NODE_ENV=test` 下可用。每个引擎使用独立的新项目、数据库和附件目录；WebKit 使用另一套新环境执行 `corepack pnpm test:e2e:webkit`，同时运行需区分端口和 `E2E_BASE_URL`。不得复用已写入固定名称页面的测试库。使用已有测试账号时，必须提供其原始密码。登录辅助只对真实 429 按 `Retry-After` 有界等待，不重试 401、5xx 或业务写入，也不修改生产限流。

使用本机 API 和 Vite 时，设置 `E2E_BASE_URL=http://localhost:5173`。当前用例覆盖编辑保存、写作控件、连续块操作、结构化剪贴板、选区与排版、页面组织、长文档、草稿与冲突恢复、版本历史及无 Cookie 持久登录/退出。local 附件测试核对 Bearer、无 Cookie、下载文件名与字节；`direct-assets.spec.ts` 在独立 S3 环境验证直传、私有读取与过期后重签，在 local 环境明确跳过。长文档功能测试不等同于性能验收。认证测试关闭 trace/HAR，断言及直接 API 调用使用凭据安全诊断；不要把令牌、storage 原值或完整请求头写入日志。

开发服务器还提供无需登录或数据库的布局夹具，可单独检查页面创建、块状态、侧栏和图片加载：

```bash
E2E_LAYOUT_FIXTURE=true E2E_BASE_URL=http://localhost:5173 E2E_BROWSER=chromium \
  corepack pnpm --filter @dontskb/web exec playwright test \
  editor-controls-layout.spec.ts editor-block-states.spec.ts page-creation-layout.spec.ts \
  sidebar-layout.spec.ts signed-images-layout.spec.ts mermaid-layout.spec.ts \
  outline-layout.spec.ts workspace-polish-layout.spec.ts header-syntax-layout.spec.ts
```

将 `E2E_BROWSER` 改为 `webkit` 可检查另一引擎。这些用例使用真实组件、内存 API 或临时图片服务，不代替真实 S3 上传、数据库保存或真机输入法验收；详见[测试与环境说明](docs/testing-and-environments.md#数据库和浏览器隔离)。

### 已记录的验收结果（按提交区分）

[2026-09-06 第四阶段与私有附件本地验收](docs/superpowers/reports/2026-09-06-phase4-r2-local-acceptance.md) 汇总了该阶段代码 `040f8b8e` 的结果，并区分此前未受最终编辑器修复影响的专项证据：

| 验证层次 | 已记录结果与对应范围 |
| --- | --- |
| 主分支无缓存验证 | `040f8b8e` 677 项常规测试通过，test/check/build 共 14/14 tasks 通过 |
| Node 产物与镜像 | `040f8b8e` 生产 API 产物 4/4；非 root API 镜像启动并发出实际 SDK S3 签名请求；迁移镜像断网验证 1/1 |
| local 完整浏览器 | `040f8b8e` Chromium、WebKit 各 19/19 通过，各跳过 2 项 S3 专用用例；每个引擎使用新环境 |
| 500 段落性能 | `040f8b8e`三轮测量均满足输入 / 选区 / 滚动 50 / 50 / 33 ms 的 p95 门槛 |
| PostgreSQL 与运维专项 | `0d1d70a2`：业务集成 38 项、认证 13 项、备份 12 项、工具 18 项通过 |
| S3 浏览器与真实恢复 | `0d1d70a2`：本地 MinIO 直传 / 私有读取每引擎 2/2；真实 PG + S3 备份、空目标恢复、清理竞争/重试及旧 local 归档恢复通过 |
| 完整 Compose 基线 | 较早的[开发环境报告](docs/superpowers/reports/2026-09-06-development-environment-reset.md) 记录完整栈构建、迁移及 Caddy 健康启动；不等同于最新 S3 代码的完整 Compose 重验 |

后续[写作界面交互检查](docs/superpowers/reports/2026-09-06-writing-interaction-review.md) 记录中文界面、块菜单、窄屏面板和页面详情键盘操作的验收：Web 321 项测试、类型检查与构建通过，Chromium / WebKit 各 8 项布局专项通过。这是 `07e59e99` 对应的改进记录，尚不覆盖当前工作区后续的侧栏调宽、新创建入口、图片原生加载及附件路径调整。

这些是相应提交和隔离环境的历史验收记录，不代表每次文档更新都重跑测试。性能测量使用 Apple M4 / 24 GiB、Chromium、500 个普通段落，计量 event-to-next-rAF，不代表真实绘制时延或所有长文档场景。S3 证据来自 MinIO，真实 R2 的 CORS、签名与部署仍待验收；物理中文输入法和实际 Safari 应用也需单独验证。React `act`、Dexie teardown 和前端大包警告仍保留。

## 生产部署与数据恢复

生产环境与测试共用 [compose.yaml](compose.yaml)，参考 [.env.production.example](.env.production.example) 配置公开访问源、数据库凭据、相互独立的 `BETTER_AUTH_SECRET` / `JWT_SECRET` 和宿主机备份目录，然后通过 `docker compose --env-file .env.production up -d --build` 启动。入口仅暴露 Caddy 的 HTTP 端口，认证使用 Header JWT；持久化数据库和附件，不维护证书或 Cookie 会话。公网 HTTPS 由 Cloudflare 提供，HTTP 回源链路及源站访问控制由部署侧负责。

完整操作步骤见[生产运维手册](docs/operations.md)，包括首次部署、所有者初始化、维护窗口、容器备份和恢复演练。

已提供 [GitHub Actions 自动部署](.github/workflows/deploy-production.yml)：推送 `main` 后先执行发布检查，再通过 SSH 更新已初始化的 Ubuntu 环境。部署会在迁移前暂停 API 并联合备份 PostgreSQL 与 R2；生产配置和持久化目录保留在服务器，失败不会自动回滚数据库。凭据配置、服务器目录和重试说明见[自动部署运维说明](docs/operations.md#github-actions-production-deployment)。

备份由 PostgreSQL 转储、附件字节和带 SHA-256 校验的清单组成。local 模式保存完整附件目录；S3 模式按数据库中的 active 附件清单读取对象，包括仅被历史版本引用的附件，不包含 pending 上传或 Bucket 中的无关对象。备份期间暂停 API 写入、上传完成确认及清理，并停止其他 Bucket 写入者。

```mermaid
flowchart TB
    Pause["维护窗口：暂停 API 写入"] --> Backup["执行备份脚本"]
    DB[("PostgreSQL")] -->|"数据库转储"| Backup
    Local[("local 附件目录")] -->|"local 模式：复制完整目录"| Backup
    S3[("私有 S3 对象存储")] -->|"s3 模式：读取 active 附件并校验"| Backup
    Backup --> Archive["备份目录<br/>database.dump · assets/<br/>manifest.json"]
    Archive --> Resume["备份完成后恢复源服务写入"]
    Archive -->|"需要恢复时"| Verify["校验文件清单、SHA-256<br/>数据库与附件目录 / S3 前缀为空"]
    Verify --> Restore["恢复数据库与附件到空目标<br/>S3 使用条件创建并读回校验"]
    Restore --> Start["运行迁移<br/>启动恢复后的服务"]
```

图中展示成功路径；备份失败后也需要显式重启源 API，保留诊断信息再排查。

本机和 Compose 运维容器使用同一套脚本：

```bash
node scripts/backup.mjs --output /new/backup/directory
node scripts/restore.mjs --input /existing/backup/directory
```

备份使用 `DATABASE_URL` 和 `ASSET_STORAGE_DRIVER`；恢复使用 `RESTORE_DATABASE_URL` 和独立的 `RESTORE_ASSET_STORAGE_DRIVER`：

| 存储模式 | 备份源配置 | 恢复目标配置 |
| --- | --- | --- |
| local（默认） | `ASSET_STORAGE_PATH` | `RESTORE_ASSET_STORAGE_PATH`，目标目录不存在或为空 |
| s3 | `S3_*` 服务地址、区域、Bucket、凭据与可选前缀 | 显式设置 `RESTORE_S3_*`，目标前缀为空，不继承源配置 |

可通过 `PG_BIN_DIR` 指定兼容的 PostgreSQL 17 客户端工具。Compose 恢复使用私有恢复环境文件和新项目，该文件的 `DATABASE_URL` 映射为恢复命令的 `RESTORE_DATABASE_URL`；恢复后启动 API 前，将其普通存储配置指向已验证的恢复目标。当前规范路径的归档支持 local 与 S3 间恢复；恢复到 S3 时要求 `workspaces/<workspaceId>/assets/YYYY/MM/DD/<assetId>/original.<ext>` 存储键，旧纯 UUID 键会在写入前被拒绝。local 文件复制不负责升级数据库中的旧键，不能据此认定旧附件已兼容当前 API。

数据库备份包含认证会话和刷新凭据摘要。部署密钥不在备份中，需要独立保管；浏览器内存中的访问 JWT 和 localStorage 中的刷新凭据原文也不属于此备份。

恢复仅接受空数据库，以及不存在或为空的 local 附件目录或空 S3 前缀。写入前校验清单与文件，S3 对象采用条件创建并读回校验；数据库与对象存储没有跨系统事务，失败可能保留部分目标数据，需保留现场并改用新的空目标。**恢复目标不要预先运行迁移或用户初始化**；恢复成功后再启动迁移与应用。真实 PostgreSQL 恢复冒烟测试的准备及执行方式见运维手册。

### 过期上传清理

S3 上传申请过期超过 60 秒后，运维 CLI 可清理仍为 pending 的申请及其对象。先预览一批候选：

```bash
docker compose --env-file .env.production --profile operations run --rm operations \
  node scripts/cleanup-uploads.mjs --dry-run
```

确认后将 `--dry-run` 改为 `--execute`。每次最多处理 100 项；执行时重新选取并锁定记录，与上传完成操作协调，不清理 active 附件或历史资源。当前没有自动定时任务，local 模式拒绝执行此清理；不要在备份或恢复窗口运行。详细行为见[运维手册](docs/operations.md#explicit-expired-upload-cleanup)。

## 项目文档

| 文档 | 内容 |
| --- | --- |
| [编码代理协作指南](AGENTS.md) | 项目职责、实现边界、验证命令、数据保护与交付约定 |
| [生产运维手册](docs/operations.md) | HTTP 部署、私有 S3 配置、local/S3 备份恢复与过期上传清理 |
| [附件 API](docs/assets-api.md) | 存储能力、直传申请、完成校验、私有读取与错误响应 |
| [第四阶段与私有附件本地验收](docs/superpowers/reports/2026-09-06-phase4-r2-local-acceptance.md) | `040f8b8e` 的双浏览器、性能、容器及 S3 运维证据与限制 |
| [写作界面交互检查](docs/superpowers/reports/2026-09-06-writing-interaction-review.md) | 中文界面、块菜单、窄屏面板及键盘操作的专项验收 |
| [测试与环境说明](docs/testing-and-environments.md) | 独立测试目录、隔离数据库/浏览器、统一 Docker 配置与安全诊断 |
| [开发环境重置报告](docs/superpowers/reports/2026-09-06-development-environment-reset.md) | 初始迁移基线建立时的完整 Docker、Chromium 与本地 main 验收 |
| [JWT 认证发布报告](docs/superpowers/reports/2026-09-06-jwt-authentication.md) | 持久登录、会话撤销、双浏览器与本地 main 集成证据及限制 |
| [产品与架构设计](docs/superpowers/specs/2026-09-05-dontskb-product-architecture-design.md) | 产品方向、系统边界和设计约束，包含尚未实现的目标 |
| [第二阶段：知识组织](docs/superpowers/reports/2026-09-05-phase-2-knowledge-organization.md) | 页面树、标签、内部链接、反向链接与搜索验收 |
| [第三阶段：资源与运维](docs/superpowers/reports/2026-09-05-phase-3-assets-and-operations.md) | 附件、版本历史、备份恢复与跨浏览器验收 |
| [第四阶段：编辑体验](docs/superpowers/reports/2026-09-05-phase-4-editor-quality.md) | 内容版本、写作控件、连续块操作、Markdown 与剪贴板的实现及验收过程 |
| [导出与剪贴板实施计划](docs/superpowers/plans/2026-09-07-portability-clipboard.md) | Markdown 加附件导出与应用内结构化复制 |
| [导出与剪贴板验收](docs/superpowers/reports/2026-09-07-portability-clipboard.md) | 内容导出、原生复制粘贴与验证范围 |
