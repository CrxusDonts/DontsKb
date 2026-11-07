# DontsKb Java CLI

`dontskb` 运行入口已切到 Java API，使用 `@dontskb/sdk/java`。Node >=22.22。配置与 0600 opaque 会话位于 `~/.config/dontskb/java-v1/`，指定 `--config-dir` 时则位于该目录下的 `java-v1/`。旧 config.json、JWT/刷新凭据与变更日志不会被自动读取、发送或迁移。

```sh
corepack pnpm --filter @dontskb/sdk build
corepack pnpm --filter @dontskb/cli build
node apps/cli/dist/cli.js auth login --server http://localhost:8080 --no-browser
node apps/cli/dist/cli.js auth status
node apps/cli/dist/cli.js docs tree
node apps/cli/dist/cli.js --help
```

本轮实际构建 CLI 已在隔离真实 Java 环境完成浏览器设备授权、原生正文读取、stdin 收集及私有字节下载；未发布新 CLI Release，既有发布版本不因本地源码改变而自动升级。

登录只显示人类确认码和浏览器地址，不输出 deviceCode 或 Bearer。浏览器批准后会话最长12小时；到期/撤销后重新授权，没有 refresh。`auth logout` 清本地并撤销当前设备，其他设备与浏览器不受影响。SIGINT 结束等待时退出130且不会安装迟到凭据。

基本命令覆盖：正文列表/树/原生读取与CAS保存、创建Markdown或原生正文、移动、软删除/恢复、历史分页/读取/检查点/恢复、Markdown导出、标签CRUD/绑定、关系、导航收藏/访问、账号偏好、附件元数据/上传/私有字节下载/绑定，收集创建/筛选分页/编辑/归档/回收/关联/批量、材料预览和确认，以及工作区导入/导出。参数以 `--help` 为准。

正文保存 `docs save <id> --base-revision <n> --file <content.json>` 的文件是完整版本化 DocumentContent（原生编辑器为 `{schemaVersion:4,editor:...}`），保留原 blockId 和 marks。`docs read` 返回有界 text、markdown 或 outline 视图及转换告警，通过 `nextCursor` 续读；`docs get` 读取完整原生 JSON，`docs export` 导出完整 Markdown。创建/收集失败需重试时复用首次 operationId；写入不自动重试。`--text-file -`、`--markdown-file -` 与 JSON `--file -` 支持标准输入。

`captures document-preview --file request.json --out preview.json` 只冻结材料，不创建正式页面。核对返回 digest 后用 `captures create-document <previewId> --digest <digest>` 确认。append模式请求必须包括目标文档与真实修订，不能同时提供标题/父节点；预览30分钟后过期，成功回执可重放。批量操作输入遵循生成SDK的 CaptureBatchRequest。

工作区交换：`exchange preview --file workspace.zip` 返回真实摘要和告警；核对后 `exchange confirm --file workspace.zip --digest <digest> --operation-id <uuid>`。来源文件变化会被服务端拒绝；中断后先 `exchange operation <operationId>` 核实状态。当前CLI入口接受单个Markdown或ZIP；多文件可先打包ZIP，SDK接受多文件。`exchange export --document-id <id> --include-descendants --out workspace.zip` 保存真实ZIP。下载与导出使用 wx，不覆盖既有本地文件。

已提供docs read有界正文、blocks get、changes prepare/preview/commit、media prepare与schema edits。prepared绑定服务器和账号，提交复用CAS与持久回执，结果未知时保留原文件重试。具体命令与限制见[CLI说明](../../docs/cli.md)。Agent仍延后，旧compile协议不兼容。

```sh
corepack pnpm --filter @dontskb/cli check
corepack pnpm --filter @dontskb/cli test
corepack pnpm --filter @dontskb/cli test:process
```

进程测试以专用临时目录和受控HTTP服务验证实际产物、设备授权、字节和协议，不能替代Java后端真实验收。旧 cli.ts 与其单测是迁移前源代码；实际 bin.ts 只导入 java-cli.ts。
