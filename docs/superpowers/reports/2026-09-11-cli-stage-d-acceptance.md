# CLI 阶段 D 验收记录（交付与真实隔离验收）

日期：2026-09-11。基线：worktree `.worktrees/cli`（分支 `codex/cli`）。范围：任务书阶段 D —— 包交付（bin/shebang、ESM 产物）、`schema` 命令、子进程行为测试、仓库外真实隔离验收、文档交付与整体架构 review。

## 交付物

- **包入口**：`package.json` `bin: { dontskb: dist/cli.js }`；esbuild `--format=esm --platform=node --target=node22` 打包，banner 注入 `#!/usr/bin/env node`，构建后 `chmod +x dist/cli.js`。
- **schema 命令**：`scripts/generate-intent-schema.mjs` 从 `packages/api-client/openapi.json` 提取 `DocumentContentCompileDto.edits` 的 10 个意图与 `DocumentContentCompiledDto.operations` 的 7 个底层操作，生成 `src/intent-schema.generated.ts`（提交进 git，与仓库 openapi → `schema.d.ts` 生成模式一致）。`schema [group.command]` 同时反射命令表（usage、选项、退出码），不维护第三套手写 schema；提供 Agent 使用文档但不自动修改用户 Agent 配置。
- **文档**：`docs/cli.md`（安装、输出与退出码约定、设备授权、意图变更工作流、资源命令、Draw.io 渲染、安全边界）、`docs/README.md` 导航行、`README.md` CLI 描述两处更新。

## 验证证据（按类型区分）

### 类型与单元（vitest / tsc，无数据库、无浏览器）

| 范围 | 结果 |
| --- | --- |
| `apps/cli` `tsc --noEmit`（src + tests，strict + exactOptionalPropertyTypes） | 通过 |
| `apps/cli` unit 全量（含 `schema.test.ts` 5 例、resources 新增 MIME/扩展名分支 2 例） | 80/80 通过 |
| `packages/sdk` check / unit / build | 通过，68/68 |
| `apps/cli` esbuild 构建（含 shebang + chmod） | 通过（`dist/cli.js` 144.6kb，首行 `#!/usr/bin/env node`） |

schema 单测覆盖：命令列表与退出码表；`schema changes.prepare` 附 `edits`（10 意图）与 `operations`（7 操作）及"生成自公开 OpenAPI 契约"的 authority 说明；`schema images.insert` / `schema diagrams.render` 反射 usage 与选项；未知命令 exit 2；漂移测试逐项比对生成产物与 `openapi.json` 源（意图与操作双覆盖）。

### 子进程级（真实 spawn `dist/cli.js`，`tests/process/cli-process.test.ts`）

6/6 通过：`help` 走 stdout；`schema get` 输出单个合法 JSON 且 stderr 为空；未知命令 exit 2 + stderr JSON 信封；`--format text` 输出 `error [usage]:` 文本；无会话的业务命令 exit 3 `auth_required`；**SIGINT 中断进行中的请求 → exit 130 + `canceled`，stdout 无残留**（挂起服务器 + 真实信号 kill）。

### 仓库外真实运行（cwd `/tmp/outside-verify`，dev 栈 API :3000 + MinIO + scratch 库）

使用构建后的 `dist/cli.js`，全程不进入仓库源码目录：

1. `docs create` → 「仓库外验收页」`6ea6fbc0-921e-45ad-b2e9-e93b52058d78`。
2. `changes prepare --file edits.json`（意图 `insert --at end --markdown`）→ `changes commit` → heading + 段落真实落库（journal 记录 content 投影可见）。
3. `docs search` 命中新页标题。
4. `images insert img-a.png` → 资产 `e68efcb8…`、`assetImage` 块落库。
5. `diagrams render --source … --out out-render.png` → 真实 draw.io 桌面导出 PNG 10887 字节。
6. `diagrams insert`（source + preview 成对）→ journal `68b91021`：baseRevision 3，`sourceAssetId 63fb7abf…` + `previewAssetId e6d6b47f…` 单次 commit。
7. 清理收尾（trash 路径）。

## 本次发现并修复的缺陷

- **SIGINT 后进程挂起（真实缺陷，子进程测试发现）**：SIGINT 后 abort 生效、`canceled` 错误已输出，但进程不退出——被 abort 的请求使 undici socket 保持打开，事件循环无法清空。此前被 `--timeout` 掩盖（`AbortSignal.timeout` 到期会销毁连接兜底）。修复：`main()` 记录 interrupted 标志，catch 中中断场景强制 `process.exit(exitCode)`。
- **renderer 渲染期间无中断路径（review 发现）**：`RenderOptions` 增加 `signal` 透传至 `runRenderer`，abort 时 SIGKILL 子进程、销毁 stdio 管道并抛 `canceled`；`diagrams render` 传入 `ctx.signal`。
- **架构 review（子代理执行，无严重问题）其余修复**：
  - 400/422 HTTP 错误归为 `usage` 并透出 problem details `issues`（Agent 可读到字段级校验原因）；internal extra 键统一为 `problemCode`。
  - `emitError` 先展开 `extra` 再写 `code`，防止 `extra.code` 覆盖信封错误码。
  - CLI 资源 MIME 检测与服务端资产域规则对齐：GIF/PDF/ZIP 完整 magic 签名、文本内容拒绝 `<!doctype html`/`<html`/`<svg`、`.json` 需可解析、非法 UTF-8 拒绝、危险扩展名黑名单（`.exe/.sh/.html/.svg` 等）本地拒绝先于上传；新增对应单元测试。
  - `attachments replace` 注释失真修正；schema 漂移测试补 `operations` 比对。

## 环境限制与说明

- 真实浏览器授权流（设备码 + 轮询）在阶段 A 已验收，本阶段未重复浏览器环节。
- 渲染仅验证单页 mxfile 首页导出。
- 本机根级 `corepack pnpm check` / `test:artifact` 因 pnpm 版本冲突不可用，验证均按分包命令执行。
- 验证用 scratch 库与 `/tmp/outside-verify`、`/tmp/dontskb-cli-verify` 为一次性环境，最终交付时清理；文档与本记录不含凭据或签名 URL。
