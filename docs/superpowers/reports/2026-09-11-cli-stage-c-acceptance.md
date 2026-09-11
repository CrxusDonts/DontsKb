# CLI 阶段 C 验收记录（资源闭环）

日期：2026-09-11。基线：worktree `.worktrees/cli`（分支 `codex/cli`）。范围：任务书阶段 C —— `images/diagrams/attachments` 便捷命令、资源缓存与准备状态、Draw.io renderer adapter、SDK `assets.access`。

## 验证证据（按类型区分）

### 单元测试（vitest，无数据库、无浏览器、无真实对象存储）

| 范围 | 结果 |
| --- | --- |
| `apps/cli` unit 全量（含新增 `resources.test.ts` 8 例、`renderer.test.ts` 6 例、`commands-resources.test.ts` 15 例） | 73/73 通过 |
| `packages/sdk` unit（`assets.access` 加入后全量） | 68/68 通过 |
| `@dontskb/sdk` / `@dontskb/cli` `tsc --noEmit`（strict + exactOptionalPropertyTypes） | 通过 |
| `apps/cli` esbuild 构建 | 通过（`dist/cli.js`） |

关键单测覆盖：magic bytes 检测（伪造扩展名无效）、20MiB 上限、期望类型强制、asset 缓存 round-trip 与损坏容错、`ensureAsset` 缓存命中不上传 / `unknown_outcome` 不写缓存、renderer 参数数组与临时目录、超时/无输出/显式 executable 缺失、成对上传第二份失败（非零退出、compile 未调用、缓存保留已知 source；重试成功且不重传 source）。

### 真实服务器 + 真实对象存储（dev 栈：API :3000，MinIO S3，scratch 库 `dontskb_dev_authcheck`）

使用构建后的 CLI 产物（`apps/cli/dist/cli.js`），会话 `--config-dir /tmp/dontskb-cli-verify/profile`：

1. `docs create --title "CLI 阶段C 资源验证"` → revision 1。
2. `images insert`（img-a.png，`--at end --alt --width-percent 60 --alignment center`）→ 真实上传（assetId `e68efcb8…`，size 79）→ PreparedChange 落盘 → `changes preview` → `changes commit` → revision 2，块 attrs 含全部显示属性与服务端资源元数据。
3. `images replace`（img-b.png，`--base-revision 2`）→ commit → revision 3：assetId 更新为 img-b 的 `cd85d033…`，`alt/widthPercent/alignment/blockId` 全部保留（服务端 `replaceImage` 保留显示属性、填充资源元数据语义）。
4. `docs versions`（5 条历史）+ `assets download <旧 assetId>` → 字节与本地 img-a.png `cmp` 一致（IDENTICAL）——替换后旧资源仍可读，资源不可变。
5. `diagrams render --source arch.drawio --out rendered.png` → 真实 draw.io 桌面应用（`/Applications/draw.io.app/Contents/MacOS/draw.io`）导出 PNG 244×264、10887 字节；`file` 确认 PNG 签名，`sips` 确认像素尺寸。
6. `diagrams insert`（source=arch.drawio + preview=真实渲染 PNG，`--title --width-percent 80`）→ 两个资产成对上传 → commit → revision 4，`diagram` 块含 `sourceAssetId/previewAssetId/title/widthPercent`。
7. 负路径（服务端引用校验）：`diagrams insert --source-asset-id <真实> --preview-asset-id <随机 UUID>` → `changes commit` → HTTP 404 `ASSET_NOT_FOUND`，之后 `docs get` 确认 revision 仍为 4、块数不变——伪造资产引用在事务内回滚，正文不变。
8. `attachments insert`（notes-v1.md）→ `text/markdown` 由扩展名映射正确识别 → revision 5。
9. `attachments replace`（notes-v2.md）→ commit → revision 6：`assetId/filename/mimeType/size` 四字段同步（text/markdown、57 字节），`blockId` 保留；下载新资产与本地 notes-v2.md `cmp` 一致——元数据与实际字节相符。
10. `diagrams download` → `<blockId>-source.xml`（与提交的 XML `cmp` 一致）与 `<blockId>-preview.png`（PNG 244×264）写出，输出含两个资产的 ID 与本地路径。
11. 缓存复用：同字节副本 `assets upload img-a-copy.png` → 返回首次上传的 ID `e68efcb8…` 与首次元数据，未重复上传，缓存条目数不变。
12. `diagrams replace`（真实改动的源 v2 + 重新渲染的 PNG，`--base-revision 7`）→ commit → revision 8：`replaceDiagram` 单操作同时更新 `sourceAssetId`（`c12b7396…`）与 `previewAssetId`（`9dfbcae4…`），`blockId/title/widthPercent` 保留。

## 本次发现并修复的缺陷

- **renderer 超时挂起（真实缺陷，单测发现）**：Node `spawn` 自带 `timeout` 只 SIGKILL 目标进程，不销毁继承的 stdio 管道——孙进程（如 `sleep`）持有管道时 `close` 事件迟迟不触发，CLI 挂起 10 秒。修复：手动 `setTimeout` 定时器（SIGKILL + 显式 destroy stdout/stderr）+ 监听 `exit` 事件 + `timedOut` 标志区分信号来源。
- 插曲（非缺陷）：首次真实 `diagrams replace` 使用的 sed 未命中任何内容，v2 源与原文件字节相同 → 资产缓存按设计命中同一 ID 对，提交后 assetId 不变。该现象反向证实了"同字节 → 同资产 ID"的缓存键行为；随后用真实改动的源重做，得到预期的新 ID 对。

## 环境限制与说明

- "第二份上传失败时正文不变"的失败注入由单元层真实 HTTP mock（`failPutFor` 控制 PUT 500）覆盖 prepare 端行为；服务端资产引用校验拒绝伪造 ID 的路径已在本节第 7 条真实验证（同一事务校验机制 `validateAssetReferences` 同时覆盖 preview 与 commit）。
- 渲染仅验证第一页导出（源为单页 mxfile）；多页源保留完整 XML 的行为由内容层保证，CLI 未改动源文件字节。
- 本机根级 `corepack pnpm check` / `test:artifact` 因 pnpm 版本冲突不可用，验证均按分包命令执行。
- 验证用 scratch 库与 `/tmp/dontskb-cli-verify/` 为一次性环境，最终交付时清理；文档中不出现任何凭据或签名 URL。
