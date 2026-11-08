# Java-only 边界与旧实现退役

[文档导航](README.md) · [开发指南](development.md) · [运维边界](operations.md)

用户于 2026-11-08 明确授权：一并清理旧生产链，只保留 Java 后端链路。本次是仓库源码和可执行入口清理，不是生产切换、旧数据迁移或资源清理。

## 现有职责

- DontsKb：Web、Astro reader、CLI、扩展、原生壳与共享客户端包。Node 仍用于这些构建、测试及 reader，不再运行业务 API。
- 同级 DontsKb-server：唯一 Java25/SpringMVC 业务服务、Flyway、数据库/Redis/S3、AgentScope、Dockerfile、开发/隔离验收和维护工具。
- Java OpenAPI 镜像与类型位于 [backend-openapi.yaml](../packages/api-client/backend-openapi.yaml) 和 [backend-schema.d.ts](../packages/api-client/src/backend-schema.d.ts)，不再有旧 schema/openapi 生成链。SDK 根入口与 /java 导出同一实现。

## 已退役

apps/api 的 Nest/Pi、Drizzle 与 Node 业务任务；Web 旧 Agent/provider、模型设置、选区事件、自动富化和发布元信息；旧 SDK/CLI/JWT transport 与专属测试；旧 Compose 数据服务、备份/恢复/清理器、SSH 自动部署、旧数据库测试及示例配置。

删除仅针对受 Git 跟踪的退役源码和配置。原 .env、忽略的本地产物、数据库、附件、容器、卷和其他工作树不被删除；其他未提交改动继续保留。旧目录可能仍含忽略的 node_modules/dist 等产物，它们不再是 workspace 或运行入口。

## 运行、镜像与维护

开发仍运行 corepack pnpm dev，委托 Java workspace.py。根 compose.yaml 的新项目名为 dontskb-java-clients，只编排 Web/Astro，必须显式给出容器可达的 JAVA_API_UPSTREAM 和浏览器可达的 APP_ORIGIN；它不创建 Java 数据服务，也不认领旧栈的卷。应用 /api 与 /health 代理 Java，/blog、/blog-preview 与 /_astro 代理 reader，reader 不接收应用凭据。

旧自动生产部署 workflow 已删除，新的 verify-client.yml 只验证客户端；既有按 tag 的客户端发行仍保留。Java 镜像在服务端仓库构建，联合备份与空目标恢复使用其 scripts/ops/maintenance.py。没有执行任何生产切换或实际备份/恢复。

历史计划、评审和截图只是历史证据；被移除源码的链接改指固定 Git 提交，不作为当前入口。当前验证与清理数量见 [本轮报告](superpowers/reports/2026-11-08-java-only-cleanup.md)。

APP_ORIGIN 为实际 Web origin；BLOG_ORIGIN 默认与它相同，可显式配置独立公开博客 origin。APP_ORIGINS 默认 APP_ORIGIN，使用原生预览时应列出明确的受信 origin，不使用通配符，不放松 iframe CSP 或消息来源检查。

## CLI 安装边界

源码 CLI 继续使用既有 `0.4.0-java` 版本和独立 java-v1 配置。安装脚本接受对应 Java 版本标签，在校验归档和版本后检查 Java CLI 标识；旧协议产物会被拒绝，已有二进制不被替换。本轮没有发布 Java CLI，不能将历史公开安装包视为 Java 版本；可用的本地构建入口见 [CLI](cli.md#本地构建与配置)。
