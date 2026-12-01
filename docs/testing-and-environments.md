# 测试与环境

[文档导航](README.md) · [开发指南](development.md) · [清理边界](client-backend-boundary.md)

## 默认确定性检查

Node >=22.22，使用 package.json 固定的 corepack pnpm。单包先跑受影响测试和类型；跨包使用：

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm test
corepack pnpm check
corepack pnpm build
corepack pnpm test:artifact:built
corepack pnpm test:tooling
corepack pnpm verify
```

`verify` 包含格式、弃用扫描及 `test:tooling`，其中生产 Caddy 测试会构建临时镜像、启动容器并回收本轮资源，完整执行需要 Docker。任务明确禁止 Docker 时，不运行该聚合入口；分别执行允许的检查，并报告未覆盖项，不把部分矩阵写成 `verify` 通过。

test/check 禁用 Turbo 测试缓存，依赖构建可缓存。默认客户端单测不需要模型密钥或数据库；SDK/CLI/扩展仅使用 Java 协议。旧 Node API 的单元/HTTP/Drizzle/数据库/备份测试随实现退役，不将删除后的测试计为通过。

Web Vitest 的 logic 项目运行纯 TS，components 项目使用 jsdom；浏览器事件顺序另需真实浏览器。编辑器测试显式声明 Node 类型依赖，不依赖已删除后端的传递类型。

`test:tooling` 同时检查平台到应用、共享包到应用的依赖方向，以及 `apps/web/feature-boundaries.json` 的跨 feature 入口。未解析的相对模块会使入口检查失败；浏览器运行时构造的 `/src/...` URL 仍需对应 fixture 测试。

所有测试、类型检查、格式化与集成验收均在本地或专用验收环境执行；GitHub Actions 仅保留发布构建、代码签名与生产部署流水线（不再自动在云端触发 PR/Push 测试）。Flutter macOS 与 Android（Debug APK）检查可在需要时在本地分别执行。本地 Web 检查通过不能代替原生工作流或真实端到端验收。

## 真实 Java 验收

backend/ 后端须已有 verify 构建的 JAR，且 Docker 正常。客户端入口委托后端正式脚本：

```sh
corepack pnpm test:e2e       # 同 test:integration：test_client.py
corepack pnpm test:agent     # test_agent.py
```

默认后端根为 `backend/`，需要覆盖时设置 `DONTS_BACKEND_ROOT`。脚本自建本轮 PostgreSQL/Redis/S3、随机账号和冻结 JAR，数据库测试只使用显式 TEST_DATABASE_URL，不回退日常或生产连接。只回收自身临时进程/容器，证据保留在服务端 .local/client-tests 与 .local/agent-tests；不碰已有数据库、附件、用户账号或预览服务。

博客专项可从客户端根执行 `python3 backend/scripts/test_blog.py --client-root "$PWD" --caddy`。该入口创建专用中间件，验证发布、预览和撤回，并停止本轮 Vite 后用真实 Caddy 和 Java 核验同一 URL；截图位于服务端 `.local/blog-tests/<run-id>/screenshots`。浏览器测试驱动临时运行 Node，没有博客 Node HTTP 服务。

Agent 的模型/MCP 合成端点仅证明传输、工具循环、审批与回执，不证明真实供应商质量。--skip-jdbc 仅在已经验证且没有改后端代码的 JAR 上重跑 HTTP/浏览器时显式使用，并在报告中写明没有重跑 JUnit。

后端 `test_agent.py --scenario experience` 串行运行完整功能、历史和模型设置三个公开场景；第一场执行质量/JDBC并冻结JAR，后两场复用该构建。此汇总禁止跳过数据库或浏览器。流式性能另用 `agent_performance_acceptance.py --mode legacy|batched` 在独立数据库测量，不能用压测替代功能验收。

真实图文任务通过后端 `test_agent_sandbox.py --real-e2b --real-model --model-supports-vision --env-file <私有配置> --scenario mysql --runs 3` 运行。图片能力声明必须先核实；入口为本次专用账号创建个人模型配置，不修改日常账号或凭据。模型与渲染服务均真实，原始请求不补人工结构参数、不手动继续，失败逐次保留；浏览器必须等正文图片与工具详情实际加载，业务成功和远端清理核实分开报告；手机浏览器不等于真机或物理输入法。

收集箱整理与文章改图使用同一隔离运行器。先为当前源码构建 Java JAR，在私有验收配置中提供已验证的图像模型、E2B 渲染模板和 `TEST_TAVILY_API_KEY`，再从仓库根目录运行：

```sh
python3 backend/scripts/test_agent_sandbox.py --client-root "$PWD" \
  --scenario document-workflows --real-model --model-supports-vision --real-e2b \
  --env-file "$DONTS_AGENT_ACCEPTANCE_ENV_FILE" --runs 3
```

可重复指定 `--workflow-case`，只运行 `note`、`link`、`mermaid`、`drawio` 或 `chat` 中相关用例。链接和 Mermaid 使用 `--runs` 的轮数，其余各一次。同一运行目录的 `document-workflows-report.json` 对比真实提案、正式回执和保存内容，`screenshots/` 留存浏览器审阅与最终文章。第二轮链接模拟丢失确认响应，核对任务刷新后的状态及唯一写入。临时数据库、浏览器账号和 E2B 操作限定于本次运行。

派生子 Agent 专项运行 `python3 backend/scripts/test_agent.py --scenario delegation`。它使用两个账号、专用数据库和可控模型响应，检查并行阅读、上下文隔离、父任务汇总及计费、取消和刷新后的 Web 任务详情。 macOS 原生专项运行 `python3 apps/flutter_client/scripts/test_java_workspace.py --agent-delegation --jar backend/backend-app/target/donts-backend.jar --flutter <Flutter可执行文件>`，从聊天界面发起分工，再重新进入原会话核对结果。

Agent 排队交互运行 `python3 backend/scripts/test_agent.py --scenario queue`。它通过真实 HTTP 检查编辑后补充、重复提交、过期点击与资料保留，再用 Chromium 桌面和手机视口验证输入框、队列与时间线。浏览器证据保存在当次报告的 `screenshots/`。

执行过程面板有 27 步分页回归。启动本地 Web 后，在仓库根目录运行 `E2E_LAYOUT_FIXTURE=true corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/redesign/agent.spec.ts -g '27-step'`。它从 Agent 会话进入完整记录，检查分页失败后重试、阅读位置、命令详情和主回答。原生入口和测试命令见 [Flutter 客户端说明](../apps/flutter_client/README.md)。两端这些用例使用合成任务。

会话改名的跨端验收运行 `python3 apps/flutter_client/scripts/test_java_workspace.py --agent-rename --jar backend/backend-app/target/donts-backend.jar --flutter <Flutter可执行文件>`。使用当前源码构建的 JAR，脚本启动独立的 Java 服务与数据库，并配置本机合成模型。Chromium 从空白对话发送首条消息并改名，macOS 从历史打开同一会话再次改名，最后回到 Chromium 刷新核对。

单次输出截断验收运行 `python3 backend/scripts/test_agent.py --scenario gemini-stream`。本机模拟 Gemini，Java、隔离数据库和 Chromium 走实际入口，覆盖同一响应的多工具截断、无终态断流、检查点复用、仅一次自动改策、先问新问题再继续。额度对照仅改变出站 `maxOutputTokens`。写法对照固定同一模型、出站额度、目标和 AgentScope 工具目录，改变写法指令。合成端点返回确定的工具参数，在本机重放整写、局部编辑和短脚本，用 13 份输入生成三个文件。Chromium 离线校验各写法的文件内容。记录调用次数、总参数字节与单次最大参数字节。真实模型是否会自主选对写法、E2B 发布和实际费用需要另外验收。另用 Flutter 运行 `flutter test -d macos integration_test/agent_progress_test.dart`，在原生界面核对两类暂停、确认、继续和新问题，HTTP 为合成数据。

工作区首页的跨端验收使用下面的命令。运行器创建专用 PostgreSQL、Redis、对象存储和测试账号，为同一账号准备今天、两周前和两个月前的文档、当天收集和一次使用本地合成模型的 Agent 任务。Chromium 和 macOS 从正常首页读取同一 Java 服务。

```sh
python3 apps/flutter_client/scripts/test_java_workspace.py --workspace-activity \
  --jar backend/backend-app/target/donts-backend.jar --flutter "$(command -v flutter)"
```

使用 `apps/flutter_client/.flutter-version` 指定的 Flutter 可执行文件。Web 桌面与窄屏截图保存在 `backend/.local/workspace-activity-tests/<run-id>/`。

## 浏览器与原生边界

现有纯 UI fixture 测试保留在 apps/web/tests/e2e；旧 JWT/Node 服务 fixture 与旧 Agent fixture 已退役。启动本地 Web 后，可运行 corepack pnpm test:e2e:fixtures，默认地址 http://localhost:5173；E2E_BASE_URL 可覆盖，E2E_BROWSER 选择 chromium/webkit/all。fixture 不替代真实 Java 验收。认证 trace/HAR 保持关闭；失败时的文本诊断快照同样可能包含输入字段值，凭据必须在生成诊断前清空，不能只依赖超时后才执行的清理逻辑。

`redesign` 工作树的 Web 使用 5174，Agent 开发预览的 Vite 启动方式、测试进程的 `E2E_LAYOUT_FIXTURE` 及认证前提见[开发指南](development.md#已运行后端与-redesign-工作树)。现有测试后端的同账号登录限额为每分钟 10 次。认证 spec 统一调用 `tests/e2e/support/auth.ts`：每次 Playwright 运行使用独立的 `test-results/.auth/<随机标识>.json`（权限 0600、Git 忽略），只保存当前 origin 的 opaque 会话，不保存密码；各 spec 复用并校验会话，只有过期或 HTTP 401 才重新登录，其他后端故障直接报告。当前套件固定单 worker，无 retries。认证 spec 禁用 trace、video、自动截图；登录提交与密码框清空在同一次浏览器任务中完成，失败诊断前不保留输入值。认证安全回归故意拦截登录失败、限流、断网与悬挂请求，检查诊断和 `test-results` 文件不含测试密码，并单独模拟会话失效验证重登。

截图和浏览器自动化不能证明物理中文输入法、真实手机软键盘、折叠硬件、原生壳或屏幕阅读器可用。旧 Node Android 联调脚本已退役，Java 真机流程需单独验收；不能将移除旧脚本描述为真机通过。

## 镜像和交付检查

客户端 Dockerfile 不包含 apps/api。工具测试用本次专用临时镜像/容器验证非 root Caddy、静态资源权限、Java 公开博客与业务 API 代理边界；只删除自己的资源。根 Compose 需显式 JAVA_API_UPSTREAM，--env-file /dev/null 可避免加载旧 .env。生产切换、公开发行和实际备份/恢复分别需要授权。

当前版本清理测试覆盖：编辑器仅接受版本 10；旧文档 drafts 表不再读取，当前 sessions 可恢复；收集旧库与旧格式行保留，未来版本拒绝覆盖。旧缓存迁移测试随路径退役，当前未决操作恢复、账号隔离、附件恢复与明确拒绝后的事务保护继续验证。

GitHub 官方 MCP 的真实仓库验收须显式选择仓库并提供测试凭据；用法及外部写入范围见[远程 MCP 连接](designs/agent-mcp-connections.md)。
