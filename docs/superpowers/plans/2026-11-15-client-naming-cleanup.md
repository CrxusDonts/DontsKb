# 客户端后端语言命名清理

> **For agentic workers:** Use superpowers:subagent-driven-development to implement the independent tasks below.

**Goal:** 清理仅用于区分退役后端的 Java 文件名前缀、程序符号和导入入口，相关测试、工具及当前文档同步。

**Architecture:** SDK 只通过 `@dontskb/sdk` 暴露当前客户端；文件、函数和类型按职责命名。保留真实运行环境与持久化协议标识，不引入协议或数据迁移。

**Baseline:** 客户端 `d74d0990`。现有 `docs/README.md` 修改及 Agent 工具交互设计/计划不属于本次范围。后端存在其他工作，仅更新实际引用改名入口的 `scripts/test_client.py` 和 `docs/features/content-operations.md`，不覆盖其他后端差异。

## 统一命名与不变量

- `createJavaClient` → `createClient`，`JavaClient` → `Client`，`JavaClientOptions` → `ClientOptions`，`JavaTransport` → `ClientTransport`。
- `JavaSchemas` → `ApiSchemas`，`JavaOperations` → `ApiOperations`，`JavaFile` → `UploadFile`。
- `JavaIdentity` → `Identity`，`JavaLogin` → `LoginResult`，`JavaDeviceGrant` → `DeviceGrant`，`JavaDevicePollError` → `DevicePollError`。
- `JavaCapture` → `Capture`，`JavaCaptureInput` → `CaptureInput`，`JavaSessionRecord` → `SessionRecord`，`JavaSessionStore` → `SessionStore`。
- `JavaPreparedEdit` → `PreparedEdit`，`javaPaths` → `profilePaths`，`uploadJavaAsset` → `uploadAsset`。
- SDK 的 `/java` 冗余入口移除；所有仓库内消费者使用根入口，不保留迁移别名。
- 保留 `java-opaque-v1`、`java-content-edits-v1`、`java-v1`、`dontskb.java.v1.*` 等已持久化协议与命名空间字节，保持会话、上传恢复和 prepared 文件可读。
- 保留现有 CLI 版本/发布标签、部署项目名、环境变量（含 JAVA_HOME / JAVA_API_UPSTREAM）及真实 Java/JDK/Android 技术名称。本次不发布或切换环境。
- 历史日期计划/验证记录保留原历史名称；链接失效时仅更新当前链接目标，不重写历史验收结论。
- 只用 `git ls-files` 或明确任务白名单定位写入文件。禁止递归写 `.local`、`.superpowers`、node_modules、构建缓存、历史快照或其他工作树。
- 不运行服务端 Maven、不启停日常服务、不操作数据库或凭据；不提交、推送或部署本轮改动。

## Task 1: SDK 与扩展消费者

**Owner:** Terra；仅 `packages/sdk/**` 和 `apps/browser-extension/**`。

- [x] SDK `src/java.ts` 改为 `src/client.ts`，更新根导出、package exports、构建与产物测试，删除 `/java` 入口。
- [x] 按统一映射修改 SDK 符号、单元/产物测试和 README，测试文件按 client/content/asset-upload 命名。
- [x] 更新扩展消费者与测试的导入和类型，保留所有存储键及协议值。
- [x] 检查浏览器可用入口、声明文件和实际产物不包含过时入口；只做本范围必要检查，统一全量检查由控制器执行。

## Task 2: CLI 与内容 schema

**Owner:** Terra；仅 `apps/cli/**`、`tests/tooling/cli-release.test.mjs`。

- [x] `java-cli.ts` → `cli.ts`，`java-content.ts` → `content.ts`，`java-upload.ts` → `asset-upload.ts`。
- [x] 生成脚本与生成文件改为 `generate-content-schema.mjs` / `content-schema.generated.ts`，用新脚本重新生成，不手改生成内容。
- [x] 更新 bin、统一符号与 SDK 根导入，单元/进程/二进制测试与 CLI README 同步。
- [x] 清理面向使用者的迁移期命名；保留真实版本、凭据目录、协议标签、会话、锁、上传幂等及 prepared 校验。

## Task 3: 开发工具、验收与其余测试文件

**Owner:** Terra；仅 `scripts/**`、`apps/web/scripts/**`、`tests/tooling/**`（排除 cli-release.test.mjs）、根 package.json / biome.json，及下列测试文件。

- [x] `dev-java.mjs` → `dev-workspace.mjs`，`test-java.mjs` → `test-backend.mjs`。
- [x] Web 验收文件使用 `client-acceptance.mjs`、`knowledge-acceptance.mjs`、`extension-acceptance.mjs`，同步动态导入。
- [x] `tests/tooling/java-only.test.mjs` → `client-backend-boundary.test.mjs`，更新工具引用、根脚本与 schema 格式排除路径。
- [x] 重命名 blog 的 java-api、editor 的 native-java-contract、captures 的 capture-java-workflow 测试；若目标冲突，按被测职责选名。
- [x] 更新安装/发行工具中的源码引用与检测文案，保留现有版本和部署配置契约。

## Task 4: 文档、跨仓库引用与整合验证

**Owner:** 控制器；当前文档、根 README 与必要跨仓库引用。

- [x] `docs/java-only.md` 改为 `docs/client-backend-boundary.md`，当前导航及命令按新职责名同步；保留既有未提交文档差异。
- [x] 更新服务端验收脚本的两个前端入口路径与公开客户端文档示例。
- [x] 检查剩余 Java 命名仅为明确保留的协议、配置、真实技术名和历史记录。
- [x] 执行前端完整 `corepack pnpm verify`、CLI 进程测试、受影响脚本语法/工具测试、后端 Python 工具测试和两仓库相关差异检查。
- [x] 独立复核完整差异与构建产物入口，完成后交付实际检查结果与未验证范围。
