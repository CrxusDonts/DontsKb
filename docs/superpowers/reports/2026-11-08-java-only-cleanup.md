# Java-only 仓库清理记录

日期：2026-11-08。用户明确选择“一并清理，只保留 Java 后端链路”。[实施计划](../plans/2026-11-08-java-only-cleanup.md) · [当前边界](../../client-backend-boundary.md)。本轮没有提交、推送、合并、部署或旧数据迁移。

## 实际结果

客户端 monorepo 不再包含可运行的 Nest/Pi 业务后端。DontsKb-server 是唯一业务 API、Agent、数据库迁移和维护入口。Node 仍用于前端工具链与 Astro reader。

相对 Git HEAD，705 个受跟踪退役文件被删除，其中 apps/api 为 461 个。删除只针对受跟踪的源码和配置；旧目录中的忽略产物、原 .env、账号、数据库、附件、容器、卷、其他工作树均保留。11 个事先选定的并行修改文件经起止 SHA-256 比对一致，记录于 protected-final.json；这不等于为所有未跟踪文件建立了起始哈希。

## 关键变更

- 删除 apps/api 的 Nest/Pi、Drizzle、Node 业务任务与专属测试。
- Web 删除旧 Agent/provider、模型设置、选区 Agent 事件、自动收集富化和发布元信息。现代 personal-agent、共享导航/设置、正式审批、编辑保存与草稿保护保留。生产开关 backendCapabilities.agent=false、legacyAgentEnabled=false 未改。
- AppProviders、SessionRoot、WorkspaceShell、DocumentPage 解除旧 provider/面板依赖；PagePreview 改用 Java envelope/native content，HTML 创建身份读取 Java User.id。收集和发布继续使用真实手动流程。
- API-client 仅保留 Java 镜像/类型/transport。SDK 根入口通过重导出与 /java 共用实现，错误类与工厂身份相同；保留 standalone artifact 测试。
- CLI 保留 Java 命令、文件锁、java-v1 配置和原有 0.4.0-java 输出，包元数据与之对齐；旧协议、旧 SDK/CLI 实现、schema 生成器与专属测试退役。现有 Java CLI 7 项 process 测试原样保留，非作为旧测试删除。
- scripts/install-cli.sh 接受 v0.4.0-java，并在替换前验证 Java CLI 标识；旧协议产物拒绝安装且不覆盖已有二进制。没有发布新包，不能把历史公开安装包当作 Java CLI。
- 删除旧 Compose 数据服务、SSH 自动部署、Node 备份/恢复/清理器、旧数据库测试及示例配置。根 compose.yaml 改为新项目 dontskb-java-clients，仅构建 Web/Astro，不认领旧数据卷。
- Web Caddy 显式代理 JAVA_API_UPSTREAM，API 保留流式 flush；精确 /blog-preview 及子路径代理 reader，reader 不接收应用凭据。Compose 显式传 APP_ORIGIN、BLOG_ORIGIN、APP_ORIGINS，保留预览 CSP 和握手检查。
- 更新锁文件、客户端 Dockerfile、发行检查与 verify-client.yml。CI 仅验证客户端，不部署；Java Dockerfile/Flyway/维护工具归服务端仓库。编辑器显式声明测试所需 Node 类型，不借用退役后端传递依赖。
- 新增 check:docs，更新当前规范/导航/专题文档。历史源码链接指向已存在的固定公开提交，不把本地未发布提交当作可访问链接。

Java HTTP 契约没有本轮改动，因此没有重新生成 OpenAPI；已存在的并行 API 镜像与类型修改保持原样。本轮没有修改 Java 代码或数据库迁移。

## 红 → 绿证据

日志均位于下方证据目录，保留失败记录，不以最终绿覆盖红。

| 缺陷或门禁 | 红 | 绿 |
| --- | --- | --- |
| 旧后端/旧协议、镜像依赖、旧运维入口 | red-architecture.log：3 项失败 | green-runtime-gates.log；最终 tooling-delivery.log |
| 文章悬停预览仍读取旧 envelope | red-page-preview.log：预览失败 | green-frontend-targeted.log：5 文件42测试通过 |
| CLI 版本声明与元数据不一致 | red-cli-version.log | 统一声明与包版本，保留原输出；cli-process-delivery.log |
| /blog-preview 精确路径落到 SPA | red-client-proxy.log：错误返回 SPA 200 | green-client-proxy.log：真实 Caddy 代理到配置上游 |
| 缺少本地文档链接检查入口 | red-doc-checker.log：入口不存在 | 文档工具测试与 check:docs 通过 |
| Compose 未传公开/原生可信 origin；误删 Java process 测试 | red-review-findings.log：2 项失败 | green-review-findings.log：9 项通过；实际 reader/CLI 另验 |
| SDK 根与 /java 分别打包导致类/工厂身份分裂 | red-sdk-alias.log：1 项失败 | sdk-artifact-delivery.log：3 项通过与消费者类型检查 |
| 安装器接受旧 CLI，反而拒绝 Java 标签 | red-installer-protocol.log：旧协议负测失败、Java 标签被拒 | green-installer-protocol.log：6/6；最终工具套件45/45 |

按计划完成一次独立最终评审；两项 P1 发现均已修复并重跑相关实际入口，不把评审意见当作运行证据。

## 实际命令与输出

下列为本轮实际执行；Turbo 缓存数量明确列出。后续仅 SDK/CLI/安装器变动，补跑受影响套件，不重复运行未改变的 Web 全套。

| 命令 | 实际结果 / 日志 |
| --- | --- |
| corepack pnpm install --frozen-lockfile | 成功；install-frozen.log / install-final.log |
| corepack pnpm test | 10 tasks 成功，1 cached（SDK build）；Web155文件1003测试；tests-delivery.log |
| corepack pnpm check | 11 tasks 成功，0 cached；Astro54文件0错误；check-delivery.log |
| corepack pnpm build | 9 tasks 成功，5 cached；build-delivery.log；另有 build-all.log 的9 tasks /0 cached |
| PATH="$PWD/scripts/bin:$PATH" corepack pnpm exec turbo run test check --filter=@dontskb/sdk --filter=@dontskb/cli --filter=@dontskb/browser-extension --concurrency=2 | 最终9 tasks 成功、0 cached；CLI43测试、扩展35测试；late-client-verified.log |
| PATH="$PWD/scripts/bin:$PATH" corepack pnpm --filter @dontskb/cli test:process | 最终7/7通过；cli-process-delivery.log |
| corepack pnpm test:artifact:built | SDK消费者类型检查与3/3实际产物测试通过；sdk-artifact-delivery.log |
| bun apps/cli/scripts/build-release.mjs --out-dir <私有证据目录>/native-host-final --platform darwin-arm64 | 本机原生 CLI 与归档构建成功；native-host-build.log；不是公开发行 |
| DONTKSB_CLI_BINARY=<证据目录>/native-host-final/binaries/darwin-arm64/dontskb node --test apps/cli/tests/artifact/cli-binary-smoke.test.mjs | 1通过、1跳过；跨平台全部归档检查未运行；native-host-smoke.log |
| corepack pnpm test:tooling | 45/45通过，包括真实 Caddy 容器测试；tooling-delivery.log |
| node scripts/test-java.mjs client | 实际 Java/客户端隔离验收通过；29项浏览器检查；java-client-acceptance.log |
| node scripts/test-java.mjs agent --skip-jdbc | 19项核心、17项HTTP、17项浏览器检查通过；java-agent-final.log；明确跳过JUnit |
| docker build -f apps/web/Dockerfile -t dontskb-java-cleanup-web-dontskb-java-only-20261108-knqbbo3w . | 成功；docker-web.log |
| docker build -f apps/blog/Dockerfile -t dontskb-java-cleanup-blog-dontskb-java-only-20261108-knqbbo3w . | 成功；docker-blog.log |
| python3 -m unittest discover -s scripts/tests（服务端） | 28通过；server-script-tests.log |
| python3 scripts/check_docs.py（服务端） | 97文档、0断链；server-docs.log |
| corepack pnpm lint / format:check / check:docs；两仓库 git diff --check；sh -n scripts/install-cli.sh | 通过；delivery-hygiene.log |
| corepack pnpm verify | **未全绿**：lint/format通过后，被既有 keyCode TS6385 挡住；verify-last.log |

直接调用 Turbo 时曾让子进程使用系统 pnpm12，触发仓库要求 pnpm11.25.0 的版本错误；加回仓库已有 scripts/bin 包装路径后9项全部通过。未降低包管理器版本校验。首次 Agent 验收在源码热更新期间出现重载与菜单定位超时，失败日志 java-agent-acceptance.log 保留；源码稳定后完整重跑通过，不将首轮算绿。

真实镜像另做运行检查：Web 镜像到现有 Java readiness 返回200，匿名 Agent 返回401；reader 镜像 /blog-preview 返回200，CSP/握手保留显式 HTTPS Web 和原生可信 origins，无 localhost 回退。日志 web-java-container-verified.log、blog-container-runtime.log。临时测试容器按本轮创建的确切 ID 结束，现有服务未重启。两个构建镜像留在本机，没有部署。

## 证据位置

- 汇总日志与清单：`/Users/donts/Desktop/DontsKb-server/.local/client-java-only/20261108-knqbbo3w`。
- 起始 diff、哈希与原始日志：`/var/folders/76/s091kbd17v5bz0yrm24h674r0000gn/T/dontskb-java-only-20261108-knqbbo3w`，私有本地产物，不进入提交。
- Java客户端：`/Users/donts/Desktop/DontsKb-server/.local/client-tests/6fbfdc5cde31`。
- Agent：`/Users/donts/Desktop/DontsKb-server/.local/agent-tests/6d6eed7c0e6e`；report.json、http-report.json、browser-report.json与29张截图。可检查 screenshots/empty-desktop-light.png、mobile-dark.png、approval-conflict-desktop-dark.png、mcp-action-receipt-desktop-dark.png。截图来自本轮真实浏览器，但模型/MCP传输是合成测试服务。

## 已知阻塞与保留边界

- 总 verify 及新客户端 CI 仍会被 apps/web/src/features/personal-agent/agent-composer.tsx:205 的 keyCode 弃用挡住。该文件 SHA-256 与任务起始一致；229 与 composition 保护未改。此处需要独立的中文输入回归修复，不能通过删除保护、隐藏弃用或降低门禁来报绿。deprecation-baseline.txt与protected-final.json有记录。
- 用户授权退役旧生产链，不授权生产切换。线上实例、历史公开安装包、旧卷保持不变；后续生产 Java 编排、域名及发行需另行明确授权。相邻 checkout 可由 DONTS_BACKEND_ROOT 显式指定，容器上游由 JAVA_API_UPSTREAM 显式指定。
- 当前 Java opaque 认证及 java-v1 存储命名空间不变；Web既有实现使用 origin 绑定的 localStorage，未宣称仅内存凭据。未在清理中重做登录或搬迁凭据。
- Node专属测试随实现退役；现有纯编辑器/UI fixtures、Java CLI process/artifact 和真实 Java 验收保留。原先Web186文件1195测试减少至155文件1003测试表示退役，不表示旧流程继续兼容。
- 设计原型与历史 evidence 不重写；精确排除历史原型、生成Java schema及历史 evidence JSON 的生产格式化，只修少量现用源文件排版。并行资源上传/公开类型及既有导航设置改动没有覆盖。

## 未验证边界

真实模型供应商、真实外部 MCP、物理中文输入法、真实设备软键盘、原生壳/折叠真机、屏幕阅读器没有本轮验收。Agent验收使用真实Java、SSE、PostgreSQL、Redis、S3与业务回执，但模型/MCP为合成传输，不能冒充真实供应商验证。本轮未跑JUnit/Maven，不对已知知识模块正文往返或capture Spotless基线声称通过；Java源码未改。

没有生产部署、TLS/负载均衡切换、数据迁移、实际备份/恢复或公开发行；CLI跨平台发布归档没有全部构建。当前仍在运行的本地预览、已登录账号与数据保留。


## 提交前独立快照核对

用户随后授权本地提交。此次提交包含前述 Agent/知识库导航与设置一致性，以及 Java-only 清理；不包含并行附件直传、上传恢复、对应生成协议与测试。三处共享文件只暂存本次差异，工作区中的并行内容保留。

为验证独立提交内容，将候选 Git tree 导出至临时目录，离线安装锁定依赖（0下载）。快照 check 的11 tasks、build 的9 tasks、SDK实际产物3测试、其余包测试9 tasks（Web155文件1000测试）、lint、format、docs与工具45测试通过。这里的1000与上文原工作区1003不同，原因是并行附件测试不在此次提交中，不混报两套结果。

**快照全量 test 未全绿**：SDK tests/unit/java-content.test.ts:79 的“发送后超时或无效响应”用例5000ms超时，SDK合计14通过、1失败。单独只跑该用例可通过，整套SDK重复失败；在临时目录将SDK源码还原为原HEAD后仍复现同一超时。根因尚未定位，没有修改断言、加长超时或调整业务代码来报绿。原工作区包含并行上传的SDK21测试则实际通过，不能替代候选提交的失败记录。原有 composer keyCode TS6385 弃用阻塞也保留，整体verify不宣称通过。

首次工具套件因快照验证继承Git环境而误用主仓库hook失败。已撤销由该环境引入的core.worktree配置，复核主仓库HEAD、原索引及所有起始工作文件哈希未变，给快照独立Git元数据后45/45通过。保留失败日志，不把该次失败归咎于产品代码。

提交核对日志、候选tree与排除清单位于 `/Users/donts/Desktop/DontsKb-server/.local/client-java-only/20261108-knqbbo3w/commit`。实际操作不包含推送、合并、部署或数据清理。
