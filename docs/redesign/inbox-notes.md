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
