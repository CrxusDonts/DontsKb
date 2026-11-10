# 09-04 前端适配统一 Agent

**工作树**：`/Users/donts/Desktop/DontsKb-redesign`，分支 `redesign`，开发服务器端口 5174。

后端已经在 `DontsKb-server` 的 `agent-unified` 分支（`c1e4591`）落地统一 Agent，尚未合入后端 `main`，本地 8080 也还没换。本任务只改前端，行为全部用单测和路由拦截覆盖，**不连接、不重启 8080，不跑真实模型**。

依据后端设计 `DontsKb-server` 仓库 `docs/superpowers/specs/2026-11-10-unified-agent-design.md` 与契约 `DontsKb-server-unified/backend-app/src/main/resources/static/openapi.yaml`。

## 先做：重新生成 API 类型

```bash
cd packages/api-client && node scripts/generate-backend.mjs --source /Users/donts/Desktop/DontsKb-server-unified/backend-app/src/main/resources/static/openapi.yaml
```

只提交这次生成改动的文件。生成后 `AgentTask.kind` 与 `requestedKind` 的枚举变成 `agent | answer | research | edit | collect | action`，`AgentEvent.kind` 去掉 `kind_resolved`、增加 `thinking_delta`，`AgentProposal.kind` 增加 `document_create`，`AgentCreateTask.kind` 只剩 `agent`。

## 行为变化（按文件）

### 1. 提交任务不再传类型

`personal-agent-api.ts` 创建任务时去掉 `kind: 'auto'`，请求体不带 `kind`（后端缺省即为 `agent`）。同步更新 `personal-agent-api.test.ts`。

### 2. 事件流（`task-stream.ts` 与 `task-stream.test.ts`）

- `eventValue` 的合法事件类型改为 `task`、`message_delta`、`thinking_delta`、`result`、`error`、`activity`、`approval`。`kind_resolved` 一律视为非法，抛 `TaskResyncRequired`。
- `thinking_delta` 不改任务快照字段，只把事件追加到该任务的 `activityEvents`（与 `activity` 同样的追加方式），用于界面回放思考过程。
- 删除按 `kind_resolved` 回填 `task.kind` 的分支。

### 3. 执行步骤与思考过程（`messages/task-message.tsx` 与其单测）

- 删除“已判断为：…”那一行（`task.requestedKind === 'auto'` 的判断）。
- 工具名中文映射补齐统一目录里新增的四个：`prepare_document_create` → `准备新建页面提案`，`read_capture` → `读取收集条目`，`list_connection_tools` → `查看可用服务`，`query_connection` → `查询服务`。未知工具名仍显示原文。
- `kind` 的中文映射增加 `agent: '助手'`，并在 `messages/task-row.tsx` 的“目标与范围”说明里增加 `agent: '由助手自行决定步骤，写入须逐项确认'`。
- 思考过程：当任务的 `activityEvents` 里有 `thinking_delta` 时，在执行步骤区域上方渲染一个 `<details>`，摘要文案固定为“思考中…”，展开后按事件顺序拼接 `payload.text`。任务仍在输出（`data-streaming=true` 的那个状态）时默认展开，结束后默认收起。没有思考事件时不渲染该元素。

### 4. 新建页面提案（`proposals/proposal-card.tsx`、`proposals/proposal-controller.tsx` 及其单测）

`document_create` 复用文章修改提案的展示，差异只有这几处：

- 卡片标题用“新建《标题》”，标题取详情的 `afterTitle`。
- 不显示“基于第 N 版”。
- 对比视图的左侧固定为“（新页面）”，右侧为详情里的标题加正文。
- 确认回执的提示为“已创建新页面”，并给出“打开文章”链接，目标用回执的 `targetId`。
- `proposal-controller.tsx` 里所有按 `document_edit` 触发的确认后处理（刷新文档、失效查询）对 `document_create` 同样执行，另外再失效文档树查询 `documentTreeQueryKey`（从 `features/documents/use-create-page.ts` 引入），让侧栏出现新页面。无障碍标签用“新建页面提案”。

### 5. 端到端（`tests/e2e/redesign/agent.spec.ts`）

- 把断言 `kind_resolved` 或“已判断为”的用例改为断言不再出现该事件与文案。
- 新增一个拦截用例：脚本化的事件流依次给出 `thinking_delta`、`activity`（`currentAction` 为 `prepare_document_create`）、一个 `document_create` 提案。断言“思考中…”可展开且包含思考文本、执行步骤显示“准备新建页面提案”、提案卡片标题为“新建《…》”、确认前不出现“打开文章”、确认后出现并指向回执里的页面。

## 验收命令

```bash
cd apps/web && pnpm check && pnpm test
pnpm exec playwright test tests/e2e/redesign/agent.spec.ts
```

`agent.spec.ts` 需要开发服务器在 5174 以 `VITE_AGENT_PREVIEW=true` 运行；若未运行，用项目既有方式启动后再跑，**不要**为此重启 8080。

## 提交

分两个提交：

1. `chore(api-client): 同步统一 Agent 契约`（只含生成文件）
2. `feat(agent): 适配统一 Agent 的事件与新建页面提案`（其余改动）

提交前 `git diff --check` 必须干净。不要提交 `node_modules`、截图目录和任何 `.env`。
