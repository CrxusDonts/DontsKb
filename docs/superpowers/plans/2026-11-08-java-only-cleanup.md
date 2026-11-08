# Java-only 仓库清理实施计划

> **For agentic workers:** 使用 superpowers:executing-plans，在当前工作树连续实施；用户已明确选择一并清理旧生产链，仅保留 Java 后端链路。不提交、不推送、不部署。

**Goal:** DontsKb 成为客户端 monorepo，DontsKb-server 为唯一业务后端，移除旧 Nest/Pi、旧协议与失效运维链。

**Architecture:** 保留现有 Java HTTP、opaque Bearer、S3、原生正文及 Agent 流程；清除客户端死分支与旧 SDK/CLI 实现。服务器的 Dockerfile/Flyway、workspace.py、maintenance.py 是后端运行与维护的权威入口。客户端镜像只构建 Web/Astro，显式配置 Java 上游，不自动切换生产或沿用旧卷。

**Tech Stack:** Java25/SpringMVC/PostgreSQL/Redis/S3；TypeScript/React/Vite/Astro/pnpm。

**Spec:** 用户本轮明确答复“一并清理，只保留 Java 后端链路”。

## Global Constraints

- 保留全部既有未提交修改、本地产物、账号/附件/数据库/容器/卷和 .env；仅删除已跟踪的退役源码与配置，不清理目录中的私有产物。
- 不提交、推送、合并、部署，不重启运行中的预览。
- Agent 生产开关继续关闭，现代 Agent 不改执行/审批行为。
- 公开 Java HTTP 契约不改；类型仍由 Java OpenAPI 生成，不手改生成文件。
- 根测试/构建、客户端发行流程不再依赖 apps/api；Java 备份恢复只委托已存在的后端维护工具，不恢复旧清理器。

## Review Focus

- 冷安装/客户端镜像构建不能要求已删除的 Node workspace 包。
- 原生壳、CLI、扩展不能读取或迁移旧凭据与草稿；既有持久化命名空间不变。
- 旧 Agent、AI metadata/enrichment 设置不能以深链接或隐藏入口重新发请求。
- 删除旧测试不替代现有 Java 业务验收，保留当前真实浏览器回归。
- 旧生产卷不会被自动认领、迁移或删除；失效自动部署不得留下可误执行入口。

## Tasks

- [x] 1. 先加入 Java-only 架构/运行入口红测，记录基线与引用图。
- [x] 2. 移除旧 Agent、旧设置/富化/metadata 调用、旧 SDK/CLI 与协议；保留现代客户端与必要纯工具，跑受影响测试/类型。
- [x] 3. 删除已跟踪 Nest 服务、旧数据库/运维/部署链；更新 workspace、锁文件、客户端 Dockerfile/Caddy 与 CI/发行检查；运行结构门禁与工具测试。
- [x] 4. 更新当前规范/导航/专题文档；历史记录指向 Git 历史，不充当当前入口。记录清理清单、保留项与真实未验证边界。
- [x] 5. 执行全部客户端包测试/类型/构建、文档/diff 检查，隔离 Java 客户端与 Agent 浏览器验收，镜像/配置核对，独立最终评审。总 verify 仍有任务起始已存在的 keyCode 弃用阻塞，见报告；未绕过门禁。

## Ledger

- 用户授权退役旧生产链，不授权生产切换；删除旧 SSH 部署 workflow，改为客户端验证工作流，后端镜像仍由服务端仓库负责。实际生产编排/域名/凭据不在本次自动设置。
- 当前工作树直接整合；不新建/清理其他工作树，基线快照与哈希保存在本轮 /tmp 私有证据目录。

- Final: 恢复误归类的现有 Java CLI process 测试与 Java SDK standalone artifact 测试；Compose 显式传 public/trusted origins。两项评审发现均有结构红测，修复后执行真实入口回归。

- 交付：SDK根与/java身份统一、CLI安装器拒绝旧协议且支持Java标签，均有红→绿证据；完整结果见 [清理报告](../reports/2026-11-08-java-only-cleanup.md)。
