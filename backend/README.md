# DontsKb Java 后端

位于完整产品仓库的 `backend/`，基于 Java 和 Spring Boot 的个人应用后端，为知识管理、材料收集、内容发布和个人 Agent 提供统一的服务与数据能力。

项目采用 Maven 多模块组织，按业务划分模块，以单个应用部署。知识库是首个核心应用，个人 Agent 作为独立业务模块接入。

[快速开始](#快速开始) · [项目结构](#项目结构) · [开发与测试](#开发与测试) · [文档](docs/README.md)

## 主要功能

- **知识库**：富文本正文、页面树、标签、收藏、最近访问与搜索，支持版本历史、检查点和回收站。
- **材料收集**：收集箱、网页预览、材料整理与批量操作。
- **内容发布**：将文档发布为公开快照，支持私有草稿与发布撤回。
- **导入导出**：支持 Markdown、HTML 与 ZIP 工作区交换，导入前可预览。
- **账号与附件**：账号认证、设备会话、账号偏好，以及基于 S3 的私有附件和预签名直传。
- **个人 Agent**：基于 AgentScope Java 2 的会话、知识问答、研究、内容审批、MCP 连接与个人记忆。

正文以版本化 Tiptap JSON 为权威格式，Markdown 用于导入导出。Agent 的可用性由账号模型与服务配置决定，本地配置与已验证范围见 [Agent 运行说明](docs/agent-runtime.md)。

## 技术栈

| 领域 | 技术 |
| --- | --- |
| 语言与框架 | Java 25、Spring Boot 4.1 |
| 数据存储 | PostgreSQL、MyBatis-Plus、HikariCP、Flyway |
| 会话与缓存 | Sa-Token、Redis、Redisson |
| 对象存储 | S3 协议、AWS SDK v2；本地使用 SeaweedFS |
| AI 与 Agent | AgentScope Java 2 |
| JSON 与内容处理 | Jackson 3、CommonMark、jsoup |
| 日志 | SLF4J、Logback |
| 测试与质量检查 | JUnit、Mockito、Testcontainers、ArchUnit、Checkstyle、Spotless |

依赖版本以 [pom.xml](pom.xml) 为准，使用方式与官方资料见[依赖指南](docs/dependencies.md)。

## 快速开始

### 环境要求

- JDK 25，确保 `JAVA_HOME` 指向该版本。
- Python 3.10+。
- Docker 与 Docker Compose，Docker 服务已启动。

使用仓库自带的 Maven Wrapper，无需另行安装 Maven；依赖优先通过腾讯云镜像下载。

### 启动后端

在产品仓库的 `backend/` 目录依次执行：

```bash
# 构建、运行快速检查并生成可执行 JAR
./mvnw verify

# 启动 PostgreSQL、Redis 和 S3 兼容存储
python3 scripts/dev.py up

# 首次使用时创建账号，按提示输入密码
python3 scripts/dev.py init-user owner

# 启动后端
python3 scripts/dev.py run
```

没有默认账号或密码；`owner` 是示例用户名，可替换为自己的用户名。密码至少 12 个字符，已有账号无需再次初始化。

启动后，服务地址为 `http://127.0.0.1:8080`。在另一个终端检查应用、数据库与 Redis 是否就绪：

```bash
curl --fail http://127.0.0.1:8080/health/ready
```

当前 [V1 初始 schema](backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 仅支持全新空数据库；2026-11-22 经用户明确授权在旧 V1–V67 归并基础上清理 10 张零调用历史表与废弃列/约束，并将 V1–V13 归并为单一基线，后续变更从 V2 起增量追加。已应用旧链的开发库不能直接运行当前版本，也不会自动 repair、修改 Flyway history 或清库；新库与文章导入边界见[运维说明](docs/operations.md#新-v1-基线与文章迁入)。

开发脚本自动生成本地中间件凭据，保存于 Git 忽略的 `.local/` 目录，重复启动保留已有配置与数据。手工配置、端口调整和 IDE 调试见[开发指南](docs/development.md)。

按 `Ctrl+C` 停止后端；停止开发中间件并保留数据卷：

```bash
python3 scripts/dev.py down
```

### 与客户端一起运行

完成上述构建、中间件与账号初始化后，使用以下命令替代单独启动后端：

```bash
python3 scripts/workspace.py --client-root /absolute/path/to/DontsKb
```

将路径替换为已安装依赖的产品仓库根目录，也可从产品根运行 `corepack pnpm dev`。该命令启动后端（8080）和 Web（5173）；博客 HTML 由 Java 模板渲染，浏览器资源与模板按同一提交打包；客户端环境要求见[测试与联调说明](docs/testing.md)。

## 项目结构

```text
.
├── common/        # 共用错误、响应类型与 JSON 支持
├── identity/      # 账号、设备会话与偏好
├── asset/         # 私有附件与对象存储
├── knowledge/     # 知识库、正文、历史及导入导出
├── capture/       # 收集箱与材料整理
├── blog/          # 博客发布、模板、公开快照与 frontend/ 浏览器资源
├── agent/         # 个人 Agent、任务与工具集成
├── backend-app/   # 应用启动、模块组装、全局搜索与数据库迁移
├── scripts/       # 开发与验收入口；acceptance/agent 为内部场景包
└── docs/          # 开发文档、公开契约与技术决策
```

业务模块内按需采用 DDD 分层，层内按功能分包；模块通过公开 API 协作。结构与依赖边界见[架构说明](docs/architecture.md)。

## 开发与测试

| 命令 | 用途 |
| --- | --- |
| `./mvnw test` | 快速功能回归、架构与协议测试，无需 Docker 或模型密钥 |
| `./mvnw verify` | 快速测试、质量检查与 JAR 打包 |
| `./mvnw verify -Pintegration` | 加跑 Testcontainers 集成测试、真实 JAR HTTP 与镜像启动验收，需要 Docker |
| `python3 -m unittest discover -s scripts/tests` | 开发与验证脚本测试 |
| `python3 scripts/check_docs.py` | 本地文档链接检查 |

脚本分类与入口见[脚本导航](scripts/README.md)。集成测试自行创建临时中间件，无需提前执行 `dev.py up`。测试选择、环境隔离与客户端验收见[测试说明](docs/testing.md)。

构建产物为 `backend-app/target/donts-backend.jar`。本地构建容器镜像（从 `backend/` 执行，使用产品根上下文）：

```bash
docker build -f deploy/Dockerfile -t donts-backend:local ..
```

镜像配置与运行方式见[运维说明](docs/operations.md)。

## 文档

| 文档 | 内容 |
| --- | --- |
| [开发指南](docs/development.md) | 环境、配置、启动与调试 |
| [架构说明](docs/architecture.md) | 模块职责、分层与依赖边界 |
| [公开契约](docs/contracts.md) / [OpenAPI](backend-app/src/main/resources/static/openapi.yaml) | HTTP 接口、统一响应与正文格式 |
| [编码规范](docs/coding-conventions.md) | 命名、注释、封装、表达式与并发约定 |
| [依赖指南](docs/dependencies.md) | 组件版本、用法与官方资料 |
| [测试说明](docs/testing.md) | Mockito 回归、Testcontainers 与客户端验收 |
| [Agent 运行说明](docs/agent-runtime.md) | 模型配置、功能开关与运行边界 |
| [运维说明](docs/operations.md) | JAR、镜像、存储与部署配置 |
| [技术决策](docs/decisions/README.md) | 已接受的架构与技术取舍 |

完整专题见[文档导航](docs/README.md)。参与开发前阅读[贡献说明](CONTRIBUTING.md)；编码 Agent 同时遵循 [AGENTS.md](AGENTS.md)。
