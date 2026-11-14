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

`verify-native-pr.yml` 在客户端、共享包或原生配置变更时触发桌面和 Android 检查。桌面执行 shell 类型检查与 Rust 测试，Android 构建 debug APK；这些检查不签名、不发布。签名发行仍由独立的手动工作流执行。本地 Web 检查通过不能代替原生工作流运行结果。

## 真实 Java 验收

同级后端须已有 verify 构建的 JAR，且 Docker 正常。客户端入口委托后端正式脚本：

```sh
corepack pnpm test:e2e       # 同 test:integration：test_client.py
corepack pnpm test:agent     # test_agent.py
```

后端非相邻路径时设置 DONTS_BACKEND_ROOT。脚本自建本轮 PostgreSQL/Redis/S3、随机账号和冻结 JAR，数据库测试只使用显式 TEST_DATABASE_URL，不回退日常或生产连接。只回收自身临时进程/容器，证据保留在服务端 .local/client-tests 与 .local/agent-tests；不碰已有数据库、附件、用户账号或预览服务。

Agent 的模型/MCP 合成端点仅证明传输、工具循环、审批与回执，不证明真实供应商质量。--skip-jdbc 仅在已经验证且没有改后端代码的 JAR 上重跑 HTTP/浏览器时显式使用，并在报告中写明没有重跑 JUnit。

## 浏览器与原生边界

现有纯 UI fixture 测试保留在 apps/web/tests/e2e；旧 JWT/Node 服务 fixture 与旧 Agent fixture 已退役。启动本地 Web 后，可运行 corepack pnpm test:e2e:fixtures，默认地址 http://localhost:5173；E2E_BASE_URL 可覆盖，E2E_BROWSER 选择 chromium/webkit/all。fixture 不替代真实 Java 验收。认证 trace/HAR 保持关闭；失败时的文本诊断快照同样可能包含输入字段值，凭据必须在生成诊断前清空，不能只依赖超时后才执行的清理逻辑。

`redesign` 工作树的 Web 使用 5174，Agent 开发预览的 Vite 启动方式、测试进程的 `E2E_LAYOUT_FIXTURE` 及认证前提见[开发指南](development.md#已运行后端与-redesign-工作树)。现有测试后端的同账号登录限额为每分钟 10 次。认证 spec 统一调用 `tests/e2e/support/auth.ts`：每次 Playwright 运行使用独立的 `test-results/.auth/<随机标识>.json`（权限 0600、Git 忽略），只保存当前 origin 的 opaque 会话，不保存密码；各 spec 复用并校验会话，只有过期或 HTTP 401 才重新登录，其他后端故障直接报告。当前套件固定单 worker，无 retries。认证 spec 禁用 trace、video、自动截图；登录提交与密码框清空在同一次浏览器任务中完成，失败诊断前不保留输入值。认证安全回归故意拦截登录失败、限流、断网与悬挂请求，检查诊断和 `test-results` 文件不含测试密码，并单独模拟会话失效验证重登。

截图和浏览器自动化不能证明物理中文输入法、真实手机软键盘、折叠硬件、原生壳或屏幕阅读器可用。旧 Node Android 联调脚本已退役，Java 真机流程需单独验收；不能将移除旧脚本描述为真机通过。

## 镜像和交付检查

客户端 Dockerfile 不包含 apps/api。工具测试用本次专用临时镜像/容器验证非 root Caddy、静态资源权限、Java/reader 代理边界；只删除自己的资源。根 Compose 需显式 JAVA_API_UPSTREAM，--env-file /dev/null 可避免加载旧 .env。生产切换、公开发行和实际备份/恢复分别需要授权。
