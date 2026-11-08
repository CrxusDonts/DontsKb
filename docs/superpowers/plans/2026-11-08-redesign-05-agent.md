# 重写子项目 5：Agent 实施计划

> **For agentic workers:** 本计划由 Codex CLI 按任务逐个执行，执行规则见 [docs/redesign/tasks/README.md](../../redesign/tasks/README.md)。Task 1 在后端仓库 DontsKb-server 的工作树中执行，其余任务在主线 `redesign`（`/Users/donts/Desktop/DontsKb-redesign`，端口 5174）执行。步骤使用复选框（`- [ ]`）跟踪。

**Goal:** Agent 改为全局 ⌘J 右侧面板（340px）与完整页共用的一套对话组件；输入框、消息、提案卡片、任务横幅按新视觉稿重做；任务类型不再由界面或前端决定，前端一律提交 `kind=auto`，由后端 Agent 自行判断。

**Architecture:**
- 后端在任务首次执行时增加一次“判断任务类型”的模型调用，把 `auto` 解析为 answer/research/edit/collect/action 之一并持久化，之后完全沿用该类型现有的工具集、权限、提案与完成校验。这样不放宽任何写入保护：工具仍按类型加载，写入仍经提案确认。
- 前端保留现有数据层（`personal-agent-api.ts`、`use-personal-agent.ts`、`task-stream.ts`、写入恢复与审批逻辑），重写展示层。新的 `AgentConversation` 同时用于完整页与面板。
- 旧的 `@dontskb/ui` agent-* 组件（beui 来源）与 `personal-agent.css` 被取代后删除。

**Tech Stack:**
- 后端：Java 25、`./mvnw`、AgentScope harness、MyBatis、Flyway。
- 前端：`@dontskb/ui/kit/*`、Tailwind `kb-` 名称、lucide-react、TanStack Router/Query、motion、Vitest + Testing Library、Playwright。

## Global Constraints

- **规格与视觉稿**
  - 规格：[前端界面重写设计](../specs/2026-11-08-frontend-redesign-design.md) 第 3、8、10 节。
  - 视觉基准：[agent-components.html](../../redesign/mockups/agent-components.html) 与 [agent-settings.html](../../redesign/mockups/agent-settings.html) 上半部分“Agent”。
  - 组件与 token 用法见 [设计系统说明](../../design/design-system.md)。
- **视觉稿里被规格覆盖、不实现的部分**
  - 任务类型菜单。
  - “⌘↑ 编辑上一条”。
  - 文件上传附件。
  - 重新生成。
  - 反馈（赞/踩）。
  - 模型切换：模型胶囊只读，显示 `GET /api/v1/agent/models` 的绑定模型。
  - 用户消息的编辑：只对**排队中**的任务提供，用现有 `PATCH /tasks/{id}`；已执行的消息只能复制。
- **可用颜色类**
  - 底色与前景：`bg-kb-surface`、`bg-kb-subtle`、`bg-kb-tint`、`text-kb-tint-fg`、`bg-kb-primary`、`text-kb-on-primary`、`text-kb-fg`、`text-kb-fg-muted`、`text-kb-fg-faint`、`border-kb-line`。
  - 状态色：`text-kb-danger`、`bg-kb-danger-tint`、`text-kb-warning`、`bg-kb-warning-tint`、`text-kb-success`、`bg-kb-success-tint`。
  - CSS 变量同名 `--kb-*`。
  - 不存在、不要使用：`kb-accent`、`kb-surface-2`、`kb-fg-subtle`。
- **lucide 图标名按已安装版本写**
  - 正确写法：`TriangleExclamationPoint`、`OctagonExclamationPoint`、`MessageSquareExclamationPoint`。
  - 已安装版本里没有：`TriangleAlert`、`OctagonAlert`、`MessageSquareWarning`。
- **新代码依赖**
  - 只用 `@dontskb/ui/kit/*`。
  - 本子项目改到的文件里，`@phosphor-icons/react` 全部换成 `lucide-react`。
- **不得改动**
  - Agent 设置面板（子项目 6 已完成）：`agent-settings-page.tsx`、`agent-settings-surface.tsx`、`memory-settings.tsx`、`connection-settings.tsx`、`capture-permissions.tsx`。
  - 编辑器 `features/editor/**`，以下两处除外：
    - `ask-agent-context.tsx` 的消费方式；
    - 选区工具条“问 Agent”的接线。
- **必须保留的行为（逐条有测试）**
  - 提案只在用户点击时确认，`beforeConfirm` 照常调用。
  - 外部写入锁。
  - 输入框草稿按会话持久化，运行中冻结。
  - 输入法组合期间 Enter 不发送，Escape 不关闭。
  - 结果未知的写入用同一 `operationId` 重试核实。
  - SSE 断线重新同步（`TaskResyncRequired`）。
  - 每个会话的待确认数。
  - 页面附件最多 5 个。
- **只展示真实数据**
  - 用量取任务的模型请求数、工具调用数、用时。
  - 来源取任务 materials。
  - 不编造字段。
- **凭据与数据**
  - 测试密码只经环境变量 `DONTSKB_TEST_PASSWORD` 传入，不写进任何文件、日志、截图。
  - 不改 `.env`。
  - 不手改 `packages/api-client` 生成文件。
  - 不改测试账号偏好。
  - 只清理自己创建的测试数据。
- **开发环境**：本地开发环境可以重建 JAR、重启 8080 后端与相关 Docker 容器，但不删除已有数据库、卷、附件。

## 范围边界

| 本子项目做 | 不做 |
| --- | --- |
| 后端 `kind=auto`（判断类型 → 沿用该类型工具与校验） | 按任务传 `modelId`、页面锁定（规格第 10 节跟进项） |
| 完整页、⌘J 面板、输入框、消息、提案卡片、横幅、空状态 | Agent 设置面板（子项目 6） |
| 来源脚注与来源卡片（基于 materials） | 文件上传、重新生成、反馈、模型切换 |
| 删除旧 agent-* 组件与 `personal-agent.css` | 生产开启 Agent（`backendCapabilities.agent` 保持 false） |

## 文件结构

| 文件 | 职责 |
| --- | --- |
| **DontsKb-server**：`agent/.../domain/task/model/TaskKind.java` | 新增 `AUTO("auto")` 与 `resolvable()` |
| `agent/.../infrastructure/engine/TaskKindResolver.java`（新） | 一次模型调用判断类型、校验约束、回退规则 |
| `agent/.../infrastructure/engine/AgentScopeEngine.java` | 执行前对 `auto` 调用判断器；之后沿用原分支 |
| `backend-app/.../db/migration/V32__agent_auto_kind.sql`（新） | `requested_kind` 列、`kind` CHECK 增加 `auto`、事件类型 |
| `backend-app/.../static/openapi.yaml` | 两处 kind 枚举加 `auto`；TaskView 增加 `requestedKind`；新事件 |
| `scripts/test_agent.py` | 合成模型识别判断请求，覆盖 auto 场景 |
| `docs/agent-runtime.md`、`docs/contracts.md` | 记录 auto 语义 |
| **DontsKb-redesign**：`features/personal-agent/agent-conversation.tsx`（新） | 对话流 + 输入框，完整页与面板共用 |
| `features/personal-agent/agent-page.tsx`（新，取代 `agent-center.tsx`） | 完整页：680px 对话流、标题与用量 ⓘ |
| `features/personal-agent/agent-history.tsx`（新） | 侧栏上下文列表：新对话、按时间分组的会话、待确认数 |
| `features/personal-agent/agent-panel.tsx`（新，取代 `context-sidebar.tsx`） | 340px 右侧面板、⤢ 展开 |
| `features/personal-agent/composer/*`（新，取代 `agent-composer.tsx`） | 附件芯片、＋ 菜单、模型胶囊、发送/停止、发送方式 |
| `features/personal-agent/messages/*`（新） | 用户消息、回答、执行步骤、脚注与来源卡片 |
| `features/personal-agent/proposals/*`（新，取代 `proposal-viewer.tsx`、`proposal-diff-view.tsx`） | 文章修改、服务操作、收集卡片三种提案卡片 |
| `features/personal-agent/task-banner.tsx`（新，吸收 `queued-task-editor.tsx`） | 排队、受阻、超限、已停止横幅 |
| `features/personal-agent/personal-agent.css`、`packages/ui/src/agent-*.tsx` | 被取代后删除 |
| `tests/e2e/redesign/agent.spec.ts`（新） | Agent E2E 与截图（路由拦截） |

---

### Task 1：后端 `kind=auto`（DontsKb-server）

**工作树：**
- 位置：`/Users/donts/Desktop/DontsKb-server-agent-auto`，分支 `redesign-agent-auto`，从 server `main` 切出。
- 严格遵守该仓库 `AGENTS.md`、`docs/coding-conventions.md`、`docs/testing.md`。
- 只提交到该分支，不合并 main，不推送。

**设计（已定，不要改成“一个 harness 装全部工具”）：**

1. **类型与提交**
   - `TaskKind` 增加 `AUTO("auto")`。
   - `TaskSubmission.normalize` 接受 `auto`。
   - `auto` 允许带或不带上下文（页面与收集卡片合计仍最多 5 个）。
   - 不传 kind 时的默认值仍为 `answer`，前端会显式传 `auto`。
2. **迁移 `V32__agent_auto_kind.sql`**
   - 新增 `agent_tasks.requested_kind varchar(16) NOT NULL DEFAULT 'answer'`，并把已有行的值回填为 `kind`。
   - 重新定义 `agent_tasks_kind_check` 为 `kind IN ('auto','answer','research','edit','collect','action')`。
   - 新增 `requested_kind` 的 CHECK，取值同上。
   - 如果下面第 5 条的新事件类型受 `agent_events.kind` CHECK 约束，一并扩展。
   - 只写增量迁移，不改已应用的迁移。
3. **判断（`TaskKindResolver`）**
   - 时机：租约执行开始时，如果 `lease.kind()` 为 `auto`，在构建 harness 之前调用。
   - 调用方式：一次模型请求，计入该任务的模型请求预算，通过 `BudgetReservations` 预留。
   - 系统提示词：列出五种类型的用途。
   - 用户内容：goal 原文、上下文数量（页面 N 个、收集卡片 M 个），以及“是否有已冻结的服务操作工具”。
   - 输出：要求以结构化方式（单一工具调用 `choose_task_kind`，参数为 `kind` 枚举与 ≤200 字 `reason`）返回。
4. **约束校验与回退**（确定性，写单测）：
   - 有上下文时不能为 `answer`，改为 `research`。
   - 任务没有冻结的 action 类 MCP 工具时不能为 `action`，改为“有上下文 → research，否则 answer”。
   - 模型调用失败、超时、返回无效值时同样回退为“有上下文 → research，否则 answer”，并在事件里记录 `fallback=true`。
   - 判断不会把任务带向任何新的写入能力：edit/collect/action 的写入仍是 ASK，仍需用户确认，capture 授权自动写入的现有规则不变。
5. **持久化与事件**
   - 在 lease fence 内把 `agent_tasks.kind` 更新为解析结果（`requested_kind` 保持 `auto`）。
   - 写入事件 `kind_resolved`，载荷为 `{kind, reason, fallback}`，经 SSE 推给前端。
   - 后续重试或恢复读取到的已是解析后的 kind，不再判断。
   - steer、修改排队目标、resume 都不重新判断。
6. **其余代码不改分支逻辑**
   - `AgentScopeEngine` 的 switch、`TaskExecutionMiddleware` 的 ACL、`TaskLifecycle.completionPolicy` 和完成条件、`CompletionReviewer`、`FencedAgentStateStore`、`AgentWorker` 的失败码、三个 prepare 路径的 kind 校验，都只会看到解析后的 kind。
   - 加防御：这些位置如果遇到 `auto`，抛出明确的内部错误，不再静默落到 answer。
   - 请为 `AgentScopeEngine` 的 `default` 分支补这个防御。
7. **幂等与视图**
   - 幂等比较用 `requested_kind`，同一 `operationId` 重放 `auto` 时不因解析结果不同而冲突。
   - `TaskView` 的 `kind` 是当前（解析后）类型，新增 `requestedKind`。
8. **OpenAPI 与文档**
   - 手工更新 `openapi.yaml`：两处 kind 枚举加 `auto`，TaskView 增加 `requestedKind`，事件 schema 增加 `kind_resolved`。
   - 让 `OpenApiContractTest` 通过。
   - 更新 `docs/agent-runtime.md`（新增“自动判断任务类型”一节：判断时机、约束、回退、预算）与 `docs/contracts.md` 中对应部分。

**测试：**
- 单测：
  - `TaskPolicyTest` 补 auto 的提交规则。
  - 新建 `TaskKindResolverTest`，用匿名 `Model` 覆盖五种结果、两条约束、失败回退、预算计数。
  - `AgentScopeEngine` 相关 harness 测试补“auto → edit 后走 edit harness 并产生提案”。
- `scripts/test_agent.py`：
  - 合成模型按判断请求的系统提示词子串返回 `choose_task_kind`。
  - 新增至少两个 auto 场景：无上下文问答 → answer；带页面的修改请求 → edit 并产生待确认提案。
- 命令（全部通过）：
  ```bash
  ./mvnw -pl agent -am test
  ./mvnw -Pintegration verify
  ./mvnw -Pagent-integration verify
  python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb-redesign
  ```
  - `-Pagent-integration` 的 profile 名以 `backend-app/pom.xml` 为准。
  - 任何一条因环境缺失无法运行时，写明缺什么。
- 构建 `backend-app/target/donts-backend.jar`。**不要重启 8080**：重启与 api-client 重新生成在 Task 2 开始时执行，Claude 届时确认其他并行线不再依赖旧后端。

**交付：** 中文 Conventional Commits，提交到 `redesign-agent-auto`。

### Task 2：重新生成客户端、完整页与面板骨架

**前置：**
1. 用 Task 1 的 JAR 重启本地 8080 后端：
   - 沿用当前的启动方式：`DontsKb-server/scripts/workspace.py`，或与现有进程相同的 `java -jar` 参数。
   - 先复制 JAR，不直接运行 `target/` 里的文件。
   - 重启后确认 `GET /openapi.yaml` 含 `auto`。
2. 重新生成 api-client：
   ```bash
   corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server-agent-auto/backend-app/src/main/resources/static/openapi.yaml
   ```
   提交生成差异。

**行为要求：**

1. **创建任务**
   - `personal-agent-api.ts` 创建任务时固定 `kind: 'auto'`。
   - 删除前端所有决定 kind 的代码和 UI。
   - 收到 `kind_resolved` 事件后，任务的执行步骤行显示“已判断为：回答 / 研究 / 修改文章 / 收集 / 调用服务”；`fallback` 为真时不额外提示。
2. **`/agent` 路由**
   - 增加 search 参数 `c`（会话 id）。
   - 当前选中会话由 URL 决定。
   - 旧的 localStorage 记录只在无 `c` 时作为初始跳转。
3. **完整页 `agent-page.tsx`**
   - 放在通用外壳中，侧栏上下文列表为 `agent-history.tsx`：
     - 列表首项为“新对话”；
     - 会话按今天、昨天、过去 7 天、更早分组；
     - 每项显示标题，有待确认时显示数字徽标。
   - 侧栏上下文接入方式与收集箱一致：通过 `WorkspaceShell` 的 `sidebarContext`，合并后已存在，先查看它的用法。
   - 主区：
     - 顶部 46px 显示会话标题；
     - 右侧 ⓘ 弹出用量：模型请求 N 次、工具调用 N 次、用时 mm:ss，取任务真实字段，合计当前会话所有任务；
     - 下方是 680px 居中的 `AgentConversation`。
   - 删除 `agent-center.tsx` 自带的 252px 历史列表。
4. **面板 `agent-panel.tsx`**
   - 宽 340px，内容为同一 `AgentConversation`。
   - 头部：会话标题（下拉切换最近会话、新对话）、⤢（打开完整页并带上 `c`）、✕。
5. **⌘J 全局**
   - 所有外壳布局（文档页、首页、收集箱等，设置页除外）都能用 ⌘J 打开或关闭面板，输入法组合期间忽略。
   - 选区工具条“问 Agent”通过 `AskAgentContext.askAgent({text,from,to})` 打开面板并插入选区附件芯片（芯片在 Task 3 实现，本任务先把选区文本放入草稿）。
6. 此任务结束时旧的消息与提案组件仍可临时复用，但新文件不得再引入 `@dontskb/ui` 的 agent-* 组件。

**测试：**
- 新建 `agent-history.test.tsx`（分组、待确认徽标、新对话）、`agent-page.test.tsx`（`c` 参数、用量弹层）、`agent-panel.test.tsx`（⌘J、⤢、IME）。
- `personal-agent-api` 测试断言 `kind: 'auto'`。
- 迁移旧 `agent-center` 测试中的行为断言。

### Task 3：输入框

**行为要求：**
1. **布局（`composer/agent-composer.tsx`）**：圆角卡片（`border-kb-line`、`bg-kb-surface`）：
   - 上方为附件芯片行；
   - 中间为多行输入，最多 8 行后滚动；
   - 底部一行：左侧 `Plus` 按钮与模型胶囊，右侧发送按钮。
2. **附件芯片**
   - 类型：页面（`FileText`）、选区（`TextQuote`，显示前 40 字）、收集卡片（`Inbox`）。
   - 每个芯片可移除（`X`）。
   - 页面与收集卡片合计最多 5 个，超出时 ＋ 菜单项禁用并提示“最多 5 个”。
3. **＋ 菜单**
   - “添加页面”：搜索 `GET /context-documents?q=`，用 kit Command 列表。
   - “添加收集卡片”：搜索收集箱，沿用现有收集查询。
   - 不提供上传文件。
4. **选区**
   - 后端没有选区附件字段：发送时把选区作为引用文本拼进 goal 开头，格式为每行加 `> ` 前缀，空一行后接用户输入。
   - 选区所在页面同时作为页面附件，计入 5 个上限。
   - 芯片本身只在前端展示。
5. **模型胶囊**：只读，显示绑定模型名；悬停提示“模型由服务端配置”。
6. **发送**
   - Enter 发送，Shift+Enter 换行，输入法组合期间不发送。
   - 空内容不可发送。
   - 运行中发送按钮变为停止（`Square`，调用取消），旁边的下拉选择发送方式：“排队发送”（默认，创建新任务）或“引导当前任务”（`POST /tasks/{id}/steer`）。
   - 发送方式按会话记住，存在草稿存储里。
7. 草稿按会话持久化（沿用现有存储），运行中冻结行为不变。

**测试：**
- `composer/*.test.tsx` 覆盖：芯片增删与上限、选区拼接格式、Enter/Shift+Enter/IME、运行中停止与两种发送方式、草稿恢复。

### Task 4：消息与来源

**行为要求：**
1. **用户消息**
   - 右侧气泡，`bg-kb-primary text-kb-on-primary`，最大宽 80%。
   - 悬停显示复制。
   - 排队中的任务额外显示“编辑”，就地编辑后调用 `PATCH /tasks/{id}`。
   - 带附件时气泡上方显示芯片的只读版本。
2. **回答**
   - 无气泡，按正文排版：沿用编辑器正文字号与行高，代码块用 kit 代码样式。
   - 流式输出末尾显示闪烁光标，尊重 `prefers-reduced-motion`。
   - 悬停显示复制（复制 Markdown 原文）。
3. **来源**
   - 回答中的 `dontskb-material:` 链接渲染为上标脚注编号 `[1]`，编号按首次出现顺序。
   - 回答下方为来源卡片：标题、类型图标、摘录前两行，数据来自任务 materials。
   - 点击脚注或卡片时打开现有 `material-viewer`（换肤）。
   - 没有 materials 时不显示来源区。
4. **执行步骤**
   - 默认折叠为一行：“已阅读 N 个来源 · 调用工具 N 次 · 用时 mm:ss”。
   - 运行中自动展开，完成后折叠。
   - 展开后逐条显示真实的阅读与工具记录（来自事件），包括 Task 2 的“已判断为…”。
5. **滚动**
   - 用户向上滚动后出现“回到最新”浮钮（`ArrowDown`），点击平滑滚到底部。
   - 位于底部时，新内容自动跟随。
6. **空状态**
   - 一句说明，加 3 条建议（例如“总结这个页面”“帮我整理收集箱里的卡片”“检查这篇文章的错别字”）。
   - 点击建议只填入输入框，不发送。
   - 面板里的建议与当前页面相关，完整页里的是通用建议。

**测试：**
- `messages/*.test.tsx` 覆盖：脚注编号与来源卡片映射、无 materials、步骤折叠与展开、回到最新、空状态只填入。

### Task 5：提案卡片与任务横幅

**行为要求：**
1. **文章修改卡片**
   - 内容：标题“修改《页面标题》”、差异预览（增 `bg-kb-success-tint`，删 `bg-kb-danger-tint` 加删除线，最多 12 行后折叠）、“基于第 N 版”、有效期。
   - 按钮：“应用到页面”（主要）、“查看全文对比”（打开现有全文对比，换肤）、“调整要求”（把“请调整：”填入输入框并聚焦）、“拒绝”。
2. **服务操作卡片**：服务名与操作名、风险等级标签（低/中/高对应 success/warning/danger tint）、全部参数（键值表，长值折叠）；按钮为“确认执行”“查看参数”“拒绝”。
3. **收集卡片提案**：卡片预览（标题、正文前三行、标签）；按钮为“保存到收集箱”“拒绝”。
4. **状态**
   - 待确认、已应用、已拒绝、已过期、冲突、执行中、结果未知。
   - 结果未知时显示“核实结果”，用原 `operationId` 重试。
   - 冲突时说明页面已被修改，提供“查看全文对比”。
   - 非待确认状态下按钮隐藏，只显示状态标签。
5. **确认规则**：只有点击才确认，`beforeConfirm` 与外部写入锁沿用 `use-agent-document-write.ts`、`write-recovery.ts`、`approval-decision.ts`，不复制逻辑。
6. **任务横幅**（`task-banner.tsx`）：
   - 已排队：编辑或撤销，吸收 `queued-task-editor.tsx`。
   - 受阻：“继续任务”，调用 resume，说明会使用新预算。
   - 超限停止：说明哪项预算用尽。
   - 已停止。
   - 横幅位于对应用户消息下方。

**测试：**
- `proposals/*.test.tsx` 覆盖：三种卡片的按钮与状态、结果未知重试同一 operationId、`beforeConfirm` 被调用、冲突提示、调整要求填入输入框。
- `task-banner.test.tsx` 覆盖四种横幅。

### Task 6：清理、E2E、截图与文档

1. **删除旧实现**
   - 删除 `personal-agent.css`、`agent-center.tsx`、`context-sidebar.tsx`、`agent-composer.tsx`（旧）、`proposal-viewer.tsx`、`proposal-diff-view.tsx`、`queued-task-editor.tsx`。
   - 删除 `packages/ui/src/agent-*.tsx` 及其导出与测试，前提是全仓库无引用。删除前用 `grep` 确认，桌面与 Android 壳也要查。
   - 本子项目改到的文件中不得残留 `@phosphor-icons/react`。
2. **`tests/e2e/redesign/agent.spec.ts`**
   - 用 Playwright 路由拦截模拟 Agent API 与 SSE。本地 8080 的 Agent 默认关闭，没有真实模型。
   - 开发服务器以 `VITE_AGENT_PREVIEW=true` 启动。
   - 覆盖场景：
     - 完整页切换会话；
     - ⌘J 打开面板并 ⤢ 展开；
     - 选区“问 Agent”生成芯片并发送（断言请求体 `kind: 'auto'` 与 goal 引用格式）；
     - 流式回答带脚注与来源卡片；
     - 文章修改提案“应用到页面”；
     - 结果未知后核实；
     - 排队任务编辑；
     - 受阻后继续。
3. **截图**（1280 浅色、1280 暗色、375 手机）
   - 输出到 `apps/web/test-results/redesign/`，命名 `agent-*.png`。
   - 内容：完整页对话、面板带提案、空状态、服务操作卡片、手机完整页。
4. **全量验证**
   ```bash
   corepack pnpm --filter @dontskb/web check
   corepack pnpm --filter @dontskb/web exec vitest run
   corepack pnpm --filter @dontskb/ui test
   E2E_BASE_URL=http://localhost:5174 E2E_LAYOUT_FIXTURE=true corepack pnpm --filter @dontskb/web exec playwright test
   corepack pnpm check:docs
   git diff --check
   ```
   - 全量 E2E 必须 0 失败。
   - 如果 `@dontskb/ui` 没有 test 脚本，以 `package.json` 为准。
5. **后端端到端脚本的浏览器阶段**：DontsKb-server 的 `scripts/test_agent.py` 会调用本仓库的 Agent 浏览器验收脚本（`agent-acceptance.mjs`，用 `grep -rn agent-acceptance` 查找位置）。其中第 106 行附近断言旧颜色 `rgb(28, 31, 30)`，旧会话栏和任务类型菜单的断言也已过时。按新界面改为角色与名称断言，然后用以下命令验证完整脚本（含浏览器阶段）退出码为 0：
   ```bash
   python3 /Users/donts/Desktop/DontsKb-server-agent-auto/scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb-redesign
   ```
6. **文档**
   - 更新 `docs/design/design-system.md`（Agent 组件一节）、`docs/user-guide.md`（Agent 使用：⌘J、附件、提案确认、自动判断任务类型）、`docs/agent-runtime.md`（前端提交 `kind=auto`）。
