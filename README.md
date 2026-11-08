# DontsBackend

个人应用后端，知识库是首个业务应用。当前桌面目录仍为 `DontsKb-server`；项目坐标、Java 包与产物已采用中性名称，未创建远程仓库。

已实现账号与设备会话、原生正文保存、幂等创建、页面树、收藏与最近访问、全局搜索、历史与检查点、回收站、标签、偏好、私有附件、收集及材料整理、快照发布，以及
Markdown/HTML/ZIP 工作区交换。正文 v4直接保存现有编辑器的完整 Tiptap
JSON；表格、任务、折叠、媒体和布局按版本化契约校验，资源与历史随正文事务提交。现有客户端的非Agent基本链路已接入Java并完成本地验收；范围与证据见[迁移范围](docs/plans/2026-11-07-non-agent-migration.md)
，通用个人 Agent 已实现阶段1问答切片，生产入口仍关闭；见[运行边界](docs/agent-runtime.md)。

工程为 Maven 八模块、单 Spring Boot 应用部署：`common` 提供纯错误约定、共用 DTO 与统一 JSON；`identity` 管理身份与账号偏好，
`asset` 管理私有资源，`knowledge` 管理知识库及导入导出，`capture` 管理收集材料，`blog` 管理博客，`agent` 管理问答会话、权威任务和执行协调；
`backend-app`
负责组装及全局搜索编排。模块内按职责分层、层内按功能分包，边界取舍见 [ADR 0013](docs/decisions/0013-consolidate-business-modules.md)
。Java 25、Boot 4.1.2、MyBatis-Plus、Sa-Token、PostgreSQL 与 Redisson 已实际接入。新系统不兼容旧库或旧协议。HTTP 和持久化通过同一不可变
Jackson 3 mapper 处理 JSON，业务代码统一使用 `JsonUtils`；业务特有 DTO 保留在所属模块。

## 快速开始

需要 JDK 25、Python 3.10+ 和可用 Docker。使用仓库 Maven Wrapper；依赖优先腾讯云，Central 补充。

```bash
./mvnw verify
python3 scripts/dev.py up
python3 scripts/dev.py init-user owner
python3 scripts/dev.py run
```

与现有客户端一起运行时，完成中间件和账号初始化后用以下入口替代单独`run`：

```bash
python3 scripts/workspace.py --client-root /absolute/path/to/DontsKb
```

默认Web为localhost:5173、Java为127.0.0.1:8080、Astro reader为127.0.0.1:
4321。入口先检查端口，冻结JAR、构建reader，再等待三个服务就绪；Ctrl+C仅停止本次应用进程，保留中间件与数据。客户端仓库的
`corepack pnpm dev`也调用此入口，可用`DONTS_BACKEND_ROOT`指定后端目录。

`up` 为当前仓库生成隔离的 Compose 项目标识和随机中间件密码，保存在忽略的 `.local/development.env`，文件权限为
600，重复运行不覆盖凭据。PostgreSQL / Redis / S3 兼容服务分别映射到本机回环 15432 / 16379 / 19000。对象存储使用 SeaweedFS
4.52，新增随机凭据独立保存在权限为 600 的 `.local/assets.env`；已有 `.local/development.env` 保持原样，`up` 会补齐服务并初始化私有桶。
`init-user` 交互输入账号密码，不通过启动参数传递；已有账号会拒绝初始化，不覆盖密码。

应用默认监听 `127.0.0.1:8080`。`GET /health/ready` 检查应用、数据库和 Redis。停止应用使用 Ctrl+C；
`python3 scripts/dev.py down` 停止本仓库开发服务并保留数据卷。

默认没有账号和密码，不开放 HTTP 注册。登录取得不透明 Bearer 会话凭据，有效期 12 小时；会话通过官方 Sa-Token Redisson 适配保存在
Redis，共享限流使用 Redisson RRateLimiter。对外使用需要
HTTPS，敏感响应不缓存。配置、初始化和依赖说明见[开发指南](docs/development.md)。

## 验证

```bash
./mvnw test
./mvnw verify -Pintegration
python3 -m unittest discover -s scripts/tests
python3 scripts/check_docs.py
# 需要已安装依赖的现有客户端checkout；不读取其.env，不启动旧后端。
python3 scripts/test_client.py --client-root /absolute/path/to/DontsKb
```

快速测试不需要 Docker。integration 用 Testcontainers 自建 PostgreSQL / Redis / SeaweedFS，运行真实 JAR 的 HTTP
链路、搜索归属/字面匹配、历史恢复、页面树移动及并发成环拒绝、修订冲突、回滚、重启与会话撤销、回收站/标签/附件跨功能场景，并使用正式
Dockerfile 构建临时应用镜像进行真实启动验收。测试只回收自身资源，不连接开发 Compose 或已有数据库。上述为可执行场景与命令，是否通过以本次执行报告为准。

可执行产物：`backend-app/target/donts-backend.jar`。构建本地镜像：

```bash
docker build -t donts-backend:local .
```

## 查阅

- [文档导航](docs/README.md)、[AGENTS.md](AGENTS.md)
- [开发指南](docs/development.md)、[测试说明](docs/testing.md)、[开发规范](docs/coding-conventions.md)
- [HTTP 与正文契约](docs/contracts.md)、[OpenAPI](backend-app/src/main/resources/static/openapi.yaml)
- [基础搜索](docs/features/search.md)、[文档历史与恢复](docs/features/document-history.md)、[页面树](docs/features/document-tree.md)
- [回收站](docs/features/trash.md)、[标签](docs/features/tags.md)、[私有附件](docs/features/assets.md)
- [富文本正文](docs/features/rich-content.md)、[Markdown预览与导出](docs/features/markdown.md)、[正文资源与历史保护](docs/features/content-assets.md)
- [架构现状](docs/architecture.md)、[依赖资料](docs/dependencies.md)、[技术决策](docs/decisions/README.md)
- [实施记录](docs/plans/2026-11-07-knowledge-first-slice.md)

本次非Agent基本迁移已完成本地验收，见[验收记录](docs/verification/2026-11-07-java-migration.md)
。模块收敛已完成本地验证，提交状态以Git记录为准；未推送或部署。

正常附件采用后端预签名、客户端直传S3和后端确认发布；恢复、CORS配置与本地实际验证见[附件契约](docs/features/assets.md)及[直传验收记录](docs/verification/2026-11-08-presigned-asset-upload.md)。
