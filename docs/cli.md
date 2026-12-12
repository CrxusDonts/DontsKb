# CLI 使用指南

[首页](../README.md) / [文档中心](README.md) / 多端与设计系统

DontsApp 沿用 `dontskb` 命令，已有脚本和本地配置可以继续使用。终端脚本和外部编码助手通过它搜索笔记、修改文章、整理收集箱。它使用 [公开 API](../backend/backend-app/src/main/resources/static/openapi.yaml)，附带[五项 Skills](#在外部-agent-中启用-skills)。想用工作区内的对话助手，请看[个人 Agent](internal-agent.md)。

## 先读一篇笔记

完成[安装](#下载已发布版本)和[设备授权](#本地构建与配置)后，假设你记得代码里有 `turn_end`，却想不起写在哪一篇文章里。先找页面，再找段落。

```sh
dontskb search 'turn_end' --scope documents
```

用搜索结果里的文档 ID 替换第一个示例值。读大纲，找到写着原假设的段落。把它的 `blockId` 代入最后一条命令，核对要改的原句。

```sh
document_id='00000000-0000-4000-8000-000000000007'
dontskb docs read "$document_id" --view outline
dontskb blocks get "$document_id" --block-id '00000000-0000-4000-8000-000000000008'
```

到这里都只读取数据。想改一句话，继续看[局部变更](#预览并提交局部变更)。[设计取舍](designs/agent-tool-contract-audit.md) · [源码版本](../apps/cli/package.json)

用 `dontskb --help` 查看命令组，`dontskb captures --help` 浏览卡片操作，`dontskb captures patch --help` 查看这一个操作的参数。帮助中的 `…` 表示该选项可重复传入。

## 下载已发布版本

从本仓 [Releases](https://github.com/CrxusDonts/DontsKb/releases) 下载 `vX.Y.Z` 的安装脚本或二进制，也可直接使用仓库内的安装脚本 [scripts/install-cli.sh](../scripts/install-cli.sh)。脚本默认安装到 `~/.local/bin`（可通过 `DONTKSB_INSTALL_DIR` 覆盖），通过 GitHub CLI 查询版本号最高的正式 CLI Release；设定 `DONTKSB_VERSION=vX.Y.Z` 可安装指定版本，传入 `--local-release <dir>` 可配合指定版本从本地目录安装。

## 检查与安装更新

```bash
dontskb update --check
dontskb update
```

`--check` 返回当前版本、最新 CLI 稳定版和对应发布页。有新版本时，`dontskb update` 下载本机平台的归档，校验 SHA-256、程序版本和随包 Skills，再切换当前安装。成功回执包含 `previousVersion` 和 `currentVersion`。版本相同或本地版本更高时跳过下载。公开发布可直接查询和下载；私有发布仓库或匿名请求受限时，CLI 尝试使用已登录的 GitHub CLI。

通过 `install.sh` 安装的 CLI 在交互终端后台每天最多检查一次。发现新版后，下次成功运行命令时会在 stderr 显示一次版本和升级命令。管道、CI、`--format json` 和 `--version` 跳过自动检查。设置 `DONTKSB_NO_UPDATE_CHECK=1` 可关闭自动提醒，手动检查仍然可用。

**旧版没有 update 命令时**，从目标 CLI 版本的发布页下载 `install.sh`，执行 `sh install.sh`。使用过自定义安装位置的用户应沿用原来的 `DONTKSB_INSTALL_DIR`。直接解压的便携版可用 `update --check` 获取对应发布页，替换原解压目录；源码构建可从当前分支更新并重新构建。

## 本地构建与配置

使用仓库固定的 Node >=22.22 与 `corepack pnpm`：

```bash
corepack pnpm --filter @dontskb/sdk build
corepack pnpm --filter @dontskb/cli build
node apps/cli/dist/cli.js --help
```

下文将该入口记作 `dontskb`。命令与当前实现以 `--help` 为准；本地构建不等于已发布可下载二进制。

```bash
dontskb config use default --server https://kb.example.com
dontskb auth login --name 'My Agent'       # 浏览器批准，或添加 --no-browser
dontskb auth status
dontskb auth logout
dontskb config list
```

Java 协议配置与会话保存于独立 `java-v1` 目录。默认配置根为 `$XDG_CONFIG_HOME/dontskb`，未设置时为 `~/.config/dontskb`；`--config-dir <dir>` 可隔离全部配置，`--profile <name>` 选择账号配置。设备确认码 10 分钟有效，长设备凭据不进入授权 URL。设备会话使用 30 天有效期的 opaque Bearer，不引入独立刷新凭据；活跃调用期间，当剩余有效期低于 15 天时，服务端自动滑动续期至 30 天并在响应头返回 `X-Session-Expires-At`，CLI 静默同步本地过期时间。超过 30 天未活跃或会话被撤销后重新运行 `auth login` 授权。私有资源字节通过同一认证服务器读取，不把应用凭据交给对象存储。

全局支持 `--server <origin>`、`--timeout <秒>`、`--format json`、`--version`、`--help`。结果统一输出一个 JSON envelope；进度与错误走 stderr。配置和会话文件采用原子写入与私有权限，凭据不进入结果或 prepared 文件。

## 在外部 Agent 中启用 Skills

CLI 随包内置 5 项标准 Agent Skills（源码位于 `apps/cli/skills/`），指导外部 Agent 按用户意图调用对应命令。安装后按使用的 Agent 运行一次：

```bash
dontskb skills install --agent codex
```

Claude Code 使用 `--agent claude`，Pi 使用 `--agent pi`。Codex 和 Pi 共用 `~/.agents/skills`，Claude Code 使用其配置目录下的 `skills`。只希望当前项目使用时，可指定 `dontskb skills install --dir .agents/skills` 或 `--dir .claude/skills`。打开新会话即可发现。目录约定见 [Codex Skills](https://developers.openai.com/codex/skills)、[Pi Skills](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/skills.md) 和 [Claude Code Skills](https://code.claude.com/docs/en/skills)。

| 用户想做的事 | Agent 使用的 Skill |
| --- | --- |
| “把这个链接和我的备注收一下” | `dontskb-capture` 保存原始输入，按回执区分收藏与抓取状态。 |
| “上次我关于同步协议的结论是什么？” | `dontskb-research` 在笔记和收藏中检索，读到原文后给出依据。 |
| “把这些收藏打上标签，把选中的那条转成文章” | `dontskb-inbox` 核对已有卡片，按指定范围整理或转正。 |
| “改一下文章第三段，其他内容保留” | `dontskb-documents` 定位原生块，预览局部修改并提交；也覆盖新建、受控可视化块（思维导图、图表等）、HTML 作品嵌入与版本恢复。 |
| “导出这个页面和它的子页面” | `dontskb-transfer` 按范围导出；导入时先预览，再按摘要确认。 |

`dontskb skills list` 返回各 Skill 的名称、用途和路径。`dontskb skills show dontskb-documents` 可查看完整说明。查看和启用都可离线进行，实际读写知识库时使用已授权的 CLI 账号。

启用命令创建目录符号链接。通过安装脚本升级 CLI 后，已启用的同名 Skills 随新版本切换。重复启用会补齐新 Skill；遇到用户自己的同名文件或目录时返回冲突（退出码 6），保留其内容。直接使用解压包或源码构建时，链接指向该解压目录或工作树，请保留该目录。

## 阅读与检索

```bash
dontskb search '关键词' [--scope all|documents|captures --tag 标签 --root <id> --cursor <cursor> --limit 20]
dontskb docs list
dontskb docs tree
dontskb docs get <documentId>
dontskb docs read <documentId> [--view text|markdown|outline --block-id <id> --limit 12000 --cursor <cursor>]
dontskb blocks get <documentId> --block-id <blockId>
dontskb docs versions <documentId> [--limit 50 --cursor <cursor>]
dontskb docs version <documentId> <revision>
```

`docs get` 返回完整页面与权威原生 v4 Tiptap JSON。`docs read` 默认返回 `text`，每页默认 12000 个 UTF-16 单元，可选 256..64000；响应含修订、正文、损失告警及可空 `nextCursor`。`outline` 提供可定位的块 ID、类型与文本说明；`markdown` 是交换视图，不能作为无损替换原生正文的依据。

续读传入上一页的 `nextCursor`；可省略已绑定的 view、blockId 和 limit，显式提供时必须与首页相同。游标绑定同一修订；文档变化会返回 `revision_conflict`，不能将旧游标拼接到新快照。`blocks get` 返回目标块的完整原生节点、父块 ID 与快照修订，不截断 JSON，适合检查 marks、布局和媒体属性。

## 预览并提交局部变更

假设读到的第 7 版还写着那句错误的假设。把下面的计划保存为 `plan.json`，按刚才读取的修订、原文与块 ID 调整。每次新的修改都生成独立的 `operationId`。重复尝试同一笔提交时保留原号。

<!-- openapi POST /api/v1/documents/{id}/edits/preview -->
```json
{
  "operationId": "a37288d1-7ebc-469b-97c1-c88c18d67a5f",
  "baseRevision": 7,
  "operations": [
    {
      "type": "replace_text",
      "blockId": "00000000-0000-4000-8000-000000000008",
      "text": "收到 turn_end 就结束运行。",
      "replacement": "turn_end 表示本轮结束。收到 agent_end 后，再判断任务成败。",
      "expectedOccurrences": 1
    }
  ]
}
```

只想确认局部替换的字段时，加上 `--operation replace_text`。准备计划会在服务端计算一次预览，返回 `data.preview`，此时文章仍是第 7 版。

```bash
dontskb schema edits --operation replace_text
dontskb changes prepare "$document_id" --file plan.json --out prepared.json
```

核对预览里的标题、变化块和告警，确认无误后提交。隔天再接手这份计划，想重新核对候选时，可以先运行 `dontskb changes preview --file prepared.json`。

```bash
dontskb changes commit --file prepared.json
```

`--file` 也接受纯操作数组，此时必须提供 `--base-revision <n>`，可加 `--title`、`--operation-id <uuid>`；未指定 operation ID 时在 prepare 阶段生成一次。完整计划的选项若重复提供，必须与文件一致。文件参数支持 `-` 从 stdin 读取，不执行输入中的代码。计划最多 100 个操作，只有修改标题时允许空数组；未知字段或错误类型在发出计划前拒绝。

七种操作的参数与限制集中在[局部编辑 API](content-changes-api.md#语义编辑操作contenteditplan)。

操作依次作用于候选副本，后续操作可引用前面插入的 ID。原生节点保留其身份、结构与 marks；Markdown 插入的块 ID 由服务器确定性分配。跨 hardBreak、内部链接或子块的文本替换不支持，匹配数量不符、重叠选择、循环移动、资源无权访问及最终结构不合法均被拒绝，整批不写入。

prepare 会调用服务器 preview，生成绑定规范化服务器 origin、当前账号、文档、修订和 operation ID 的 prepared 文件。文件保存计划、服务器 digest、有界预览与本地一致性校验，使用同目录临时文件、fsync、原子替换，权限 `0600`。用户选择的已有父目录不会改权限。指定 `--out` 时 stdout 返回文件路径与预览摘要；省略时直接输出完整 prepared。`changes preview` 再次计算并核对同一候选，不写页面；返回 title、resultHash、最多 200 个受影响块 ID、实际变化总数、截断标志及告警。这是有界结果摘要，细节通过 `blocks get` 检查。

commit 前验证文件格式、一致性校验、digest 与 preview 的关系、服务器和当前账号；只提交冻结的 `{plan,digest}`，不自动重基、不自动替换操作号。digest 是一致性校验，不能代替服务器鉴权。提交采用 CAS；同一 operation ID、计划和 digest 重试会重放原成功回执，即使页面之后已有新修订。相同 operation ID 改输入会冲突。

提交成功后，CLI 会把文章 ID、操作号、基础修订、结果哈希和变化清单与预览逐项比对，并核对生效修订恰好增加一次。重放返回的是原来生效的修订，当前最新修订需要另行读取。

**退出码 7 表示请求已发出而结果未知。** 网络断开、发送后取消或超时、服务器 5xx、成功响应缺少可核验的回执，都可能出现这种情况。按错误里的原操作号核对文件，用同一份 prepared 重试。

```bash
dontskb changes commit --file prepared.json
```

preview 和 commit 均不改写原文件。不要在未知结果后修改文件或重新 prepare；这可能把同一意图变成另一笔写入。明确修订冲突后，先重新读取并检查他人修改，再用新修订、新 operation ID 生成另一份计划。prepared 文件无需包含凭据，也不包含完整候选正文。

## 媒体引用准备

先用公开资源上传接口保存不可变资源，再用媒体便捷命令替换已有块引用：

```bash
dontskb assets upload image.png [--mime-type image/png] [--resume-asset-id <assetId>]
dontskb assets get <assetId>
dontskb assets download <assetId> --out original.bin

dontskb media prepare <documentId> --block-id <blockId> --asset-id <assetId> --out prepared.json
dontskb media prepare <documentId> --block-id <diagramBlockId> \
  --source-asset-id <sourceAssetId> --preview-asset-id <pngAssetId> --out prepared.json

dontskb changes preview --file prepared.json
```

确认无误后提交。

```bash
dontskb changes commit --file prepared.json
```

Java后端上传通过JSON票据→原始S3 PUT→确认，单文件最大6MiB。prepare返回的稳定ID先写入当前profile私有目录下的600权限pending记录，按server、owner、绝对路径、类型、大小和SHA-256隔离；不会保存签名URL。相同文件再次运行会恢复，确认结果不明时错误返回实际assetId与可运行重试命令，也可显式传 `--resume-asset-id`。成功后移除该pending记录；账号变化或指纹不一致时拒绝跨作用域复用。


`media prepare` 读取目标原生块快照，以该响应修订作为 baseRevision，并从服务器读取真实资源元数据。图片、附件和 HTML 使用资源记录的文件名、MIME 与字节大小构造引用补丁；图表源与 PNG 预览必须成对提供。补丁保留块身份及其他展示属性，不上传文件、不改正文、不自动提交。媒体插入和复杂属性编辑可使用通用计划；没有隐藏的专用媒体写入端点。已有字节及历史引用保留，不自动清理上传资源。

## 页面、卡片及交换

```bash
dontskb docs create --title '标题' [--markdown-file note.md | --file content.json] [--parent-id <id> --position 0 --operation-id <uuid>]
dontskb docs save <id> --base-revision <n> --file content.json [--title '标题']
dontskb docs move <id> --parent-id <id|null> --position 0
dontskb docs trash|restore <id> --base-revision <n>
dontskb docs checkpoint <id> --base-revision <n> [--summary '说明']
dontskb docs restore-version <id> <revision> --base-revision <n>
dontskb docs attachments|backlinks|outbound-links|tags <id>
dontskb docs attach|detach <id> --asset-id <id>
dontskb docs set-tags <id> --tag-id <id>
dontskb docs set-tags <id> --clear
dontskb docs export <id> --out note.md
dontskb docs preview-markdown --file note.md

dontskb captures create [--url <url> | --text-file note.txt] [--title '标题' --entry '追记' --tag '标签' --asset-id <id> --operation-id <uuid>]
dontskb captures list [--view all|pinned|archived|trashed|random --kind note|link|quote|image --tag '标签' --q '关键词' --cursor <cursor> --limit 24]
dontskb captures get <id>
dontskb captures tags
dontskb captures stats
dontskb captures patch <id> [--title <text> | --clear-title --pinned true|false --archived true|false --base-revision <n>]
dontskb captures patch <id> --pinned true --archived false [--base-revision <n>]
dontskb captures tag add|remove <id> '标签'
dontskb captures entry add <id> (--body '追记' | --body-file entry.txt)
dontskb captures entry update <id> <entryId> (--body '追记' | --body-file entry.txt)
dontskb captures entry delete <id> <entryId>
dontskb captures trash|restore|delete|refresh-snapshot|re-enrich <id>
dontskb captures promote <id> [--title '标题' --parent-id <id> --position 0 --operation-id <uuid>]

dontskb exchange preview --file workspace.zip [--out preview.json]
dontskb exchange confirm --file workspace.zip --digest <digest> --operation-id <uuid>
dontskb exchange operation <operationId>
dontskb exchange export --document-id <id> [--include-descendants] --out workspace.zip
```

`captures promote` 会生成操作号，也可以用 `--operation-id` 预先指定。比如转到「读书笔记」时响应丢失，若退出码为 7 且 `retryable` 为真，用错误中的 `operationId` 重试同一张卡片，保留标题、父页面和位置参数，原先省略的仍省略。成功会返回首次创建的文章 ID 和标题。旧版服务端的回执或变更过的参数可能触发 409，此时先核对目标文章，勿换号重建。详见[卡片转正重试](captures-api.md#转正后没有收到响应)。

直接从 Markdown 新建时，转换过程会生成块 ID。响应丢失后应先检查目标页面，重复转换可能返回操作冲突。需要可原样重放的文章创建时，先用 `docs preview-markdown` 将 `data.content` 保存成私有 JSON，再用同一文件、参数和操作号执行 `docs create --file`。

版本按正整数 revision 定位。整篇 save 是显式原生正文替换，适合已持有完整快照的调用方；局部变更优先使用 edits。创建、收藏及导入确认有各自的 operation ID 语义，不能把 edits 的 prepared 协议套用到这些命令。

标签命令为 `tags list|create|rename|delete`，创建/重命名提供 `--name`。导航命令为 `navigation get|favorite|visit`，收藏提供 `--favorite true|false`。偏好命令为 `settings get|patch`，支持 `--theme`、`--document-font` 和 `--document-width`。完整参数见 `--help`。

## Schema 与退出码

`dontskb schema edits` 离线返回公开 `ContentEditPlan`、commit schema 及引用组件。指定 `--operation` 只返回该操作及它依赖的组件。两种查询都无需读取本地账号配置。

例如，第二个替换操作漏填 `replacement`，`changes prepare` 会在发出请求前返回退出码 2。调用方可以直接定位 `error.path`，按 `error.nextAction` 查看字段。错误不包含待修改的文章原文。

```json
{
  "code": "usage",
  "path": "operations[1].replacement",
  "message": "operations[1].replacement 缺少必填字段。",
  "nextAction": "dontskb schema edits --operation replace_text"
}
```

类型与 schema 均来自 Java OpenAPI 快照。更新快照后，按顺序重新生成，勿手改生成文件。

```bash
corepack pnpm --filter @dontskb/api-client backend:generate --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"
node apps/cli/scripts/generate-content-schema.mjs
```

第二个命令将快照提取为 CLI 的 `content-schema.generated.ts`，同时供输入校验与 schema 输出使用。服务端仍负责节点结构、预算、归属、资源和事务完整校验。

| 退出码 | 含义 |
| --- | --- |
| 0 | 成功 |
| 1 | 本地文件系统失败（`local_io`） |
| 2 | 参数、输入计划、prepared 格式或账号/服务器绑定错误 |
| 3 | 会话缺失、失效或未授权 |
| 4 | 拒绝访问 |
| 5 | 未找到 |
| 6 | 修订、操作号或 preview 冲突 |
| 7 | 写入结果未知（`outcome_unknown`），按 `retryable` 和 `nextAction` 恢复 |
| 8 | 网络或服务器错误，适用于未发出的提交以及读取、预览等请求 |
| 130 | 非提交请求被取消 |

错误在 stderr 输出 JSON，含稳定 code 和 message；提交未知结果另含 `outcome: unknown`、`retryable` 与下一步说明。有已知的幂等操作或可恢复上传时才能原样重试；其余写入先查询目标核对结果。已生成的幂等操作号随错误一并返回。不要记录 Authorization 头、会话文件或私有资源字节。
