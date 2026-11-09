# 07-05 文档、客户端构建与回归记录

日期：2026-11-09。工作树 `DontsKb-redesign`，分支 `redesign`；本轮只修改文档，不新增功能、修改行为测试或放宽断言。本文是本轮执行证据，不代表整体验收、合并或发布授权。

## 文档处理

更新 `docs/design/design-system.md`、`docs/user-guide.md`、`docs/development.md`、`docs/README.md`：以 kit 为唯一公共组件来源，补齐 Combobox / ToastStack，核对手机块浮层、Agent 提案菜单、账户菜单和新导航；区分 Vite 的 Agent 预览开关与 Playwright fixture 开关。

另更新 `docs/testing-and-environments.md`，说明根聚合检查的 Docker 前提、认证诊断快照的风险与登录限流。只读文档审阅核对了新增说明的源码依据，提出的两处表述问题均已修正。文档断言先确认 11 项失败，修改后执行 `python3 /tmp/dontskb-0705-docs-audit.py` 为 11 通过、0 失败；本地链接检查 `corepack pnpm check:docs` 为 280 个 Markdown、0 断链，`git diff --check` 通过。

以下文件全部保留，在文首标记“历史文档，已被设计系统说明取代”，并使用各自目录下正确的相对链接。没有删除文件；任务和视觉稿完整保留。

| 文件 | 保留原因 |
| --- | --- |
| `docs/components.md` | 旧组件来源、迁移和行为验收边界 |
| `docs/ui-surfaces.md` | 旧表面分工与代码块排版背景 |
| `docs/design/DESIGN.md` | 旧 Stitch 规范的版本与来源 |
| `docs/design/stitch-redesign-plan.md` | 旧方案实施过程；历史授权不再生效 |
| `docs/design/ui-redesign-brief.md` | 原始设计任务书与逻辑画面清单 |
| `docs/design/page-by-page-audit.md` | 21 份原稿的历史对照及证据索引 |
| `docs/design/settings-redesign.md` | 旧设置改版的问题分析与取舍 |
| `docs/design/html-visual-audit.md` | 旧 HTML 视觉审查方法及验收记录 |
| `docs/ui-ux-review-2026-10-06.md` | 早期评审的问题依据与优先级 |

## 运行环境与构建

Node `v22.23.1`、pnpm `11.25.0`；执行 `corepack pnpm install` 成功。测试密码仅来自已有环境变量。Rust、Android SDK / NDK 与本机 JDK 可用。Java 8080 readiness 为 HTTP 200，未启动、停止或重启 Java；后端仓库未执行写命令。

下表命令均在本轮执行，退出码为 0（构建/类型检查没有测试通过数）：

| 命令 | 结果 |
| --- | --- |
| `corepack pnpm --filter @dontskb/web build:bundle` | 通过；有大于 500kB 的 chunk 提示 |
| `corepack pnpm --filter @dontskb/browser-extension test` | 9 文件、35 测试通过，0 失败 |
| `corepack pnpm --filter @dontskb/browser-extension check` | 通过 |
| `corepack pnpm --filter @dontskb/browser-extension build` | 通过 |
| `corepack pnpm --filter @dontskb/browser-extension test:artifact` | 2 通过、0 失败 |
| `corepack pnpm --filter @dontskb/desktop shell:check` | 通过 |
| `corepack pnpm --filter @dontskb/desktop shell:build` | 通过 |
| `corepack pnpm --filter @dontskb/desktop desktop:check` | Cargo 通过 |
| `corepack pnpm --filter @dontskb/mobile mobile:check` | Cargo 通过 |
| `corepack pnpm --filter @dontskb/mobile mobile:build:debug` | APK 打包通过；有上游 Kotlin / Gradle 弃用提示 |

Android 本地产物为 `apps/mobile/src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk`，194523395 字节。它是本地 debug 构建，未安装到设备、未生成公开发行包，也不代表真机验证。

## 单测与根测试矩阵

| 命令 | 本轮结果 |
| --- | --- |
| `corepack pnpm --filter @dontskb/web check` | 通过 |
| `corepack pnpm --filter @dontskb/web exec vitest run` | 193 文件、1343 测试通过，0 失败 |
| `corepack pnpm --filter @dontskb/ui check` | 通过 |
| `corepack pnpm test` | 1845 测试通过，0 失败；10 个 Turbo 任务成功，缓存项为依赖构建 |
| `corepack pnpm check` | 11 个 Turbo 任务成功，含 1 个缓存依赖构建 |
| `corepack pnpm build` | 9 个 Turbo 任务成功，含 4 个缓存构建；Web 另有本轮直接构建 |
| `corepack pnpm test:artifact:built` | SDK 3 通过、0 失败 |
| `corepack pnpm lint` | 918 文件通过，0 问题 |
| `corepack pnpm format:check` | 失败：12 个现有 Web 文件格式差异 |
| `corepack pnpm check:deprecations` | 失败：49 个现有 Web 文件共 72 处 keyCode 弃用引用 |

`corepack pnpm test:tooling --help` 原本用于探测参数，但 pnpm 实际执行了完整 tooling 测试，45 通过、0 失败，其中包含创建和回收专用 Docker 镜像、容器。这违反本任务“不动 Docker”的执行边界；日志显示测试完成并执行自身回收，未再调用 Docker 入口，未触碰 Java 8080。此处保留实际执行偏差，不将该命令描述为只读帮助。

没有执行会在后端写入 `.local`、创建隔离 Docker 资源的 `test:e2e` / `test:integration` / `test:agent` 入口。根 `verify` 仍被格式和弃用门禁阻断，且包含 Docker 测试，不能宣称通过。本轮不修改这些 Web 文件，也不删除 keyCode 的 IME 兼容分支。

格式检查涉及：`features/editor/block-controls.tsx`、`selection-toolbar-more.tsx`、`features/personal-agent/messages/task-message.tsx`、`proposals/proposal-card.tsx`；E2E 的 `navigation-fidelity.spec.ts`、`redesign/agent.spec.ts`、`design-system.spec.ts`、`inbox.spec.ts`、`leftovers.spec.ts`；单测的 `features/documents/document-page.test.tsx`、`features/exports/export-dialog.test.tsx`、`features/shell/app-shell.test.tsx`（均在 `apps/web` 下）。

## 浏览器回归

使用 Chromium、1 worker、0 retries；认证 trace、video、自动截图沿套件设置关闭。Agent 的接口夹具证明 UI 与交互，不证明真实模型服务。

1. Vite 以 `VITE_AGENT_PREVIEW=true` 在 5174 启动：
   `E2E_BASE_URL=http://localhost:5174 E2E_LAYOUT_FIXTURE=true corepack pnpm --filter @dontskb/web exec playwright test`
   结果：288 通过、1 失败、1 跳过（WebKit 专用 IME 测试）。失败为 `redesign/settings.spec.ts:335` 博客设置用例，页面停在登录并提示尝试过于频繁。只读核对 Java 限流实现，同账号每分钟最多 10 次登录。
2. 等待窗口恢复后，用相同环境定向复跑：
   `corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/redesign/settings.spec.ts --grep 'blog settings guard' --output=test-results/07-05-settings-rerun`
   结果：1 通过、0 失败；没有修改测试或添加重试。首轮和复跑分开记录。
3. 停止本轮 Vite，取消 `VITE_AGENT_PREVIEW` 后重新在 5174 启动，保留测试密码与 fixture 测试开关：
   `E2E_BASE_URL=http://localhost:5174 E2E_LAYOUT_FIXTURE=true corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/redesign/ --output=test-results/07-05-default`
   结果：39 通过、14 失败、1 跳过。13 个失败均为 `redesign/agent.spec.ts`（225、255、282、325、376、437、474、618、645、670、872、958、1046 行）的全部用例：默认开关关闭，页面显示“Agent 尚未开放”，测试仍期待 Agent 界面。其余 1 个失败为 `redesign/settings.spec.ts:242` 数据管理用例，登录同样触发限流；1 个跳过为已有的 Agent 设置能力判断。没有为此开启默认能力或改动测试。
4. 等待登录窗口后，在相同默认环境执行 `corepack pnpm --filter @dontskb/web exec playwright test tests/e2e/redesign/settings.spec.ts --grep 'data, trash and shortcut' --output=test-results/07-05-default-rerun`：1 通过、0 失败。它只排除业务用例自身失败，不能抵消整轮默认环境的 14 个失败记录。

两轮登录限流失败时，现有登录辅助在测试超时关闭页面后才尝试清空密码，导致诊断 Markdown 含敏感输入值；读取该快照时也意外输出了字段值，随后已立即脱敏本地文本产物。本轮没有把该诊断正文、凭据或会话状态加入提交。这个缺陷需要后续在认证测试辅助中修复，不能以关闭 trace 代替处理文本快照。

## 截图与视觉对照

本轮预览截图保留在 `apps/web/test-results/redesign/07-05-preview/`（106 张），避免默认环境运行覆盖。截图来自本轮回归，不复用历史报告。

- 首页：`shell-home-light.png`、`shell-home-dark.png`。
- 编辑器：`editor-light.png`、`editor-dark.png`、`editor-mobile.png`。
- 收集箱：`inbox-light.png`、`inbox-dark.png`。
- 设置：`settings-general-1280-light.png`、`settings-general-1280-dark.png`。
- Agent：`agent-page-1280-light.png`、`agent-page-1280-dark.png`、`agent-panel-proposal-1280-light.png`。
- 发布：`publish-dialog-1280-light.png`、`publish-dialog-1280-dark.png`。

本地脱敏日志保存在 `apps/web/test-results/redesign/07-05-verification/`。

对照图：`apps/web/test-results/redesign/07-05-reference-contact.png`（7 份视觉稿）、`07-05-current-contact.png`（本轮主要页面）。

人工对照可见鼠尾草外壳、232px 侧栏、浮起内容面、340px 面板、胶囊操作和实色暗色内容面沿用视觉稿。仍存在的差异：

- 实际图标为 Lucide，视觉稿 emoji 为占位；账号、页面树、卡片数、会话和示例正文由真实数据或测试夹具决定，未补造稿中的装饰数据。
- 收集箱详情对当前测试链接显示“预览不可用 · 重试”，没有视觉稿的成功缩略图；详情操作比示意稿多，分两行展示，批量条多了“全选已加载”。
- Agent 截图显示“测试绑定模型”且消息数量较少，未模拟稿中不存在的真实能力。面板提案次要操作已收进更多菜单；长服务参数需要滚动查看，浮动“回到最新”会覆盖部分参数阅读区，属于后续视觉复核点。
- 首页和编辑页正文较少，留白和信息密度与视觉稿示例不同。手机、真实中文输入法、原生壳与折叠硬件未做物理设备验收。

## 范围与未解决问题

文件变更全部在计划允许的 `docs/**` 内，另加本执行记录与测试说明，没有计划外路径。历史文档没有删除，因此不涉及零引用删除步骤；没有删除或放宽任何测试。已停止本轮启动的 5174 Vite，未合并、推送或部署。

未解决：根格式与弃用门禁；默认环境 13 个 Agent 用例前提冲突；认证套件的登录限流与失败快照凭据清理；后端隔离验收因只读与 Docker 禁止边界未执行。全部回归全绿的完成条件尚未满足。
