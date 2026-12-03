# 架构

[文档导航](README.md) · [客户端与后端边界](client-backend-boundary.md)

## 唯一业务后端

DontsKb 是完整产品 monorepo，backend/ 是 Java25/SpringMVC 模块化单体。后端八模块为 common、identity、asset、knowledge、capture、blog、agent、backend-app；PostgreSQL/Flyway/MyBatis-Plus 保存权威业务状态，Redis/Redisson 支撑会话与临时协调，S3 保存不可变私有字节。Java 模块、事务和维护细节以backend/docs/architecture.md、backend/docs/operations.md 为准。

```mermaid
flowchart LR
  Clients[Web / Tauri / CLI / 扩展] --> Entry[统一网页入口]
  Entry --> API[Java Spring MVC API]
  Entry --> Reader[Java 博客页面]
  Reader --> API
  API --> PG[(PostgreSQL / Flyway)]
  API --> Redis[(Redis)]
  API --> S3[(私有 S3)]
```

## 客户端职责

- apps/web 保留编辑器、页面树、收集、发布、偏好、设备授权及个人 Agent。`features/shell/app-shell.tsx` 提供侧栏、顶栏、右侧面板与移动抽屉的布局插槽。`shared-shell.tsx` 复用账户菜单、快捷键和 Agent 面板，`shell-commands.ts` 生成公共导航与主题命令。`WorkspaceShell` 装配文档相关功能，`WorkspaceAppFrame` 为独立页面提供外壳；两者不再分别维护公共命令表。`DocumentWorkspaceHost` 保持外壳挂载，文档模块继续负责草稿、保存与离开保护。
- packages/editor 是本地 Tiptap 模型、Markdown 与编辑操作；本地编辑版本与 Java schemaVersion=4 传输封装分离。document-contract 只做明确适配，不建立第二套服务端兼容协议。
- packages/api-client 保存唯一 Java OpenAPI 镜像与生成类型；backend-client 统一业务 envelope，附件原始下载保留二进制。
- packages/sdk 通过根入口 `@dontskb/sdk` 导出 `createClient` 及客户端类型；apps/cli 与浏览器扩展使用同一协议和既有 java-v1 存储命名空间，不认领旧凭据或待发送队列。
- backend/blog/frontend 在打包时构建博客浏览器资源；Java 渲染已发布快照与预览并提供资源，Caddy 代理公开路径时去除应用凭据。原生壳只承接安全存储、文件、桥接和系统集成，不运行后端。无生产消费者的旧 `blog-content` 渲染包已移除。

## Feature 内部组织与公开入口

文件按共同变化的功能归组，组件、控制器、API 与相关类型可以共置，不按扩展名拆成全局目录。

| Feature | 内部功能组 |
| --- | --- |
| editor | clipboard、menus、toolbars、node-views、selection、insertion |
| documents | editing、history、references、tags、creation |
| captures | composing、listing、detail、workflow |
| personal-agent | conversation、runtime、settings、approval，以及 composer、messages、proposals、code |
| workspace | tree、panels、navigation；页面与外壳入口留在根部 |

跨 feature 使用的具体模块列在 `apps/web/feature-boundaries.json`，内部实现不能自动成为新的公开入口。直接模块入口限制跨 feature 耦合，也避免文案等轻量逻辑经由组件文件引入无关运行时依赖。例如 `AgentSelection` 独立于会话组件，收集卡片文案独立于卡片 UI；不使用全量聚合导出。

Web 和原生编辑器通过 `@dontskb/editor` 复用命令和正文契约。浏览器专用实现通过 `@dontskb/editor/browser/*` 按需导入，包括剪贴板编码、HTML 隔离预览和图表渲染。Web、WKWebView 和 Android WebView 各自提供工作区来源和文件选择，博客复用同一个 DOM 富块渲染器。

只读文档正文和 Agent 的 Markdown 代码块复用编辑器的 `MermaidPreview` 组件显示图表。Agent 的模型选择器和设置页复用 `readAllModelCatalog` 读取同一修订下的模型目录。

## 平台与应用装配

`platform` 提供传输、存储、原生生命周期和应用动作通道，不导入 `app` 或业务 feature。启动仍先完成平台初始化，再加载应用；会话客户端因此获得正确的 origin 与安全存储。

桌面与移动回调向 `platform/app-actions.ts` 派发导航、返回和快速收集动作。应用在 React 提交后注册 `app/native-actions.ts` 的处理器；注册前的动作保序等待，导航继续经过原有离开保护。原生分享提交属于收集业务，位于 `captures/composing`。

## 工作区首页活动

Web 和 Flutter 首页共用 Java 的两个只读接口。登录后，`GET /api/v1/workspace/activity` 用设备的 IANA 时区和 `range=7d|30d|all` 读取汇总。7 天和 30 天包含今天，「全部」从当前账号最早可见的活动算起。日期区间包含两端，只有发生过活动的自然日随摘要返回。日历用相同的日期对齐写作与收集、Agent 两行。 选中日期、当天可确认的计数和「查看当天」入口紧邻日历，区间汇总单列在日历下方。Web 首页的「已记录 Token」展示所选区间内已结算的输入和输出 Token 小计，即使部分请求缺少用量也保留该项。小计缺失时隐藏，已确认的零值照常显示。

- **写作与收集**按页面保存历史和收集创建时间统计。同一页一天内多次保存只点亮当日一次，跨天保存会点亮多个日期，在区间的「编辑页面」中仍只算一篇。「活跃天数」是有保存或新增收集的日期数。
- **Agent 用量**按区间内活动会话去重。会话消息、创建任务和模型请求尝试均产生活动；空会话、改名和分支继承的历史不重复计入。模型请求尝试按已绑定模型并预留预算的记录计数，包含随后在本地上下文检查时结束的尝试。已知 Token 加总已结算请求的输入和输出，缓存命中的输入已经包含在内。部分请求未取得可信用量时，同时返回已知小计和未知次数。全部请求都未知时小计为 null，无请求时为 0。常用模型按请求时冻结的模型名称统计，并列时按名称排序。
- **查看当天**调用 `GET /api/v1/workspace/activity/day?date=YYYY-MM-DD&timeZone=…&page=1`。每页最多 50 项，按当天最近活动排列。返回当前账号可打开的页面、收集和会话标识及标题。浏览器和原生壳使用各自原有的内容路由。

## Flutter Agent 状态归属

`AgentConversationDraft` 按账号和会话暂存输入、选区和上下文。`AgentComposerSubmission` 协调发送前检查、草稿快照和被拒绝后的恢复。`AgentController` 管理已保存的待确认请求，核实并重试时沿用原请求和操作 ID。Flutter 客户端将已点击发送、仍待回执的请求保存在应用私有数据目录，按服务地址、账号和会话隔离。收到服务端回执后移除对应请求。升级时首次建立旧记录索引，打开对应会话时先将请求写入私有目录，再清理已迁移的安全存储条目。

会话列表、连接、发送和模型选择分别持有自己的提示。列表刷新和实时事件只清除对应的读取错误。任务卡的停止、继续和历史翻页由 `AgentTaskRequests` 管理。失败时卡片重试原任务及请求；重复点击合并，切换会话后忽略旧任务的迟到响应。

Flutter 的「新对话」打开本地草稿。发送第一条消息时才创建服务端会话，切换到历史会话时保留未发送的草稿。手机上的 Agent 主页面和上下文面板共用独立的会话历史页，用户可以滚动、搜索或直接选中会话返回聊天。

`AgentConversationNavigation` 检查切换条件，暂存旧草稿并恢复选中会话的草稿。`AgentComposerInteraction` 管理发送、快捷键和上下文附加规则。`AgentReferenceNavigation` 将产物、文档、材料和提案引用交给对应的打开入口，也负责跳转到待确认任务。页面装配模块并协调生命周期。

`AgentWorkspacePane` 管理产物预览的选择、开合和宽度。切换账号或会话时清理选中项，宽度沿用本地偏好。

`AgentWorkspaceArticleFlow` 核对选中的产物版本，读取目标文章的当前修订，并将写入草稿暂存在会话输入框。选择当前打开的文章时，先完成保存检查。用户点击发送后，现有提交流程才会创建 Agent 任务。文章变更通过提案审批。

`AgentProposalFlow` 选择工作台或弹窗作为提案入口，并处理回到原会话调整草稿。切换会话后忽略原提案的加载结果。`AgentProposalReview` 保留审核交互和回执展示，提案确认、放弃与核实请求由 `AgentController` 处理。

会话顶栏负责弹出菜单和会话统计。新会话的模型选择由 `AgentComposerModel` 保留，已创建会话的模型继续由 `AgentController` 管理。`AgentAnswerActions` 管理插入回答、存为新页及未确认请求的重试。工作台管理当前任务、所选产物及预览加载。预览顶栏、产物菜单、文件与参考来源、终端记录各由独立组件展示。

## Flutter 文档、收集与博客

- 文档树控制器管理查询、折叠与移动。侧栏处理键盘和拖拽。`DocumentTransfers` 管理导入、Markdown 导出和未确认的导入请求。`DocumentEditorSession` 管理当前会话、编辑器冻结和离开检查。`DocumentSession` 保留正文写入与修订核对。正文进入会话时冻结为快照，改标题复用现有正文。收藏按钮按文档与账号读取状态、串行写入，并以服务端返回的文档 ID 和收藏值更新。
- 收集箱控制器管理搜索、分页、勾选和列表轮询。录入控制器持有行内草稿、附件和提交状态，展开表单管理自己的字段。快速录入、展开表单与 Android 系统分享共用创建回执校验，只有卡片 ID、修订和详情相符才清理草稿或原生分享队列。分享附件与请求体继续由原生检查点恢复。`CaptureDetailEditor` 管理选中卡片、详情输入、标题冲突和轮询回填，并在切卡前检查草稿。
- 博客站点与文章有独立的表单和草稿。文章目录管理查询、筛选与分页。`BlogPublicationFlow` 管理发布和撤回的回执。结果未确认时保留原操作 ID，确认后刷新站点和目录。

## 客户端功能内部状态

- Flutter Agent 设置页负责导航和布局。技能、模型、记忆、服务连接和执行限制各自持有加载状态与待确认操作。切换标签保留未保存的记忆和需要重试的原请求。
- Flutter Agent 的消息排序、执行历史分页与工作台附件读取各有独立模块。会话页面协调打开方式、草稿和子视图。工作台继续统一持有当前任务和标签。
- Flutter 全局搜索独立管理请求、防抖与分页。文档附件和收集详情各自管理读取与操作，页面负责导航、焦点和离开检查。编辑器预览附件的请求独立于正文快照与编辑会话。
- Web Agent 的会话提交模块负责待发记录、首发建会话时的草稿移交和服务器回执对账。时间线只组合可以显示的消息，视口模块拥有阅读锚点、流式跟随与任务定位。工作台的快照读取和实时事件复用同一套产物版本合并规则。「新对话」先打开本地草稿，首发时才创建会话。窄屏 Agent 完整页和上下文面板共用可搜索的会话历史，选中后返回聊天。HTML 编辑器的草稿恢复、上传和保存交给编辑会话，弹窗协调焦点与退出。
- 编辑器宿主的受保护图片读取模块管理请求编号、响应和释放。CLI 将帮助、参数解析和校验交给参数模块，入口协调命令派发和退出状态。SDK 按 OpenAPI 操作声明写入结果未知时的恢复办法。CLI 保留具体命令参数，沿用 SDK 的可重试标志。例如收集追记没有幂等键，响应中断后先核对卡片。

## 保存、审批与数据

正文、blockId、baseRevision、不可变历史和事务投影由 Java 校验与提交。Web 先持久化本地草稿，再提交；服务器确认只清理相应草稿，未知结果先核实。个人 Agent 的框架执行状态不等于业务提交，正式修改需提案、授权和回执，见 [Agent 运行](agent-runtime.md)。

## 运行与维护

开发入口委托服务端 workspace.py；客户端 compose.yaml 仅构建 Web，显式配置 JAVA_API_UPSTREAM。Java 镜像由服务端 Dockerfile 构建，数据库迁移只归 Flyway。旧 Nest/Pi、Drizzle、旧自动部署和旧备份恢复链已删除；当前没有自动 SSH 生产切换。数据服务、停写联合备份和空目标恢复见 [运维说明](operations.md)。

当前本地文档草稿只读写当前版本的 sessions 表，旧 drafts 表保留但不再参与合并。账号、编辑会话和版本不匹配时保留原始行；未来版本不可被当前保存或确认响应覆盖。收集草稿继续使用原数据库命名空间；现行 owner、指纹和附件结构在事务内复验。打开低于 Dexie v3 的旧库会被拒绝，避免触发已存在的 v3 receipts 删除迁移；当前库照常恢复，不为清理兼容代码另建 namespace。
