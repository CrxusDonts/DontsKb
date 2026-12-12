# 命令行工具（`@dontskb/cli`）

[项目首页](../../README.md) · [文档中心](../../docs/README.md) · [CLI 完整说明](../../docs/cli.md)

> `dontskb` 命令行工具（当前版本 `0.7.1`，需 Node.js `>=22.22`），基于 `@dontskb/sdk` 访问 DontsApp Java 后端。你可以用它在终端或外部脚本里读写知识库、按块校验编辑、操作收集箱、导入导出工作区，还可以把随包附带的 5 项 Agent Skills 安装给本地编程代理使用。本工具专注内容读写与自动化，不封装服务端个人 Agent 会话接口。

## 安装与自更新

macOS 与 Linux（`arm64` / `x64`）可直接运行仓库安装脚本拉取预构建包（依赖 `gh` 与 `tar`，默认装到 `~/.local/bin`）：

```bash
sh scripts/install-cli.sh

# 需要指定安装目录或版本时
DONTKSB_INSTALL_DIR="$HOME/.local/bin" DONTKSB_VERSION=v0.7.1 sh scripts/install-cli.sh
```

已安装的发布版支持直接检查和自更新：

```bash
dontskb update --check
dontskb update
```

## 常用开发命令

在仓库根目录执行：

```bash
corepack pnpm --filter @dontskb/sdk build
corepack pnpm --filter @dontskb/cli build
corepack pnpm --filter @dontskb/cli check
corepack pnpm --filter @dontskb/cli test
corepack pnpm --filter @dontskb/cli test:process
```

## 快速上手与命令概览

构建后可通过 `node apps/cli/dist/cli.js`（或已安装的 `dontskb`）运行：

```bash
dontskb auth login --server http://localhost:8080 --no-browser
dontskb auth status
dontskb docs tree
dontskb captures --help
dontskb skills list
dontskb --help
```

- 知识库读写与结构化编辑：`docs` 与 `blocks`、`changes`、`media`、`schema` 命令组覆盖目录树、有界分页阅读、带修订号保存、块级准备/预览/提交、历史检查点恢复、回收站、标签、关系与私有附件上传下载。
- 收集箱：`captures` 支持幂等创建、游标分页和随机漫步浏览、置顶与归档、用户和 AI 双源标签、追记时间线、刷新网页快照、重跑 AI 理解，以及用 `captures promote` 一键转为正式文章。
- 工作区导入与导出：导入时先用 `exchange preview` 核对摘要与告警，再用 `exchange confirm --digest <digest> --operation-id <uuid>` 确认提交，中断后可通过 `exchange operation <operationId>` 查回结果；`exchange export` 用于导出单页或整棵子树 ZIP。
- 内置 5 项 Agent Skills：随包提供 `dontskb-capture`、`dontskb-documents`、`dontskb-inbox`、`dontskb-research` 与 `dontskb-transfer`。用 `dontskb skills show <name>` 查看说明，用 `dontskb skills install --agent codex|claude|pi`（或 `--dir <path>`）将其软链到对应编程代理的 Skills 目录。

## 核心约定与边界

- 会话存储与安全：配置与 `0600` 权限 opaque 会话默认保存在 `~/.config/dontskb/java-v1/`（指定 `--config-dir` 时落在其下 `java-v1/`）。设备授权只输出确认码与浏览器链接，绝不打印 `deviceCode` 或 Bearer。会话为 30 天滑动续期，无独立刷新接口；`auth logout` 仅撤销当前设备，等待批准时按 `Ctrl+C`（`SIGINT`）以退出码 `130` 终止且不会落盘迟到凭据。
- 正文契约与幂等重试：`docs save` 要求提交完整的 `{ schemaVersion: 4, editor: ... }` 文档并带上最新 `baseRevision`，同时保留原有 `blockId` 和 marks。写操作不会自动重试；创建文档、收集或导入失败后需要重试时，应复用首次的 `operationId`。
- 标准输入与文件保护：`--text-file -`、`--entry-file -`、`--body-file -`、`--markdown-file -` 与 `--file -` 均支持管道输入；下载和导出均以独占方式创建文件，不覆盖本地已有文件。
- 测试边界：`test:process` 在临时目录和受控 HTTP fixture 下校验真实打包产物与命令行协议，不替代真实 Java 后端联调验收。

## 相关文档

- [CLI 完整说明](../../docs/cli.md)
- [文档变更 API](../../docs/content-changes-api.md)
- [@dontskb/sdk](../../packages/sdk/README.md)
- [测试与环境说明](../../docs/testing-and-environments.md)
