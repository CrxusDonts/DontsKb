# 产品 monorepo 与 Java 首次生产切换实施计划

> 使用 writing-plans 制定；按 executing-plans 连续执行，独立任务由 dispatching-parallel-agents 分工。用户已授权实现、测试、提交、推送、部署、V1 初始化和 20 篇文章导入。

**Goal:** 将客户端和 Java 后端纳入同一历史可追溯的产品仓库，独立产出 Web/Java 镜像，完成首次生产切换。

**Architecture:** 当前 DontsKb 为产品根；Java 工程位于 backend/；博客浏览器源码移入 backend/blog/frontend/ 并接入根 pnpm 工作区。保留 Maven 模块边界。Git 通过双亲合并引入后端完整历史，原 checkout 留存不清理。Actions 只通过 SSH 触发服务器检出本仓库的确定 SHA；服务器使用 Docker 多阶段与 Maven/pnpm 持久缓存构建，组件镜像继续使用串行锁。

**Tech Stack:** Java 25、Spring MVC、Maven Wrapper、Node 22.23.1、pnpm 11.25.0、Vite、Docker Compose、GitHub Actions、PostgreSQL/Flyway、Redis、S3。

**Spec:** 用户本轮确认的单产品仓库、独立构建部署、同版本博客模板与资源方案。

## 全局边界

- 保留既有未提交改动、工作树、本地产物、旧后端 checkout 和文章备份；不复制 .git、.env、agent-env、.local、target 或 node_modules 到 Git。
- 生产 env 已从原线上参数生成并安全上传；秘密不得进 Git、日志或报告。
- V1 只对已授权且再次确认空的生产目标初始化；不 repair、不覆盖已存在业务数据。导入只接受准备好的 articles.sql 和真实新 owner。
- S3 沿用原桶、完整对象键和字节，不改变桶策略、不搬迁或删除附件。
- 部署 CI 只传编排脚本并 SSH 触发服务器构建，不跑测试、不传镜像归档；验证工作流独立；启用自动部署前先完成初始化和代表性公网验证。

## Review Focus

- 根路径改变后开发、契约生成、专用验收均能找到 backend/，不依赖同级旧 checkout。
- 博客 workspace 链接、类型与锁文件一致；Java JAR 中 manifest 和资源齐全。
- 工作流只 checkout 一次，不需要跨仓库凭据；每个镜像和部署记录可关联同一提交。
- 本地和线上密码、数据库/S3 密钥、加密主密钥不会被暂存或输出。
- 导入数量、正文哈希及原 S3 私有附件可读性得到实际核验。

### 1. 固化来源与导入历史

- [x] 核对两仓库状态、差异、忽略项、秘密与大文件，保存清单。
- [x] 为当前来源运行必要检查，再提交现有授权工作。
- [x] 获取后端对象，以双亲合并和 backend/ 前缀导入；记录两个来源 SHA，验证均是合并后祖先。

### 2. 路径、博客资源和开发入口

- [x] 先为同仓根路径、博客 workspace 和构建契约补失败测试并确认原因。
- [x] 移动源码并更新 pnpm workspace、锁文件、Docker 上下文、Java 打包、CLI/验收默认根路径。
- [x] 跑 tooling、Python、客户端类型与构建、Java 快速回归，以及独立真实中间件验收。

### 3. CI、部署与文档

- [x] 先测试单仓 checkout、backend 工作目录、博客构建和 JAR 打包依赖。
- [x] 根工作流支持 Web/后端独立服务器构建部署，只传编排脚本；服务器只读密钥、Git host key、精确 SHA、锁与缓存均已实现并测试。
- [x] 文档链接检查、diff 检查和集成复核；仅在有新失败时扩展验证。

### 4. 生产初始化与恢复

- [x] 推送最终 main，跟踪实际 Actions 构建，核对制品 SHA。
- [x] 使用已测且与提交逐字节匹配 V1 的同源 JAR，CLI 无 HTTP 初始化 V1 和新 owner；导入 20 篇文章，10 张表所有转换字段及归属读回匹配；6 个原 S3 对象长度/SHA256 一致。
- [x] 启动后端/Web，恢复旧 Tunnel 本地入口，验证登录、文章、私有附件、博客和 Agent 未配置状态。
- [x] 核对部署 SHA、容器健康和公网 readiness，启用已授权 main 自动部署，交付实际证据与未验证边界。

## 执行决策与生产准备记录

- 用户明确选择服务器拉取代码构建，替换首次 Actions 构建/镜像归档方案；旧 Web 构建成功，旧后端构建主动取消，不作部署成功证据。
- 两边 Git 历史与 main 已推送；后续交付修正在 main 上继续。
- 原库虽无业务表，仍有旧 Node 0015 迁移的 `invalidate_document_asset_projection()` 触发器函数，导致 Flyway 拒绝非空 schema。核对源码、签名、归属及无依赖后，只 DROP 该函数（无 CASCADE，保留 pg_trgm），再正常执行 V1；没有 baseline/repair/清新数据。
- 数据初始化和逐字段核对已完成，业务 HTTP 尚未开放；生产服务必须由最终服务器构建镜像启动并验证。

## 首次生产切换证据

首次上线 SHA `6f8a013c`：后端 Actions 43697069826 attempt2、Web Actions 43698508043 均 success；三个容器 healthy；公网 owner 登录、20 篇完整正文、6 个私有附件哈希、401、实际生产浏览器通过。单仓 AUTO_DEPLOY 已启用，本文验收文档推送后继续核对自动部署的最终 SHA。详见 [生产记录](../../../backend/docs/verification/2026-11-15-java-production-cutover.md)。
