# 2026-11-15 客户端命名清理

三个 Terra 代理分别整理 SDK/扩展、CLI/schema、开发工具/验收，控制器更新当前文档、跨仓库调用路径并整合验证。范围与不变量见[计划](../plans/2026-11-15-client-naming-cleanup.md)。

## 当前入口

| 原名称 | 当前名称 |
| --- | --- |
| SDK `src/java.ts`、`@dontskb/sdk/java` | `src/client.ts`、唯一根入口 `@dontskb/sdk` |
| `createJavaClient`、`JavaClient`、`JavaSchemas` | `createClient`、`Client`、`ApiSchemas` |
| CLI `java-cli.ts` / `java-content.ts` / `java-upload.ts` | `cli.ts` / `content.ts` / `asset-upload.ts` |
| `generate-java-content-schema.mjs` / `java-content-schema.generated.ts` | `generate-content-schema.mjs` / `content-schema.generated.ts` |
| `dev-java.mjs` / `test-java.mjs` | `dev-workspace.mjs` / `test-backend.mjs` |
| Web 的三个 `java-…-acceptance.mjs` 入口 | `client-acceptance.mjs`、`knowledge-acceptance.mjs`、`extension-acceptance.mjs` |
| 当前边界文档 `java-only.md` | [client-backend-boundary.md](../../client-backend-boundary.md) |

SDK 的其他公开类型、CLI 的 `profilePaths` / `PreparedEdit` / `uploadAsset`、扩展消费者、测试文件和正文夹具目录也已按职责命名。SDK 构建产出独立的浏览器 ESM 根入口，发布文件白名单只纳入当前产物；产物测试实际检查 `pnpm pack --dry-run --json`，确认意外残留的构建文件不会进入包。

服务端只同步 `scripts/test_client.py` 的两处前端验收入口路径，以及 `docs/features/content-operations.md` 的 SDK 示例。服务端正在进行的其他工作没有修改。前端原有 Agent 工具交互设计/计划及文档导航中的对应内容保留，本次只调整导航的边界文档链接。

## 保留的协议与运行配置

`java-opaque-v1`、`java-content-edits-v1`、`java-v1` 和扩展 `dontskb.java.v1.*` 是已持久化的协议或存储标识，保持原值。CLI 仍使用 `0.4.0-java`，安装器仍校验版本和配置协议，识别当前 CLI 帮助文本；本次没有发布新产物。

部署项目名 `dontskb-java-clients`、`JAVA_API_UPSTREAM`、`JAVA_HOME` 及实际 Java/JDK/Android 类型没有改名。带日期的历史迁移计划与报告保留原名，仅修正失效的当前文档链接。

生成 schema 的正文和正文契约夹具均与改名前逐字节一致；SDK/CLI 中持久化协议标签的出现次数及具体值已核对。文件与符号改名不迁移用户凭据、上传回执或 prepared 文件。

## 本次实际验证

| 命令或检查 | 结果 |
| --- | --- |
| `corepack pnpm verify` | 通过；包含 lint、格式、弃用检查、文档、单元测试、类型、构建、产物和工具检查 |
| Web 单元测试 | 210 个文件、1461 项通过 |
| SDK / CLI / 扩展单元测试 | 21 / 43 / 35 项通过 |
| 编辑器 / API 客户端 / 博客单元测试 | 330 / 17 / 39 项通过 |
| SDK 实际产物测试 | 3 项通过，含根入口、独立包、类型消费者与打包范围 |
| 仓库工具测试 | 52 项通过，含 CLI 安装/发行约束和依赖边界 |
| `corepack pnpm --filter @dontskb/cli test:process` | 7 项通过；执行实际构建后的 CLI 进程 |
| 六个重命名脚本的 `node --check` | 通过 |
| 前端文档检查 | 296 篇 Markdown，0 断链 |
| 服务端 `python3 -m unittest discover -s scripts/tests` | 50 项通过 |
| 服务端 `python3 scripts/check_docs.py` | 168 篇 Markdown，0 断链 |
| 两仓库相关差异 `git diff --check` | 通过 |

首轮检查发现 CLI 导入格式需要调整，随后发现一条测试仍断言旧的“暂未迁移”提示；已限定格式修复并同步断言，保持不支持的命令不会发起请求。最终完整检查重新运行通过。独立只读复核未发现剩余具体问题。

本次没有运行后端 Maven、真实模型/E2B、真实浏览器 E2E、原生壳或生产验收；也没有启停日常服务。本轮新改动尚未提交、推送、合并或部署。
