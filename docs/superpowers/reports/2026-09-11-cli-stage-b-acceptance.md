# CLI 阶段 B 验收记录（内容阅读与意图编译闭环）

日期：2026-09-11。基线：worktree `.worktrees/cli`（分支 `codex/cli`）。范围：任务书阶段 B —— 共享内容协议 HTTP 化、SDK `documents.read/compile`、CLI `search/docs/blocks/changes` 命令。

## 验证证据（按类型区分）

### 单元与 HTTP 测试（vitest，无浏览器、无外部依赖）

| 范围 | 结果 |
| --- | --- |
| `apps/api` 全部 unit + http（含新增 content-view 11 例、content-edits 14 例、document-content-service 7 例、document-content.controller 10 例） | 587/587 通过 |
| `packages/sdk` unit（含 read/compile 路由与 changes 改动后全量） | 61/61 通过 |
| `apps/cli` unit（含新增 commands.test.ts 7 例：读取透传 query、search/versions、404→exit 5、意图经 compile 再 prepare、operations-file 直通且不触发 compile、preview 不写入 + commit、409→exit 6） | 35/35 通过 |
| `@dontskb/sdk` / `@dontskb/cli` `tsc --noEmit` | 通过 |

### 真实 PostgreSQL + 真实服务器（dev 栈：tsx watch API :3000，scratch 库 `dontskb_dev_authcheck`，账号 `cli-verify@local.test`）

使用构建后的 CLI 产物（`apps/cli/dist/cli.js`，esbuild bundle）：

1. 设备授权重登录：CLI `auth login` 发起轮询 → 以所有者会话调用 `POST /api/v1/auth/device/decision`（与授权页同端点）→ CLI 收尾写会话，`auth status` 返回 active 身份。
2. `docs create --title` → revision 1，含一个空段落。
3. `docs read`（markdown 默认）与 `docs read --view outline`（blockId+类型+文本行）正常。
4. `changes prepare --file`（意图 `{type:'insert', afterBlockId, markdown}`）→ 真实 `POST /api/v1/documents/{id}/edits/compile` 编译为 `insertBlocks` 操作 → SDK 冻结（绑定 baseUrl/用户/工作区/幂等键/sha256 摘要）→ `--out` 落盘。
5. `changes preview --file` → 响应 `preview:true`，读回 revision 仍为 1（预览不写入）。
6. `changes commit --file` → revision 2，`totalBlocks` 1→2，正文含插入文本（写入原子生效）。
7. 对同一 prepared 文件再次 `changes resume` → `replayed:true`，revision 仍为 2，正文与块数不变（幂等重放，不产生额外修改）。
8. `docs versions` → 3 条历史记录。
9. 收尾 `docs trash --base-revision 2` → revision 3、status trashed。

## 本次发现并修复的缺陷

- **SDK `changes.prepare` 在新进程不可用（真实缺陷）**：`restore/prepare` 原要求内存中的 `session.identity()`，而全新进程只有刷新后才有内存身份，导致"保存 prepared change → 新进程 commit/resume"的恢复主流程必挂。修复：`SessionManager` 新增 `storedIdentity()`（内存优先，回退持久化会话记录，不触网）；`prepare` 改为 async 并用其兜底；`restore` 的绑定检查改为"内存已知才校验"，`preview/commit` 在 journal 写入前显式 hydrate 并强制绑定（绑定先于 journal 落盘的顺序保持不变）。同步更新 SDK 单测/artifact/integration 调用点与 README、示例。
- API `DocumentContentService.compile` 对意图输入裸 `.parse` 抛 `ZodError`，改为 `parseContentInput` 使错误类型走 `ContentProtocolError`。
- CLI 错误映射补充：HTTP 409 problem details（`DOCUMENT_REVISION_CONFLICT` 等，SDK kind 为 `http`）映射到 `conflict`（exit 6）。

## 环境限制与说明

- 本机根级 `corepack pnpm check` / `test:artifact` 因 pnpm 版本冲突不可用，验证均按分包命令执行（`corepack pnpm --filter <pkg> exec …`）。
- 设备授权的浏览器确认 UI 流已在阶段 A 验证；本次重登录经由授权页同款 decision API 完成（浏览器自动化不提交密码）。
- 验证用 scratch 库与 `/tmp/dontskb-cli-verify/` 为一次性环境，最终交付时清理；浏览器登录凭据属 throwaway，已验证后不复用。
