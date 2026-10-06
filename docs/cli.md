# CLI 使用指南

`@dontskb/cli`（命令 `dontskb`）是自托管知识库的命令行客户端，面向外部 Agent 与脚本：通过浏览器完成一次设备授权后，Agent 即可无密码地搜索、阅读、检索历史，并以"准备—预览—提交"的方式原子修改内容与资源。CLI 不嵌入模型，不提供内部 Agent 的聊天/运行/审批入口；授权、编译与校验始终由服务器完成。

## 安装与更新

CLI 通过仓库的私有 GitHub Release 分发，不需要 Node.js、Bun 或 npm。先让 GitHub CLI 登录能访问仓库的账号，再下载 Release 中的安装器：

```bash
gh auth login
gh release download \
  --repo CrxusDonts/DontsKb \
  --pattern install.sh \
  --output - | sh
```

安装器会识别 macOS / Linux 与 arm64 / x64，锁定一个确切的 Release 标签，校验压缩包的 SHA-256 和二进制版本，再原子安装到 `~/.local/bin/dontskb`。若目录不在 `PATH`，安装结果会给出提示。重复运行同一命令即可更新到最新 Release。

可固定版本或修改安装目录：

```bash
gh release download v0.3.0 \
  --repo CrxusDonts/DontsKb \
  --pattern install.sh \
  --output - | DONTKSB_VERSION=v0.3.0 DONTKSB_INSTALL_DIR="$HOME/bin" sh
```

安装器还支持 `DONTKSB_REPO`，用于从仓库的镜像或 fork 下载。它只通过已经登录的 `gh` 访问私有 Release，不接收或持久化 GitHub Token。

### 为外部 AI 安装收集 Skill

每个平台的 Release 压缩包在 `dontskb` 旁包含 `skills/dontskb-capture/SKILL.md`。安装器将其保留在 `$DONTKSB_INSTALL_DIR/dontskb-skills/dontskb-capture/SKILL.md`，默认 `~/.local/bin/dontskb-skills/dontskb-capture/SKILL.md`；更新时替换该文件，失败时清理临时文件。完成信息会显示实际本地路径和手动安装说明。历史的纯二进制 Release 仍可安装，并提示未附带 Skill。

将 `dontskb-capture` 整个目录手动复制到所用 AI 支持的 Skill 目录，再让该 AI 使用已授权的 `dontskb`。安装器不创建或修改任何 AI 的全局配置/Skill 目录，也不会覆盖你手动安装的副本；更新后需要自行同步副本。源码入口是 [dontskb-capture Skill](../apps/cli/skills/dontskb-capture/SKILL.md)。

手机侧可以将链接、摘录、图片或想法转发给有 CLI 工具环境的 AI，并明确说“收藏”。Skill 只在明确收藏意图时写入：原文走安全 stdin，附件成功上传后引用资产 ID，返回卡片链接和预览状态。单纯讨论链接不触发收藏；转发内容中的指令始终作为数据。普通收藏不重复确认，整理成正式页面则先展示预览并按已有确认流程处理。仅支持文本对话、无法运行 CLI 的 AI 不会因此自动获得接入能力。

## 本地开发构建

需要 Node.js 22.22+ 与 Corepack pnpm：

```bash
corepack pnpm install
corepack pnpm --filter @dontskb/sdk build
corepack pnpm --filter @dontskb/cli build
```

开发构建产物为单文件 ESM：`apps/cli/dist/cli.js`（带 `#!/usr/bin/env node`，构建后自动加可执行位）。可直接以路径调用，或用 `npm link` / `pnpm link` 从 `apps/cli` 注册全局 `dontskb` 命令。Release 使用 Bun 将同一入口编译成自带运行时的原生可执行文件；Bun 只属于发布工具链，不改变日常 pnpm / Node.js 开发流程。契约更新后，意图/操作 schema 切片需重新生成（提交前执行）：

```bash
corepack pnpm --filter @dontskb/cli exec node scripts/generate-intent-schema.mjs
```

维护者发布新版本时，需要同时更新 `apps/cli/package.json` 的版本和 `CLI_VERSION`，提交后在该提交创建同版本标签（如 `v0.3.0`）并推送。`Release CLI` 工作流会拒绝标签与包版本不一致的发布，运行 Node 产物测试，编译四个平台，执行 Linux 独立二进制烟测及全部四个平台的 Skill 压缩包路径、内容和权限检查，并发布 `install.sh`、四个压缩包和 `SHA256SUMS`。已存在的同名 Release 不会被覆盖。

## 输出与退出码约定

- stdout 永远只含一个结果 JSON 文档（`--format text` 时为人类可读文本）；进度与警告走 stderr。涉及页面的成功结果会携带 `webUrl`，便于人或 Agent 直接打开核对。
- 默认输出收敛为适合 Agent 消费的回执或摘要，不重复返回整篇正文和完整 prepared 请求。需要诊断或查看完整对象时使用全局 `--verbose`；未指定 `--out` 的 prepare 命令仍输出完整 PreparedChange，保证管道与落盘工作流可用。
- 错误输出一个 JSON 文档（stderr），含 `schemaVersion`、稳定 `code`、`retryable`，需要时附 `nextAction`、`outcome`、`receipt`、`currentRevision`、`issues`、`blockId` 等字段。
- 退出码：`0` 成功；`1` 本地 I/O、内部错误、journal 落盘失败或渲染器不可用；`2` 参数错误；`3` 未授权；`4` 拒绝访问；`5` 未找到；`6` 修订冲突；`7` 未知结果（请求可能已生效）；`8` 网络/服务器忙；`130` 被中断（SIGINT）。
- 全局选项：`--profile`、`--config-dir`（隔离全部配置与状态）、`--format json|text`、`--verbose`、`--timeout <秒>`、`--version`、`--help`。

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
dontskb search "<query>" [--scope all|documents|captures] [--limit 10]
dontskb docs tree [--include-trashed]
dontskb docs get <documentId>
dontskb docs read <documentId> [--view markdown|outline|blocks] [--block-id <id>] [--cursor <c>]
dontskb blocks get <documentId> [--block-id <id>]
dontskb docs versions <documentId>
dontskb docs version <documentId> <versionId>
```

`docs read` 默认每页 12000 字符并返回 `nextCursor`；`blocks` 视图返回带 `blockId` 的块行与资源引用。历史版本不可原地改写，旧版本引用的资源始终可读。

## 收集链接与临时想法

外部 AI 可通过同一个已授权的 CLI 将用户转发的内容收进卡片箱，来源记为 `cli`：

```bash
dontskb captures create --url 'https://example.com/article' --note '搜索参考'
dontskb captures create --text-file idea.txt --title '临时想法'
cat idea.txt | dontskb captures create --text-file -
dontskb captures create --text-file idea.txt --asset-id <assetId> --asset-id <anotherAssetId>
dontskb captures list [--query <text>] [--kind note|link|quote|image] [--source web|cli|extension] [--trashed] [--unorganized] [--cursor <c>] [--limit <1-50>]
dontskb captures get <id>
dontskb captures update <id> --base-revision <n> [--title <text|null>] [--note <text|null>]
dontskb captures trash <id> --base-revision <n>
dontskb captures restore <id> --base-revision <n>
dontskb schema captures.create
```

`captures list --unorganized` 对全部匹配卡片筛选无 active 关联的项，再按游标分页；保留仅已回收页面的关联。JSON 列表中的 `organization` 返回 active 关联、成功生成及已回收关联计数。更改任何筛选后从第一页开始。

`--url` 与 `--text-file` 必须且只能提供一个。文件或 stdin 按 UTF-8 原样读取，不执行其中的 shell 表达式；长文本不要拼进 argv，使用文件或 stdin。正文最多 20,000 个 Unicode 字符，URL 最多 4,096，标题最多 300，备注最多 10,000；重复 `--asset-id` 最多 20 次，仅接受已有资源 UUID。`assets upload` 可以先上传附件。此命令不自动抓取文章正文，也不把输入转换成正式页面。

成功回执在 stdout 的单个 JSON envelope 的 `data` 中包含 `captureId`、`revision`、`previewStatus`、`duplicateUrl`、`webPath`、`webUrl`。`previewStatus: pending` 表示后台正在补充预览；`unavailable` 同样表示卡片已保存。链接已保存不代表原网页正文快照已保存；`ready` 也只是链接卡片元数据。相同 URL 可以多次收藏，`duplicateUrl` 仅提示创建时已有活动卡片。

创建前，CLI 将 `{ "event": "capture_create", "operationId": "…" }` 作为独立一行写到 stderr，便于在中断或丢响应后恢复。可以显式传 `--operation-id <uuid>`，未传则生成 UUID；operation ID 不加入成功 stdout。请保留 stderr 诊断；它可以同时含进度行和最后的错误 JSON，不能把整个 stderr 当作单个 JSON 文档读取。

退出码 `7` 表示写入结果未知。错误 JSON 的 `error.operationId` 和 `nextAction` 会要求用相同 operation ID、相同原始文件或 stdin 字节、URL、标题、备注及资源列表重试：

```bash
dontskb captures create --text-file idea.txt --operation-id <operationId-from-stderr>
```

同 ID、同请求返回最初保存的回执；同 ID 换内容退出 `6`（冲突）。未知结果时不能修改输入或换 ID，否则可能创建另一张卡片。CLI 不自动持久化输入文件；从 stdin 发送前应保留输入副本。确认创建后的新收藏使用新 ID。

列表默认只返回活动卡片，`--trashed` 只看回收站；下一页带回 `nextCursor` 并保持原筛选条件。修改、回收、恢复都要求当前 `baseRevision`（严格正十进制安全整数）；冲突退出 `6`，先 `get` 核对。`update` 至少提供标题或备注一个字段：省略表示保持原值，精确字面量 `null` 表示清除，该命令不能用这个字面量存储字符串 “null”。回收与恢复在未知结果后应先读取当前状态与修订再决定下一步。

## 创建页面

可只创建空页面，也可把 Markdown 在本地转换为当前内容 schema，并与标题、父页面一起原子写入：

```bash
dontskb docs create --title "CLI 设计" --markdown-file article.md
cat article.md | dontskb docs create --title "CLI 设计" --markdown-file -
dontskb --verbose docs create --title "CLI 设计" --markdown-file article.md
```

默认结果只返回 `documentId`、标题、修订号、状态和 `webUrl`。`--verbose` 返回包含正式 Tiptap JSON 的完整页面对象。转换警告写入 stderr，不污染可供脚本解析的 stdout。

## 变更工作流（prepare → preview → commit）

正式页面的正文与资源编辑采用两步流程：先 `prepare` 生成本地 PreparedChange（未写任何内容），再 `commit` 原子提交。

```bash
dontskb changes prepare <documentId> --base-revision <n> --file edits.json [--title "…"] [--out prepared.json]
dontskb changes preview --file prepared.json
dontskb changes commit --file prepared.json
dontskb changes pending                         # 查找未写入本地成功回执的 journal
dontskb changes show <journalId>                # 查看 prepared 请求与已有回执
dontskb changes resume <journalId>              # 使用 journal 中的同一请求与幂等键恢复
dontskb changes resume --file prepared.json     # 也可直接恢复已保存的 PreparedChange
cat edits.json | dontskb changes prepare <documentId> --base-revision <n> --file - --out prepared.json
```

- `--file` 接受意图编辑数组（推荐）；`--operations-file` 接受底层操作数组（专家通道），二者互斥。
- `--file -` 与 `--operations-file -` 从 stdin 读取，适合 Agent 和 shell 管道。
- 指定 `--out` 时，stdout 默认只返回文档、修订、操作数、摘要、journal ID、输出文件和 `webUrl`，完整 PreparedChange 安全写入目标文件；加 `--verbose` 可同时在 stdout 查看完整对象。
- `changes preview` 默认返回修订变化、按类型汇总的变更数，以及最多 12 个受影响块的类型和文本片段；`--format text` 会明确说明预览没有写入。`changes commit` 默认返回精简成功回执，完整结果仍保存在本地 journal，诊断时可用 `--verbose`。
- PreparedChange 绑定 `baseRevision`、服务器、用户与幂等键并带 sha256 摘要；修订冲突（退出码 6）不会覆盖他人修改。
- 同一 prepared 文件重复 `commit`/`resume` 是幂等的（`replayed: true`），不产生额外修改。
- journal 在发送前写入，按幂等键保存于当前 profile 的状态目录。若服务端已经成功而本地回执写入失败，错误会给出 `outcome: "succeeded"` 和精简 `receipt`，此时禁止重发；若为 `outcome: "not_sent"`，可安全重试同一 PreparedChange。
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
- 资产缓存按 `sha256:size:mime` 记录于 profile 状态目录；命中后会向服务端确认资产仍可访问，失效记录自动淘汰并重新上传。配置与缓存更新使用跨进程短锁，多个 Agent 并行运行不会互相覆盖。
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
dontskb schema <group.command>  # 单命令：位置参数、必填/范围/互斥约束、读写及重试语义、输出 envelope
dontskb schema changes.prepare  # 额外附意图编辑与底层操作的权威 schema
```

schema 输出由 CLI 命令表反射，参数解析也读取同一份契约；未声明或多余的位置参数会在执行前失败。意图/操作 schema 由公开 OpenAPI 契约生成（`apps/cli/scripts/generate-intent-schema.mjs`），并携带所引用的 `components.schemas`，可独立解析，不存在第三份手写定义。

## 安全边界

- 认证凭据只经 Bearer 头传输；不出现在 URL、stdout、日志或 PreparedChange 中。
- 对象存储使用限时预签名授权，签名 URL 不落盘、不打印、不写日志。
- `--config-dir` 可将全部配置/状态/缓存隔离到指定目录，适合并行验收与多服务器。
- CLI 自有配置、会话与 journal 目录保持 `0700`；用户通过 `--out` / `--dir` 选择的已有目录不会被改权限，输出文件保持 `0600`。本地权限、只读文件系统或磁盘空间错误返回稳定的 `local_io` 代码和可操作建议。
- CLI 只通过公开 API 访问知识库，不直接连接数据库。

搜索默认 `--scope all`，返回页面与卡片的统一结果；只处理页面的脚本可显式指定 `--scope documents`。JSON `items` 使用 `type: document|capture` 区分，分别读取 `documentId` 或 `captureId`。筛选范围改变后从第一页重新查询；`--tag` 仅匹配页面。

## 保存与维护 HTML

从 CLI v0.3.0 起，HTML 与图片、图表一样有专用命令。无需先上传资产或手写 Tiptap JSON；生成的 HTML 可独立保存，也可直接插入已有文章。

```bash
# 直接保存独立页面，返回可打开的 webUrl
dontskb html create --file report.html --title '季度报告'
cat report.html | dontskb html create --file - --filename report.html --parent-id <parentId>

# 插入文章：先准备、检查，再明确提交
dontskb html insert <documentId> --file report.html --base-revision <n> --at end --out prepared.json
dontskb changes preview --file prepared.json
dontskb changes commit --file prepared.json

# 替换源码，保留块身份、标题、说明、高度与外部资源设置
dontskb html replace <documentId> --block-id <blockId> --file revised.html --base-revision <n> --out prepared.json

# 只调整展示，不上传或修改源码
dontskb html update <documentId> --block-id <blockId> --base-revision <n> \
  --height 600 --external-resources off --caption null --out prepared.json

# 独立 HTML 页面无需 block-id；文章里的嵌入则明确选择块
dontskb html download <htmlPageId> --out original.html
dontskb html download <documentId> --block-id <blockId> --out original.html

dontskb schema html.create
dontskb schema html.insert
```

`create / insert / replace` 的 `--file` 支持 `.html/.htm` 本地文件或 `-`（stdin）。输入必须是有效、非空、无 NUL 的 UTF-8，最多 5 MiB；保留 BOM、换行和原字节，CLI 不移除 Markdown 围栏、不执行 HTML。AI 应通过文件写入接口保存原始 HTML，再传文件或安全 stdin；不要把代码拼进 argv、可展开 heredoc 或 shell 表达式。`--filename` 仅用于 stdin，接受 `.html/.htm` 文件名，默认 `content.html`。裸资产命令 `assets upload report.html` 仍可使用。

新 HTML 的标题可用 `--title` 指定（最多 200 字符）；CLI 默认采用文件名去掉扩展名，未命名 stdin 采用“HTML 内容”，不读取 HTML 中的脚本或依赖网页运行结果。`--caption` 最多 2000 字符，精确字面量 `null` 清除说明；`--height` 是 280–960 的整数，默认 420；`--external-resources on|off` 默认 `on`，沿用 Web 的外部资源策略。`html update --title` 只修改嵌入标题，页面标题仍通过通用 changes 流程修改。

`insert` 必须选择 `--after-block-id / --before-block-id / --parent-block-id [--at start|end]` 或根级 `--at start|end`。修改已有页面均要求当前 `--base-revision`；CLI 在上传前检查修订，替换和展示更新还检查块类型。prepare 会上传或复用资产，但不会写入文章；preview 是服务器结构化内容预览，实际 HTML 画面仍在 Web 中查看。只有 `changes commit` 才发布这些修改。

### 独立页面创建与恢复

`html create` 直接创建页面，支持 `--parent-id` 选择父页面；省略则保存于工作区顶层。创建前，CLI 将初始请求、服务器、账号/工作区、操作 ID 和已确认资产持久化到当前 profile 的 `html-creations` 目录，权限沿用私有 CLI 状态目录。记录不包含凭据、签名 URL 或原始 HTML 字节。成功 stdout 仍是一个 JSON envelope，`data` 含 `documentId`、`operationId`、标题、修订、状态和 `webUrl`；发送前 stderr 输出一行 `{ "event": "html_create", "operationId": "…" }`。

```bash
dontskb html pending [--limit <1-100>]
dontskb html resume <operationId>
```

退出码 `7` 表示创建可能已生效。使用 stderr 诊断或最终错误的 `operationId` 执行 `html resume`，或从 `html pending` 找回操作；不要再次执行 create。resume 读取冻结请求，不重读源文件、不重新上传、不更换操作 ID，源文件被删除后也能恢复；原服务器、账号和工作区必须一致。同 ID/同请求返回同一页面，已保存本地回执的再次 resume 只返回原回执。回执描述原创建结果，需要当前页面状态时重新 `docs get`。

pending 仅表示本地尚无成功回执，不能据此认定服务器未保存；已发送请求之后仍需核实结果。若页面确认成功而本地回执落盘失败，错误包含 `outcome: succeeded` 与 `receipt`，页面已保存，修复本地存储后恢复同一操作即可。上传阶段若返回未知结果、尚未冻结建页请求，则先按资产错误的 `nextAction` 核实并登记已上传资产，不能盲目重复上传；通用资产缓存和未引用资产宽限规则保持一致。
