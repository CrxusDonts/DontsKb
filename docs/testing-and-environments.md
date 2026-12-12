# 测试与环境说明

[首页](../README.md) / [文档中心](README.md) / 开发、测试与运维

所有测试、类型检查、格式化与隔离验收均在本地或专用隔离环境执行；GitHub Actions 只保留构建、代码签名与生产部署流水线，不在云端跑 PR/Push 测试。修改代码后按实际影响范围选择验证层级，报告真实执行命令与覆盖边界。

## 默认确定性检查

客户端检查要求 Node >= 22.22 与仓库固定的 `corepack pnpm`：

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm test:changed        # 受影响包单测
corepack pnpm check:changed       # 受影响包类型检查
corepack pnpm check:docs          # 本地文件、章节锚点、README 图片检查
corepack pnpm test:tooling        # 依赖方向、feature 边界与工具链测试
corepack pnpm verify              # 全量确定性聚合检查（含 lint/format/check/build/tooling）
```

- `test` 与 `check` 禁用 Turbo 测试缓存，构建依赖允许缓存；默认单测不依赖模型密钥或数据库。
- `corepack pnpm test:unit` 会先构建内嵌编辑器，再运行它的浏览器测试。页面来自 Flutter 的 `assets/editor`，在包目录之外。直接用 Playwright 单跑用例时，先执行 `corepack pnpm --filter @dontskb/editor-host build`，避免测到上次生成的界面。
- Web Vitest 分为 `logic`（纯 TS）与 `components`（jsdom）两套项目；焦点、选区与输入事件顺序需通过真实浏览器校验。
- `test:tooling` 同时校验平台层到应用层、共享包到应用的依赖方向，以及 `apps/web/feature-boundaries.json` 跨 feature 入口。
- `verify` 中的 Caddy 代理测试会构建并回收本次临时 Docker 容器。若当前环境禁用 Docker，应分别运行无需 Docker 的子命令并在报告中写明未覆盖项，不将部分通过标为 `verify` 通过。

接口样例与事件回放可在本地单独验证，见[协议样例检查](documentation.md#让例子接受检查)。其中 OpenAPI 样例校验单独用 uv 运行，不包含在 `verify` 中。

## 真实 Java 与全栈隔离验收

先按[本地构建顺序](development.md#本地全栈启动)构建博客资源，再到 `backend/` 运行 `./mvnw verify` 产出可执行 JAR 且本机 Docker 可用。所有隔离验收脚本均会自建本次独占的 PostgreSQL、Redis、SeaweedFS S3 与随机测试账号，显式注入 `TEST_DATABASE_URL`，绝不读取或回退至日常或生产库，结束时仅回收本次自建资源。

```sh
corepack pnpm test:e2e                                           # 等价于 test:integration，执行 backend/scripts/test_client.py
python3 backend/scripts/test_agent.py --scenario delivery         # Agent 交付、审批、只读和回执
python3 backend/scripts/test_blog.py --client-root "$PWD" --caddy # 隔离博客发布、预览、撤回与 Caddy 代理验收
```

证据与截图保存在被 Git 忽略的 `backend/.local/{client-tests,agent-tests,blog-tests}/<run-id>/`。

## 专项与跨端验收矩阵

下表汇总常用的深度专项命令（默认在仓库根目录执行，需提前构建当前源码对应的 `backend/backend-app/target/donts-backend.jar`）：

| 验证目标 | 命令入口 | 隔离方式与覆盖要点 |
| --- | --- | --- |
| Agent 提示词、模型与工具 | `python3 backend/scripts/test_agent.py --scenario behavior` | [11 项行为评测](../backend/docs/features/agent-behavior.md)覆盖日志与代码分析、只读、审批、失败恢复、交付和费用对比。每题使用独立账号，默认使用脚本模拟模型。 |
| Agent 综合体验（功能 + 历史 + 模型设置） | `python3 backend/scripts/test_agent.py --client-root "$PWD" --scenario experience` | 包含仍使用旧工具名的夹具，默认的 `corepack pnpm test:agent` 也受影响。参见[场景限制和专项入口](../backend/docs/testing.md#agent-端到端与专项场景test_agentpy)。 |
| 派生子 Agent（Web） | `python3 backend/scripts/test_agent.py --client-root "$PWD" --scenario delegation` | 双账号隔离、并行阅读、父任务汇总、取消与分栏详情 |
| 派生子 Agent（macOS 原生） | `python3 apps/flutter_client/scripts/test_java_workspace.py --agent-delegation --jar backend/backend-app/target/donts-backend.jar --flutter "$(command -v flutter)"` | macOS 原生界面发起分工并重进会话核对 |
| 排队与引导交互 | `python3 backend/scripts/test_agent.py --client-root "$PWD" --scenario queue` | 真实 HTTP + 桌面/移动 Chromium 验证队列编辑与补充 |
| 输出截断与检查点续作 | `python3 backend/scripts/test_agent.py --client-root "$PWD" --scenario gemini-stream` | 本机模拟 Gemini 断流与截断、检查点复用、自动改策；原生端另跑 `flutter test -d macos integration_test/agent_progress_test.dart` |
| 分层记忆与后台归并 | `python3 backend/scripts/test_agent.py --scenario memory --skip-browser` 与 `--scenario memory-consolidation --skip-browser` | 偏好写入、跨会话召回、静默窗口归并、更正/忘记与重启恢复 |
| 首页活动跨端（Workspace Activity） | `python3 apps/flutter_client/scripts/test_java_workspace.py --workspace-activity --jar backend/backend-app/target/donts-backend.jar --flutter "$(command -v flutter)"` | 同一隔离 Java 服务下校验 Web 与 macOS 首页热图、范围切换与按日明细 |
| 跨端会话重命名 | `python3 apps/flutter_client/scripts/test_java_workspace.py --agent-rename --jar backend/backend-app/target/donts-backend.jar --flutter "$(command -v flutter)"` | Chromium 首条发消息改名 → macOS 再次改名 → 回到 Web 核对 |
| 真实图文 / 收集整理 / 改图工作流 | `python3 backend/scripts/test_agent_sandbox.py --client-root "$PWD" --scenario document-workflows --real-model --model-supports-vision --real-e2b --env-file "$DONTS_AGENT_ACCEPTANCE_ENV_FILE" --runs 3` | 可传 `--workflow-case note\|link\|mermaid\|drawio\|chat`；需私有配置与真实图像模型、E2B 模板及 `TEST_TAVILY_API_KEY` |
| 真实图文端到端（MySQL 场景） | `python3 backend/scripts/test_agent_sandbox.py --client-root "$PWD" --real-e2b --real-model --model-supports-vision --env-file <私有配置> --scenario mysql --runs 3` | 真实模型 + 真实 E2B，分别报告业务成功与远端清理状态 |
| GitHub 官方 MCP 真实写入 | `TEST_GITHUB_MCP_REPOSITORY=... TEST_GITHUB_MCP_TOKEN=... python3 backend/scripts/test_agent.py --scenario github-mcp --skip-browser` | 仅针对显式指定的测试仓库创建、读回并关闭唯一标记 Issue |
| 流式微批性能对照 | `python3 backend/scripts/agent_performance_acceptance.py --mode legacy\|batched --output <新目录>` | 独立数据库测量微批 WAL 与提交延迟，不替代功能验收 |

使用 `--skip-jdbc` 仅限于后端代码未变且已验证过同一 JAR 的重跑场景，并在验收说明中注明未重跑 JUnit。

## 纯 UI 夹具、凭据安全与真机边界

纯 UI 布局与交互夹具位于 `apps/web/tests/e2e/`，拦截 `/api/**` 请求、不依赖后端或真实账号。启动本地 Web 后可运行：

```sh
corepack pnpm test:e2e:fixtures                                                 # 默认 http://localhost:5173，支持 E2E_BASE_URL / E2E_BROWSER 覆盖
E2E_LAYOUT_FIXTURE=true corepack pnpm --filter @dontskb/web exec playwright test # 运行布局夹具（含 agent 27 步分页等）
```

认证相关 E2E 遵循以下安全护栏：

- 禁用 Playwright `trace`、`video` 与自动失败截图；测试密码仅经环境变量 `DONTSKB_TEST_PASSWORD` 注入，在提交后立即清空密码框，不写入文件、日志或失败诊断快照。
- 认证 spec 复用 `apps/web/tests/e2e/support/auth.ts`，把当前 origin 的 opaque 会话写进 `0600` 权限且被 Git 忽略的临时文件 `test-results/.auth/<随机标识>.json`，只存会话令牌而不存密码，避免测试凭据落盘泄露。
- 套件固定单 worker 且不自动重试，避免触发测试后端同账号每分钟 10 次的登录限流。

> [!IMPORTANT]
> 浏览器自动化、Web 窄屏截图与合成模型端点不能代替物理中文输入法合成、真实手机软键盘、折叠屏硬件、macOS/Android 原生壳、屏幕阅读器或真实大模型供应商质量验收。

## 镜像与容器检查

客户端自托管回退镜像由 `apps/web/Dockerfile` 与 `compose.yaml` 定义（仅含 Web/Caddy）。`test:tooling` 通过本次专用临时镜像与容器验证非 root Caddy、静态资源权限、公开博客去凭据与 API 代理，结束即清理自身容器。本地校验根 Compose 需显式传入 `JAVA_API_UPSTREAM` 并使用 `--env-file /dev/null` 避免加载无关 `.env`。

服务端详细单测、Testcontainers 与 Maven profile 说明见[后端测试说明](../backend/docs/testing.md)。
