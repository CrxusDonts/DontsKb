# CLI 使用指南

`@dontskb/cli`（命令 `dontskb`）是自托管知识库的命令行客户端，面向外部 Agent 与脚本：通过浏览器完成一次设备授权后，Agent 即可无密码地搜索、阅读、检索历史，并以"准备—预览—提交"的方式原子修改内容与资源。CLI 不嵌入模型，不提供内部 Agent 的聊天/运行/审批入口；授权、编译与校验始终由服务器完成。

## 安装（本地构建）

需要 Node.js 22.22+ 与 Corepack pnpm：

```bash
corepack pnpm install
corepack pnpm --filter @dontskb/sdk build
corepack pnpm --filter @dontskb/cli build
```

构建产物为单文件 ESM：`apps/cli/dist/cli.js`（带 `#!/usr/bin/env node`，构建后自动加可执行位）。可直接以路径调用，或用 `npm link` / `pnpm link` 从 `apps/cli` 注册全局 `dontskb` 命令。契约更新后，意图/操作 schema 切片需重新生成（提交前执行）：

```bash
corepack pnpm --filter @dontskb/cli exec node scripts/generate-intent-schema.mjs
```

## 输出与退出码约定

- stdout 永远只含一个结果 JSON 文档（`--format text` 时为人类可读文本）；进度、链接与确认消息走 stderr。
- 错误输出一个 JSON 文档（stderr），含 `schemaVersion`、稳定 `code`、`retryable`，需要时附 `nextAction`、`currentRevision`、`issues`、`blockId` 等字段。
- 退出码：`0` 成功；`1` 内部错误或渲染器不可用；`2` 参数错误；`3` 未授权；`4` 拒绝访问；`5` 未找到；`6` 修订冲突；`7` 未知结果（请求可能已生效）；`8` 网络/服务器忙；`130` 被中断（SIGINT）。
- 全局选项：`--profile`、`--config-dir`（隔离全部配置与状态）、`--format json|text`、`--timeout <秒>`、`--version`、`--help`。

## 认证（浏览器设备授权）

```bash
dontskb auth login                      # 打开浏览器完成设备批准
dontskb auth login --server <url> --name "My Agent" [--no-browser]
dontskb auth status                     # 当前会话状态
dontskb auth logout                     # 撤销本机会话
```

登录在浏览器中完成所有者批准；CLI 轮询仅持有短确认码，凭据不出现在 URL 或日志中。访问令牌只驻留内存，刷新凭据持久化于状态目录（默认 `~/.config/dontskb/` 与 `~/.local/state/dontskb/`；`--config-dir` 可整体重定向）。会话过期时自动刷新，刷新轮换与撤销语义与 Web 端一致。

多配置文件用 `config list` / `config use` 管理。

## 阅读与检索

```bash
dontskb search "<query>" [--limit 10]
dontskb docs tree [--include-trashed]
dontskb docs get <documentId>
dontskb docs read <documentId> [--view markdown|outline|blocks] [--block-id <id>] [--cursor <c>]
dontskb blocks get <documentId> [--block-id <id>]
dontskb docs versions <documentId>
dontskb docs version <documentId> <versionId>
```

`docs read` 默认每页 12000 字符并返回 `nextCursor`；`blocks` 视图返回带 `blockId` 的块行与资源引用。历史版本不可原地改写，旧版本引用的资源始终可读。

## 变更工作流（prepare → preview → commit）

所有写入（文本与资源）都是两步的：先 `prepare` 生成本地 PreparedChange（未写任何内容），再 `commit` 原子提交。

```bash
dontskb changes prepare <documentId> --base-revision <n> --file edits.json [--title "…"] [--out prepared.json]
dontskb changes preview --file prepared.json
dontskb changes commit --file prepared.json
dontskb changes resume  --file prepared.json   # 提交被打断后重发；永不重新编译
```

- `--file` 接受意图编辑数组（推荐）；`--operations-file` 接受底层操作数组（专家通道），二者互斥。
- PreparedChange 绑定 `baseRevision`、服务器、用户与幂等键并带 sha256 摘要；修订冲突（退出码 6）不会覆盖他人修改。
- 同一 prepared 文件重复 `commit`/`resume` 是幂等的（`replayed: true`），不产生额外修改。
- 意图编辑的权威格式来自公开契约，随时可取：

```bash
dontskb schema changes.prepare
```

常用意图（`edits.json` 数组元素；新内容的 `blockId` 由服务器统一分配，不需也不应自造）：

| type | 必填 | 说明 |
| --- | --- | --- |
| `insert` | 恰一个锚点 + 恰一片段 | 锚点：`afterBlockId` / `beforeBlockId` / `parentBlockId`（可配 `at: start\|end`）；片段：`markdown` 或 `blocks` |
| `replace` | `blockId` + 片段 | 整块替换 |
| `replace_text` | `blockId`、`find`、`replace` | 精确文本替换，多义时报错 |
| `delete` | `blockIds` | 删除块 |
| `move` | `blockIds` + 恰一个锚点 | 移动块 |
| `set_attributes` | `blockId`、`attributes` | 修改显示属性（如 alt、widthPercent） |
| `set_image` | `blockId`、`assetId` | 指向新图片资源 |
| `set_diagram` | `blockId`、`sourceAssetId`、`previewAssetId` | 成对更新图表源与预览 |

## 资源命令（图片 / 图表 / 附件）

资源便捷命令自动完成"检查目标修订 → 上传（或复用缓存）→ 生成 PreparedChange"，**不暗中提交**；均要求 `--base-revision`，均支持 `--out <prepared.json>`。

```bash
# 图片
dontskb images insert <documentId> --file img.png --base-revision <n> --after-block-id <id> \
  [--alt "…" --width-percent 60 --alignment center]
dontskb images replace <documentId> --block-id <id> --file img.png --base-revision <n>
dontskb images update  <documentId> --block-id <id> --base-revision <n> [--alt --width-percent --alignment]

# 图表（源与预览总是成对提交；单独换 XML 不换预览被拒绝）
dontskb diagrams insert <documentId> --source arch.drawio --preview arch.png --base-revision <n> --at end \
  [--title "…" --width-percent 80]
dontskb diagrams replace <documentId> --block-id <id> --source <f.drawio> --preview <f.png> --base-revision <n>
  # 或引用已上传资产：--source-asset-id <id> --preview-asset-id <id>
dontskb diagrams update  <documentId> --block-id <id> --base-revision <n> [--title --width-percent --alignment]
dontskb diagrams download <documentId> --block-id <id> [--dir <dir>]   # 下载源 XML 与 PNG 预览

# 附件（替换保留块身份与展示字段，元数据与实际字节一致）
dontskb attachments insert <documentId> --file <any> --base-revision <n> --before-block-id <id>
dontskb attachments replace <documentId> --block-id <id> --file <any> --base-revision <n>

# 裸资产
dontskb assets upload <file>            # 按内容缓存；相同字节不会重复上传
dontskb assets upload <file> --asset-id <id>   # 把可能已上传的资产登记进缓存
dontskb assets download <assetId> --out <file>
```

语义与保护：

- 替换类命令先校验目标块类型与 `baseRevision`，再上传；显示属性与块身份在替换中保留，元数据由服务器资源记录填充。
- 资产缓存按 `sha256:size:mime` 记录于配置文件目录；同一字节内容跨命令复用，不重复上传。
- 上传成功但后续失败时，命令返回已知资产 ID 与本地准备状态，按原请求重试即可，不要盲目重传；结果未知（退出码 7）时先核对再登记，不得臆测。
- 伪造或不存在的资产引用在服务端事务内校验，提交失败且正文不变。
- 图表渲染（见下）产出的 PNG 仅是预览；替换后请人工核对预览与源一致。

### Draw.io 渲染（本地）

```bash
dontskb diagrams render --source arch.drawio [--out preview.png] [--page 1] \
  [--executable /path/to/draw.io] [--timeout-ms 30000]
```

使用本机安装的 draw.io 桌面应用导出所选页（默认第一页，页序号从 1 计）为 PNG；源文件保留全部页。参数数组调用、无 shell 拼接、受控临时目录；XML 永不出本机。未安装渲染器时返回 `renderer_unavailable`（退出码 1），不会假装渲染成功；渲染器输出的正确性需人工核对，CLI 不校验源与预览的视觉一致性。

## 机器可读命令参考

```bash
dontskb schema                  # 全部命令与退出码
dontskb schema <group.command>  # 单命令：位置参数、选项、usage
dontskb schema changes.prepare  # 额外附意图编辑与底层操作的权威 schema
```

schema 输出由 CLI 命令表反射，意图/操作 schema 由公开 OpenAPI 契约生成（`apps/cli/scripts/generate-intent-schema.mjs`），不存在第三份手写定义。

## 安全边界

- 认证凭据只经 Bearer 头传输；不出现在 URL、stdout、日志或 PreparedChange 中。
- 对象存储使用限时预签名授权，签名 URL 不落盘、不打印、不写日志。
- `--config-dir` 可将全部配置/状态/缓存隔离到指定目录，适合并行验收与多服务器。
- CLI 只通过公开 API 访问知识库，不直接连接数据库。
