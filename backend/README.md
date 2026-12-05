# DontsKb Java 后端

[全仓首页](../README.md) · [全仓文档](../docs/README.md) · [后端文档](docs/README.md) · [脚本导航](scripts/README.md) · [贡献说明](CONTRIBUTING.md)

> DontsKb 的唯一业务后端，采用 Java 25、Spring Boot 4.1.2 与 Maven 八模块单体架构。它把知识库、收集箱、个人博客、私有附件和个人 Agent 统一跑在同一个服务进程里，对外暴露静态 OpenAPI 3.1 契约，以单个可执行 JAR 或容器镜像部署。

## 核心能力

- 知识库与首页活动：正文以版本化 Tiptap JSON（`schemaVersion: 4`）持久化，支持页面树、双源标签、全文检索、反向链接、嵌入式 HTML 作品、图表块、不可变历史检查点与回收站，并为客户端首页按日汇总写作、收集和 Agent 活动。
- 收集箱：支持幂等创建和浏览器扩展直传 DOM 主文快照（`clientSnapshot`），服务端负责安全抓取网页与缓存封面。卡片支持阅读、书签与快照视图切换、追加时间线笔记、双源标签、后台 AI 摘要/OCR 以及一键转为正式文章。
- 个人博客：根据选定文档生成独立公开快照并由服务端渲染页面，涵盖主页、文章、标签、归档、站内搜索、RSS 与 sitemap，并支持 AI 辅助填写公开资料、嵌入式 HTML 自适应展示和随提交打包的静态资源。知识库后续修改不会自动覆盖线上内容。
- 导入导出、账号与附件：支持 Markdown、HTML 和 ZIP 工作区预览导入与导出；账号由部署者本地初始化，签发 30 天滑动续期的 opaque Bearer 与设备会话；私有附件原字节不可变地存入 S3，支持预签名直传与归属校验。
- 个人 Agent（AgentScope Java 2.0.5）：在设置中配置好模型服务后即可使用。主任务支持流式问答、通过 `delegate_tasks` 并发派生只读子 Agent 并按需查看轨迹、默认审批或 Bypass 免审批加改前检查点回滚；同时提供四层上下文压缩（L1 微压缩、L2 任务内摘要、手动会话压缩与内嵌模型窗口目录）、四层个人记忆与静默后台归并、远程 MCP 接入（含 GitHub OAuth 预设）、原会话定时任务、从任意消息另开对话、个人技能与按需 E2B 沙箱。

## 技术栈

| 领域 | 技术与版本 |
| --- | --- |
| 语言与框架 | Java 25、Spring Boot 4.1.2、Maven `[3.9.16, 4)`（内置 `mvnw`） |
| 数据存储与迁移 | PostgreSQL、MyBatis-Plus 3.5.18、HikariCP、Flyway（`V1` 至 `V29`） |
| 会话与缓存 | Sa-Token 1.46.0、Redis、Redisson 4.8.0 |
| 对象存储 | S3 协议、AWS SDK v2 2.57.4（本地开发使用 SeaweedFS） |
| AI 与 Agent | AgentScope Java 2.0.5、Google GenAI 1.58.0、OpenAI Responses |
| 内容与协议 | OpenAPI 3.1.0（153 条路径）、Jackson 3、CommonMark、jsoup |
| 测试与质量门禁 | JUnit、Mockito、Testcontainers 2.0.5、ArchUnit 1.5.1、Checkstyle 13.5.0、Spotless 3.11.0 |

完整依赖清单见 [pom.xml](pom.xml)，用法与边界见 [依赖指南](docs/dependencies.md)。

## 快速开始

### 前置要求

- JDK 25（确保 `JAVA_HOME` 指向 JDK 25）
- Python 3.10+
- Docker 与 Docker Compose（用于拉起本地 PostgreSQL、Redis 与 SeaweedFS）

### 构建与启动后端

在 `backend/` 目录依次执行：

```bash
# 运行快速检查并打包 backend-app/target/donts-backend.jar
./mvnw verify

# 启动本地 PostgreSQL、Redis 与 S3 兼容存储
python3 scripts/dev.py up

# 首次使用创建账号（没有默认账号，密码至少 12 位）
python3 scripts/dev.py init-user owner

# 启动后端服务（默认监听 http://127.0.0.1:8080）
python3 scripts/dev.py run
```

在另一个终端检查应用、数据库和 Redis 是否就绪：

```bash
curl --fail http://127.0.0.1:8080/health/ready
```

停止开发中间件并保留数据卷：

```bash
python3 scripts/dev.py down
```

### 与 Web 客户端联调

完成上面的构建、中间件启动和账号初始化后，可以直接在产品仓库根目录运行 `corepack pnpm dev`，或在 `backend/` 目录运行：

```bash
python3 scripts/workspace.py --client-root /absolute/path/to/DontsKb
```

该入口同时启动 Java 后端（`8080`）和 Web 工作区（`5173`）。开发脚本自动生成的本地中间件凭据存放在 Git 忽略的 `.local/` 目录中，重复启动会保留已有配置与数据。

## 八模块目录结构

```text
backend/
├── common/        共用错误码、统一响应信封与 JSON 支持
├── identity/      账号认证、设备授权、opaque 会话与个人偏好
├── asset/         私有附件元数据、归属校验与 S3 对象存储
├── knowledge/     知识库页面树、正文、修订历史、导入导出与活动投影
├── capture/       收集箱、网页快照抓取、追记时间线与转正
├── blog/          博客发布、Thymeleaf 模板、公开快照与 frontend/ 静态资源
├── agent/         个人 Agent、子 Agent、记忆、压缩、MCP、定时任务与沙箱
├── backend-app/   应用入口、全局检索、OpenAPI 静态契约与 Flyway 迁移
├── deploy/        后端生产 Dockerfile、Compose 与环境变量示例
├── scripts/       开发、验收、模型窗口刷新与运维脚本
└── docs/          服务端开发指南、公开契约、专题与 ADR
```

各业务模块内按需划分为应用、领域、基础设施和 HTTP 层，跨模块只通过公开 API 交互，模块边界由 ArchUnit 测试守护。

## 测试与容器镜像

| 命令 | 用途 |
| --- | --- |
| `./mvnw test` | 快速单元回归、架构与协议测试，无需 Docker 或模型密钥 |
| `./mvnw verify` | 快速测试、Checkstyle/Spotless 格式检查与可执行 JAR 打包 |
| `./mvnw verify -Pintegration` | 运行 Testcontainers 集成测试、真实 JAR HTTP 与容器启动验收（需 Docker） |
| `python3 -m unittest discover -s scripts/tests` | Python 开发与验收脚本单元测试 |
| `python3 scripts/check_docs.py` | 后端文档相对路径链接检查 |

集成测试会自动创建临时中间件，不需要预先执行 `dev.py up`。可执行包产出在 `backend-app/target/donts-backend.jar`，在 `backend/` 目录使用产品根上下文即可构建本地容器镜像：

```bash
docker build -f deploy/Dockerfile -t donts-backend:local ..
```

## 核心约定与边界

- 数据库基线：[V1 初始 schema](backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 仅适用于全新空库，后续结构演进一律通过增量迁移追加（当前已到 `V29__agent_context_compaction.sql`）。不修改已应用基线，也不对旧链开发库做自动 repair 或清库，迁入步骤见 [运维说明](docs/operations.md#v1-数据库基线)。
- 契约单一信源：公开 HTTP 接口以 [openapi.yaml](backend-app/src/main/resources/static/openapi.yaml) 为准，接口变更后要在仓库根目录同步更新 `@dontskb/api-client`。
- 凭据与日志保护：模型服务与 MCP 密钥按账号加密存库；日志关闭框架底层 wire 与 header 输出，避免把密钥或会话令牌打入日志。

## 相关文档

| 文档 | 内容 |
| --- | --- |
| [开发指南](docs/development.md) | 环境准备、本地配置、端口调整与 IDE 调试 |
| [架构说明](docs/architecture.md) | 八模块职责、分层方式与依赖边界 |
| [公开契约](docs/contracts.md) / [OpenAPI](backend-app/src/main/resources/static/openapi.yaml) | HTTP 接口规范、统一响应信封与正文契约 |
| [Agent 运行说明](docs/agent-runtime.md) | 任务循环、工具目录、压缩、子 Agent 与记忆实现 |
| [测试说明](docs/testing.md) · [运维说明](docs/operations.md) | 测试矩阵、镜像运行、备份恢复与生产部署 |
| [编码规范](docs/coding-conventions.md) · [技术决策](docs/decisions/README.md) | Java 编码约定与已接受的架构决策记录 |

更多服务端专题见 [后端文档导航](docs/README.md)；编码 Agent 同时遵守 [backend/AGENTS.md](AGENTS.md)。
