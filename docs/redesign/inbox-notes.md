# 收集箱重写报告草稿

## 04-01 / Task 1

本次实现侧栏整理状态与独立计数、种类/来源单选胶囊、收集回收站入口、URL 筛选模型、工具插件紧凑筛选，以及 collection 面板上下文/portal 和外壳开关覆盖。侧栏复用工作台离开保护，接受筛选后清空选择；冻结期间侧栏控件禁用。未改动批量命令、预览或确认的输入契约。

面板使用稳定的宿主 HTMLElement，只在外壳的并排面板与覆盖面板间移动宿主；portal 目标保持不变，避免跨断点丢失表单。搜索组合期间只更新本地输入，结束后更新 URL；离开保护拒绝搜索时恢复原值。首次挂载等待宿主接入 DOM，再挂载表单，以保留初始聚焦。浏览器组合事件测试不代表物理中文输入法验收。

### 验证记录

- Node v22.23.1；首次 `corepack pnpm install` 成功，锁文件未改变。
- 先行测试确认旧外壳缺少侧栏上下文/面板覆盖、旧路由仍有筛选条；新模型/侧栏/计数模块尚不存在。
- 补充失败测试证明：非收集箱页面创建事件未使计数失效；组合输入提前更新筛选；跨断点重挂载面板；拒绝搜索后输入不恢复；冻结期间侧栏未禁用。均已修复并通过对应回归。
- 独立只读审查提出的三项缺陷（跨断点表单、拒绝搜索回滚、侧栏冻结态）均由失败测试复现后修复。
- 全量 Vitest 曾出现未改动的博客发布焦点用例单次失败（1122 通过 / 1 失败）；该文件单独重跑 15/15、随后全量重跑 1123/1123。未改动博客源码或测试。最终面板焦点补充后再次执行 `cd apps/web && corepack pnpm exec vitest run`：168 文件、1123 测试通过，0 失败；`corepack pnpm --filter @dontskb/web check` 通过；`git diff --check` 通过。
- E2E：`E2E_BASE_URL=http://localhost:5175 corepack pnpm exec playwright test tests/e2e/redesign/inbox.spec.ts`，3 通过 / 0 失败（含真实浏览器面板首次焦点与跨断点表单保留）。登录凭据仅在进程环境与浏览器密码字段中使用，关闭 trace/HAR/video；未修改账号偏好。种子标题以“收集箱-侧栏验证-”及时间戳开头，只将本测试创建的卡片移入回收站。

### 截图与视觉差异

截图：`apps/web/test-results/redesign/inbox-sidebar-light-1280.png`（1280×800，浅色）。侧栏行高 32px、右侧小计数、浅白当前项、种类/来源胶囊与稿件一致。真实环境初始计数为 0，不伪造稿件的 12/48/9。

计划规定的差异：增加“全部”和 Agent 来源，未实现无接口支持的“手机分享”，加入收集回收站入口；种类顺序按 Task 1。主区域的快速框、卡片、批量条与详情换肤属于后续 Task，截图中仍是原工作台。

### 计划调整与额外文件

- `captureSearch` 保持现有 `CaptureFilters` 路由类型，并在统一模型解析后删除默认 pending，兼容现有卡片导航与不带筛选的登录返回地址。
- 新增 `captures/capture-count-events.ts`，并改动 `capture-api.ts`、`capture-cache.ts`：统一创建事件订阅和计数失效，使非收集箱页面的业务侧栏也能刷新，且每个 QueryClient 只有一个事件订阅。
- 增加 `capture-mobile-workbench.test.tsx` 回归、`shell/app-shell.test.tsx` 覆盖，以及 `tests/e2e/redesign/inbox.spec.ts` 和收集面板 fixture（`tests/e2e/fixtures/collection-panel.html`、`collection-panel.tsx`），用于验证实际 guard、冻结、组合输入、面板首次焦点/跨断点状态与浏览器截图。
- 本报告按并行边界存放于此，未改 `docs/design/design-system.md` 或 `docs/user-guide.md`。
- 没有删除任何行为测试或旧像素断言。

### 待主线处理

Task 1 第 7 条同时要求 `documentTitle` 统一“收集箱”和顶栏显示当前状态名；当前共享 `WorkspaceShell` 在 collection 分支将顶栏硬编码为“收集箱”。第 4 条与派发文件只允许新增 sidebarContext/面板插槽代码，因此本次保持 `documentTitle="收集箱"`，不越界修改顶栏。合并时请在主线统一顶栏状态标题的接口与实现；当前顶栏仍为“收集箱”。其余本次任务未解决问题无。开发服务器 5175 已停止，未 push、merge、rebase 或修改后端/Docker。

## 04-02 / Task 2

完成内联快速收集、单列卡片、搜索顶栏与完整收集对话框换肤。快速框与对话框共用账号所属的同一个 CaptureStore；300ms 串行草稿检查点保留操作身份，打开完整收集前等待检查点，关闭后重新读取正文。快速框保留未知结果的冻结请求与重试、拒绝后新操作身份、登出时清空表单并保留原账号草稿；成功显示 2 秒状态并恢复焦点。组合输入和 keyCode 229 不提交，搜索在组合结束时写 URL，其他输入 250ms 防抖。归档与回收站不显示快速框。

卡片使用 54px 安全缩略图或 Lucide 种类图标、13px 标题、两行摘要、来源与相对时间；悬停/焦点或粗指针显示复选框，任一选中后全部显示。50 张上限有禁用和可访问说明，详情当前卡片有 aria-current。保留普通点击/修饰键链接、无限分页、后台探测、位置恢复、预览动画与失败重试、5 秒撤销语义。旧独立列表没有产品调用者，移除其重复筛选弹层和胶囊；相应筛选行为测试迁到真实 InboxSidebar，未删保存、草稿、离开、焦点、输入法及命令确认行为测试。卡片旧整理状态断言按新的侧栏状态表达调整，权威关联数量仍有模型断言。

### 实现与计划的差异

- 真实代码的写入接口是 CaptureWriterApi，CaptureApi 只有列表/详情能力，故 hook 使用 CaptureWriterApi。保留原 composer 的串行 persist 适配与 generation/session 守卫，通过可选内部回调与宿主衔接。
- 原代码顺序是冻结草稿并持久化 → create 回执 → clearIfUnchanged → 异步 get/notifyCaptureCreated。计划文字将 get/notify 写在清理之前，但另要求顺序不变；本次以原实现为准，新增测试固定实际顺序，详情读取失败不会重新发送已确认操作。
- kit Dialog 与旧原生 confirmAction 叠加时，真实浏览器无法操作确认框。完整收集的默认离开确认改用嵌套 kit Dialog，保留注入 confirmLeave、检查点和迟到回调保护。关闭后显式恢复触发器焦点，兼容 Safari 指针点击不自动聚焦。
- 撤销提示继续使用 ToastNotice：其状态由 session QueryCache 管理，恢复失败后需要保留重试、到期和忙碌反馈；本次仅更换按钮、图标和限定在收集撤销内容上的外观，未用独立 toast 生命周期替代。
- 新增计划 Files 外的改动只有 `tests/unit/app/app.test.tsx` 两处收集箱旧标题选择器、现有 `tests/e2e/redesign/inbox.spec.ts` 的真实交互/截图验证，以及本报告。均在并行允许范围内。没有修改外壳源码、其他功能目录、后端、依赖、账号偏好或其他工作树。

### 验证与截图

- Node v22.23.1；`corepack pnpm install` 成功、锁文件不变。新 hook 与快速框缺失、旧卡片缺少选择行为的先行失败测试已确认。
- 先完成抽取，再运行原 composer 29 项与新增提交管线 3 项，32/32 通过。kit 换肤后的 composer 29 项也全部保留并通过；最终重点行为回归 59/59 通过。
- `corepack pnpm --filter @dontskb/web check`、本次文件的 Biome check、`git diff --check` 通过。
- `E2E_BASE_URL=http://localhost:5175 corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/redesign/inbox.spec.ts`：Chromium 4 通过 / 0 失败。
- 同命令加 `E2E_BROWSER=webkit` 与 `--grep 'quick capture shares'`：WebKit 1 通过 / 0 失败，覆盖真实共用草稿、IME 合成事件、提交与关闭焦点、18px 外框内距、窄屏无横向溢出、归档/回收站隐藏。
- 使用 owner 测试账号，凭据只读进程环境；trace/HAR/video 关闭，截图时只覆盖 DOM 主题，不写账号偏好。每轮由快速框创建两张以“收集箱验证 ”加时间戳开头的卡片，均在 finally 移入收集回收站。首次失败的侧栏验证卡片也按已知 ID 和准确标题核实后回收，只清理本轮数据。
- 截图路径：`apps/web/test-results/redesign/inbox-list-light-1280.png`、`inbox-list-dark-1280.png`、`inbox-list-light-375.png`。自查确认 18px 内容内距、14px 卡片与快速框圆角、8px 列表间距、54px 缩略图和明暗主题；截图前等待有限动画结束，避免捕获淡入/主题过渡中间态。
- 视觉稿剩余差异：外壳仍有 Task 1 的“收集箱”顶栏，状态标题/搜索另占一行，需主线统一顶栏接口。真实能力未提供排序、手机分享来源，不伪造稿件示例；本次截图为两张真实文字卡。批量条/预览对话框及 340px 详情外观属于 Task 3/4，仍保持现有实现。浏览器合成事件不能代表物理中文输入法、原生软键盘或真机触控验收。
- 收尾补充回归：外部切换侧栏筛选时，旧的 250ms 搜索曾会覆盖新筛选。先行测试 1 失败 / 11 通过；修复为筛选作用域或冻结态变化时取消待发搜索并同步输入后，12/12 通过。由此保留先写失败测试再修复的顺序。
- 最终交付全量：`corepack pnpm --filter @dontskb/web exec vitest run`，170 个文件、1137 项测试通过 / 0 失败（含最后的搜索作用域回归）；类型检查通过，Biome 16 个相关文件通过，`git diff --check` 通过。jsdom 的既有 navigation not implemented 输出不构成测试失败。
- 最后一次 Chromium 4/4、WebKit 快速收集 1/1 通过；三张最终截图使用 CSS 像素导出，实际尺寸分别为 1280×800、1280×800、375×800。5175 开发服务器已停止并确认无监听；未 push、merge、rebase 或修改后端/Docker。本 Task 2 无未解决实现问题，Task 1 顶栏接口待主线统一的事项继续保留。

## 04-03 / Task 3

批量命令状态机与路由、登出、桌面离开及 beforeunload 保护已整体抽入 `useCaptureBatch`。有选中项时显示底部深色批量条，直接进入合并、追加、关联；包含归档项时仅提供恢复业务动作。全选已加载保留 50 张上限，Escape 只在列表/批量条内且非输入法组合期间取消选择。归档/恢复直接执行，通知中的重试复用冻结输入；未知确认保留原预览身份与 digest，冲突清空预览并要求刷新重选。

整理对话框分为有序材料与设置、只读预览、完成结果。材料可上移、下移、移出，移出最后一张关闭并清空选择。标题/目标改动关闭前继续使用 confirmAction；冻结时关闭按钮、Escape、遮罩均阻止关闭并提示。单卡整理/关联更换为 kit Dialog、Input、Checkbox、Button 与 Lucide，保留预览有效性、未知结果和关联行为。

### 实现调整与额外文件

- 没有修改 Java 或数据 API。appendPreview 继续先读取实际目标修订；确认 API 仍只发送服务端预览 id 与 digest。kit Checkbox 使用实际的 onCheckedChange 接口，DialogContent 引用为 HTMLDivElement。
- 批量条本体保留计划的 absolute 定位，增加列表末尾的零高 sticky 锚点，以及限定于 collection 的 flex 高度链，让短列表贴内容面底部、长列表滚动时仍可操作。改动仅在 capture-workbench 与其 CSS 中，未改共享外壳。
- Radix Dialog 让 body 禁用指针事件，原生 confirmAction 会继承此状态；收集箱 CSS 为该确认框恢复指针事件。原生确认框关闭时的延迟 outside 事件仍可能携带已移除节点，因此对话框同时排除来自 brand-confirm 的事件，避免取消后再次弹出。Chromium/WebKit fixture 覆盖继续整理和放弃两条路径。
- 额外修改 `tests/unit/features/captures/capture-mobile-workbench.test.tsx`：更新“批量归档”为“归档”选择器，并补充选中项与详情并存时归档必须经过未保存 guard 的回归。独立审查发现此入口绕过保护，先验证失败再修复为与详情入口相同的 guard。
- 扩展 `tests/e2e/redesign/inbox.spec.ts`；增加 `tests/e2e/redesign/inbox-batch.spec.ts`、`tests/e2e/fixtures/capture-batch.html`、`capture-batch.tsx`，用于真实登录截图以及无业务写入的未知结果/关闭保护浏览器验证。报告同步在本文件；均处于并行允许范围。
- 没有删除行为测试或修改旧像素断言。未改其他工作树、后端、Docker、账号偏好或共享外壳。

### 验证与截图

- `corepack pnpm install` 成功，锁文件未变。先行新增模块测试因缺少批量组件/hook 失败；实现后 9 项新用例通过。未保存详情的批量归档回归先 1 失败，补 guard 后 1 通过；浏览器定位与原生确认回归先失败，修复后通过。
- 最终验证结果及提交以本任务最终回复为准。截图为 `apps/web/test-results/redesign/inbox-batch-light-1280.png`、`inbox-batch-light-375.png`、`inbox-batch-materials-1280.png`、`inbox-batch-preview-1280.png`。
- 与 inbox.html 的 .batch 比较：深色全圆条、绿色合并按钮、半透明次按钮、底部 16px 与居中定位一致；实装增加计划要求的“全选已加载”和可访问图标，375px 只显示操作图标，保证条宽不超过视口减 16px。材料与预览使用 720px 实色 Dialog，手机全屏。保留已有外壳的两行顶栏，Task 1 的主线顶栏接口问题未在本任务越界处理；来源/排序仍只展示真实能力。
- 登录仅使用进程环境凭据，关闭 trace/HAR/video，主题只覆盖当前 DOM。种子带“收集箱-批量-”和时间戳，finally 只回收本轮种子；第一次超时遗留的两张卡片也按已知 id 与精确标题前缀核对后回收。共享测试账号只生成预览，从未确认合并或追加；确认成功/未知结果只在本地 fixture 与单测中模拟。
- 浏览器合成事件不能替代物理中文输入法、原生软键盘或实际触控设备验收。

### 最终交付记录

- `cd apps/web && corepack pnpm exec vitest run --maxWorkers=1`：173 个文件、1150 项测试通过，0 失败（本轮实际运行，213.74 秒）。`corepack pnpm --filter @dontskb/web check` 通过；本次 15 个 TS/TSX/CSS 文件的 Biome check 与 `git diff --check` 通过。
- 默认并发全量曾为 1147 通过 / 3 失败（173 文件）。失败为 `document-move-navigation.test.tsx` 的 `preserves the latest canonical body when moving a stale cached page and then saving only its title`、`does not replace a newer complete saved snapshot with a delayed older move response`，以及 `app.test.tsx` 的 `keeps an uploading document open when logout is declined and checkpoints before an accepted logout`。前两项等待编辑器初始化为 contenteditable=true 超过默认等待窗口；独立单 worker 跑这两个文件为 31 通过 / 1 失败，最后完整单 worker 重跑为 1150/1150。未修改这些边界外源码和测试，不将中间失败隐藏为通过。
- `E2E_BASE_URL=http://localhost:5175 corepack pnpm exec playwright test tests/e2e/redesign/inbox.spec.ts tests/e2e/redesign/inbox-batch.spec.ts`：Chromium 8 通过 / 0 失败。`E2E_BASE_URL=http://localhost:5175 E2E_BROWSER=webkit corepack pnpm exec playwright test tests/e2e/redesign/inbox-batch.spec.ts --output=test-results/webkit-inbox-batch`：WebKit 3 通过 / 0 失败。最终截图仍为上列四个文件，均逐张自查。
- 补充回归保留冲突后关闭对话框的刷新通知，直到实际刷新才清除错误；避免 needsRefresh 留下却丢失刷新入口。先行 1 失败，修复后 hook 5/5 通过。50 张上限的手机浏览器测试还固定了动画中点，发现 translate 动画覆盖了水平居中，先失败再改为独立的 translateY transform；Chromium/WebKit 现均验证动画期间居中、结束后宽度和边界符合要求。
- 5175 开发服务器已停止。未推送、合并、rebase、修改共享账号偏好、后端或 Docker。Task 3 无未解决实现问题；默认并发下上述初始化等待波动留作验证限制，物理中文输入法与真机验收未执行。

## 04-04 / Task 4

详情接入已有 CollectionPanelPortal：≥1180px 为外壳右侧 340px 面板，768–1179px 复用外壳模态 Sheet，<768px 为工作台整页详情。普通点击保留列表 DOM、选择、焦点与实际 main.scrollTop；修饰键、中键和“在新页面打开”保留浏览器链接行为，直接详情 URL 也能打开面板。详情表单通过稳定的 portal 宿主在位置间移动，跨 768/1180 断点不重挂载、不丢失未保存修改和离开保护。关闭后恢复原卡片焦点和 main 滚动位置；直接详情路由返回继续读取既有位置缓存。

详情使用 kit 与 Lucide，标题/备注、保存/取消、冲突重载与复制本地内容、撤销、页面关联/取消关联、单卡预览确认沿用原有逻辑。备注点击展开表单；链接预览失败仅在详情中显示“预览不可用 · 重试”，列表不显示预览错误。单卡“整理成文章”沿用 CaptureDocumentDialog，追加只把当前卡片交给 CaptureBatchDialog；Agent 入口以 personalAgentEnabled() 为条件，仍打开现有 ContextAgentSidebar。回收站可以选择卡片，批量条只提供恢复业务动作与选择控制。手机分享队列改用手机全屏 kit Dialog，持久化、账号守卫和未知结果重读逻辑保留。

### 待并入设计系统的文字

收集箱详情宽度为 340px，头部高度 46px，正文内距 14px、分组间距 12px。头部显示种类与真实整理状态，以及打开整页、关闭；手机使用返回按钮。预览使用细边框与 12px 圆角，备注使用 subtle 背景和 10px 圆角，关联页面使用 tint 胶囊并支持键盘聚焦取消关联。操作使用胶囊按钮，危险操作收在更多菜单。并排面板与 Sheet 由外壳统一决定，窄屏详情替换列表视觉但保留列表节点与阅读位置。批量条沿用 Task 3 的规则，暗色下使用深色 subtle 背景配 fg 文字。

### 待并入用户指南的文字

在收集箱输入文字或链接，按 Enter 收集；Shift+Enter 换行，附件按钮打开完整收集。侧栏按整理状态、种类和来源筛选。选择卡片后可合并成文章、追加到文章、关联页面或归档；先生成并审阅预览，确认后才写入。点卡片查看原始内容、编辑标题与备注，或整理、追加、关联和归档。关闭详情或手机返回会回到原阅读位置。预览不可用不影响原始内容，可以在详情中重试。移入收集回收站后有 5 秒撤销窗口；在收集回收站可恢复单张或选中卡片。

### 计划调整与额外文件

- 真实 Java CaptureCreateRequest 不接受 kind，三张种子按文字、完整 URL、摘录文字创建，不伪造服务端类型；第三张摘录文字的实际 kind 由服务端决定。
- `capture-inbox.tsx` 增加实际 mainScrollTop 的缓存恢复；旧实现只恢复 window.scrollY，新外壳的滚动容器是 main。此文件在 Task 4 Files 外、并行边界内，是直接详情路由返回恢复位置所必需。
- `capture-workflow-api.ts` 增加可选回收站恢复作用域，回收站发送原生 restore，普通归档恢复仍发送 unarchive；冻结输入、baseRevision 与 clientOperationId 保持不变。新增 `capture-java-workflow.test.ts` 对应回归。两者在 Task 4 Files 外、并行边界内，是实现真实回收站批量恢复所必需。
- 不改共享外壳源码、app 路由、后端、生成契约、账号偏好和其他工作树。外壳顶栏仍统一显示“收集箱”，状态标题位于工作台第二行；Task 1 已记录的主线顶栏接口问题继续由合并处理。
- 删除未再导入的 capture-composer.css、capture-document-dialog.css 以及完全被取代的 capture-detail.css；capture-workbench.css 只保留仍需的布局链、批量条动画、确认层与撤销样式。mobile-workspace.css 仅删除已废弃的手机收集入口和分享对话框规则，tool-plugin.css 仅更新收集箱容器选择器。
- 额外更新 `tests/e2e/fixtures/capture-batch.tsx` 的收集箱容器类名，移除测试 fixture 中已废弃的旧类名；未改其他功能 fixture。
- 行为测试全部保留。详情旧 bg-accent 两条断言更新为 kit 的 bg-kb-primary，危险操作选择器迁为菜单项，手机测试按真实 viewport 判断整页布局。

### 验证结果

- Node v22.23.1；`corepack pnpm install` 成功，锁文件未变。
- 先行测试确认面板模块缺失、预览失败旧文案、关闭后主内容区滚动与焦点未恢复；先行 3 文件失败（其中模块缺失 1 文件，已执行测试 2 失败 / 14 通过）。后续浏览器回归继续复现并修复跨断点丢表单、aria-hidden、确认框无法点击与取消确认后焦点丢失。
- `corepack pnpm --filter @dontskb/web exec vitest run --maxWorkers=1`：174 文件、1156 通过 / 0 失败，实际运行 262.57 秒。`corepack pnpm --filter @dontskb/web exec vitest run tests/unit/features/captures --maxWorkers=1`：21 文件、154 通过 / 0 失败。最后四个详情相关文件重跑：30 通过 / 0 失败，覆盖最终宿主和确认逻辑。
- `corepack pnpm --filter @dontskb/web check`、`corepack pnpm --filter @dontskb/web build:bundle`、本次 16 个 TS/TSX/CSS 文件 Biome check、最后关键文件复查与 `git diff --check` 通过。构建仅有大 chunk 提示。
- `E2E_BASE_URL=http://localhost:5175 E2E_LAYOUT_FIXTURE=true corepack pnpm --filter @dontskb/web exec playwright test`：239 通过 / 11 失败 / 1 跳过，实际运行 9.1 分钟。收集箱 `inbox.spec.ts` 7/7、`inbox-batch.spec.ts` 3/3 全部通过；`shell.spec.ts` 10 通过 / 1 失败。详情关键流程另用 `--grep '340px panel' --repeat-each=2` 连续两轮通过。
- 单独复跑 `tests/e2e/page-creation-layout.spec.ts:78` 与 `tests/e2e/redesign/shell.spec.ts:185`（`--output=test-results/inbox-task4-retry` 保留最终截图）：0 通过 / 2 失败。两项仍因旧 heading 选择器找不到现有“页面标题”输入结构失败，不能记录为重跑通过的 flaky。计划另一已知用例 `empty-editor-hint-layout.spec.ts:54` 在全量中通过。
- 登录使用已有 DONTSKB_TEST_PASSWORD 环境变量，trace/HAR/video 与认证失败自动截图关闭。种子标题含子项目前缀与时间戳，只清理各套件创建的卡片/页面；新验收套件逐张记录 ID，即使中途种子失败也可清理。所有合并、单卡整理和追加仅生成/查看预览，未确认创建文章或追加；账号级偏好不变。
- 5175 开发服务器已停止，确认没有监听。未 push、merge、rebase、修改后端或 Docker。浏览器组合事件不能代表物理中文输入法、原生分享壳或真实手机软键盘验收。

Sheet 的未保存确认曾被真实浏览器复现为原生确认框继承 Radix body 的 pointer-events:none，无法点击。工作台详情统一使用嵌套 kit Dialog，保留相同确认语义，避免断点切换期间误用原生确认；独立 CaptureDetail 的既有 confirmAction 保持兼容。该调整只在收集详情内部完成，不修改共享 Sheet 或确认组件。

跨断点补测还复现了 Sheet 的 aria-hidden 处理先看到外部表单及其 aria-live 状态区，导致移动进面板后的标题、备注被留为 aria-hidden。详情宿主现在先移入外壳稳定容器，再打开 Sheet；仅在容器接入 DOM 后初次挂载表单，跨断点移动时保留同一表单节点与焦点。收集箱隐藏外壳额外的通用 Sheet 关闭按钮，使用详情头部经过 guard 的关闭按钮，避免两个 X 重叠。


### 最终截图与视觉差异

逐张检查的截图位于本工作树：

- `apps/web/test-results/redesign/inbox-light.png`（1280×800，选中两张并打开 340px 详情）
- `apps/web/test-results/redesign/inbox-dark.png`（1280×800）
- `apps/web/test-results/redesign/inbox-mobile.png`（375×800，列表）
- `apps/web/test-results/redesign/inbox-mobile-detail.png`（375×800，整页详情）
- `apps/web/test-results/redesign/inbox-merge-dialog.png`（1280×800，真实合并预览）

与 inbox.html 的 .det 对照，右侧 340px、46px 头部、14px 内距、细边框预览、备注浅底、胶囊操作以及窄屏整页均符合要求，没有横向溢出。截图显示真实三张材料、真实计数和 Web 来源；链接预览实际不可用，未伪造稿件图片或成功状态；没有已关联页面时显示真实空状态，Agent 按实际开关隐藏。第三张摘录文字在当前创建 API 下实际由后端判定为想法，图标沿真实 kind。外壳仍有共享顶栏与工作台状态/搜索第二行，手机外壳标题也沿用现有实现；该接口限制保持 Task 1 已记录的合并事项。

### 未解决的问题

完整 E2E 未全绿，以下 11 项位于未改动的编辑器、文档、导航或共享外壳路径，按并行边界未修改其实现或测试：

| 文件 | 失败数 | 当前证据 |
| --- | ---: | --- |
| `editor-controls-layout.spec.ts:108` | 3 | 菜单边界像素断言（833、375、667） |
| `editor-ime.spec.ts:6` | 1 | 标题输入法用例期望正文编辑器获得焦点，实际未获得 |
| `image-settings-boundary.spec.ts:7` | 1 | 1280 下图片设置 summary 持续不稳定，点击超时 |
| `navigation-fidelity.spec.ts:45` | 1 | 目录章节 21 没有获得预期 aria-current |
| `page-creation-layout.spec.ts:8/:65/:78` | 4 | 旧 heading “原页面”选择器不匹配当前“页面标题”输入结构；:78 单独重跑仍失败 |
| `redesign/shell.spec.ts:185` | 1 | 命令面板打开页面后旧标题 heading 断言失败，单独重跑仍失败 |

这些失败的日志保留在本机 `/tmp/inbox-task4-e2e-full.log`、`/tmp/inbox-task4-retry.log`，具体断言上下文位于 `apps/web/test-results/` 与 `apps/web/test-results/inbox-task4-retry/`（均未提交）。还需主线统一收集箱顶栏接口，并完成物理中文输入法与真机验收。本 Task 4 的收集详情、回收站与收集箱专属验证无剩余失败。
