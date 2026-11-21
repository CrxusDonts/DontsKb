# DontsKb CLI

`dontskb` 使用 `@dontskb/sdk` 访问后端 API。Node >=22.22。配置与 0600 opaque 会话位于 `~/.config/dontskb/java-v1/`，指定 `--config-dir` 时则位于该目录下的 `java-v1/`。旧 config.json、JWT/刷新凭据与变更日志不会被自动读取、发送或迁移。

```sh
corepack pnpm --filter @dontskb/sdk build
corepack pnpm --filter @dontskb/cli build
node apps/cli/dist/cli.js auth login --server http://localhost:8080 --no-browser
node apps/cli/dist/cli.js auth status
node apps/cli/dist/cli.js docs tree
node apps/cli/dist/cli.js --help
```

登录只显示人类确认码和浏览器地址，不输出 deviceCode 或 Bearer。浏览器批准后会话最长12小时；到期/撤销后重新授权，没有 refresh。`auth logout` 清本地并撤销当前设备，其他设备与浏览器不受影响。SIGINT 结束等待时退出130且不会安装迟到凭据。

基本命令覆盖：正文列表/树/原生读取与CAS保存、创建Markdown或原生正文、移动、软删除/恢复、历史分页/读取/检查点/恢复、Markdown导出、标签CRUD/绑定、关系、导航收藏/访问、账号偏好、附件元数据/上传/私有字节下载/绑定，收集引擎 v2（幂等创建、游标分页与随机漫步查询、局部 patch 与快捷 pin/archive、用户/AI 标签、轻追记时间线、回收/恢复/永久删除、刷新快照、重跑 AI 理解、一步转正正式页面、标签计数与视图统计），以及工作区导入/导出。参数以 `--help` 与 `captures --help` 为准。

正文保存 `docs save <id> --base-revision <n> --file <content.json>` 的文件是完整版本化 DocumentContent（原生编辑器为 `{schemaVersion:4,editor:...}`），保留原 blockId 和 marks。`docs read` 返回有界 text、markdown 或 outline 视图及转换告警，通过 `nextCursor` 续读；`docs get` 读取完整原生 JSON，`docs export` 导出完整 Markdown。创建/收集失败需重试时复用首次 operationId；写入不自动重试。`--text-file -`、`--entry-file -`、`--body-file -`、`--markdown-file -` 与 JSON `--file -` 支持标准输入。

`captures promote <id> [--title <title> --parent-id <id> --position <n> --operation-id <uuid>]` 一步将收集卡片沉淀为正式 schemaVersion=4 页面；可用 `--operation-id` 保障幂等重试。

工作区交换：`exchange preview --file workspace.zip` 返回真实摘要和告警；核对后 `exchange confirm --file workspace.zip --digest <digest> --operation-id <uuid>`。来源文件变化会被服务端拒绝；中断后先 `exchange operation <operationId>` 核实状态。当前CLI入口接受单个Markdown或ZIP；多文件可先打包ZIP，SDK接受多文件。`exchange export --document-id <id> --include-descendants --out workspace.zip` 保存真实ZIP。下载与导出使用 wx，不覆盖既有本地文件。

已提供docs read有界正文、blocks get、changes prepare/preview/commit、media prepare与schema edits。prepared绑定服务器和账号，提交复用CAS与持久回执，结果未知时保留原文件重试。具体命令与限制见[CLI说明](../../docs/cli.md)。Agent仍延后，旧compile协议不兼容。

```sh
corepack pnpm --filter @dontskb/cli check
corepack pnpm --filter @dontskb/cli test
corepack pnpm --filter @dontskb/cli test:process
```

进程测试以专用临时目录和受控 HTTP 服务验证实际产物、设备授权、字节和协议，不能替代后端真实验收。
