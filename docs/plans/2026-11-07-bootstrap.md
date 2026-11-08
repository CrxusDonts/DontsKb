# 仓库开发基建初始化

状态：已完成本地初始化与验收。范围依据：用户要求先初始化桌面的独立后端仓库，再讨论业务架构。

## 目标与边界

建立可启动、可测试、可查阅、可验证的 Java 仓库。当前交付包含 Maven Wrapper、最小 Spring Boot
健康检查应用、测试设施、CI、开发文档、AGENTS.md、ADR 和组件资料索引。

业务模块划分、生产认证、Agent 持久化、正文处理和现有数据库接管待架构讨论。技术候选记录为 proposed；不会把本次工程骨架写成业务架构定案。仅初始化本地
Git，不提交、推送或创建远程仓库。

## 实施与验收

- [x] 工程入口：固定 Java 25、Spring Boot 4.1.2、Maven 3.9.16；测试先验证健康检查契约，再建立启动入口与配置。
- [x] 可测性：快速 HTTP/架构测试，专用 Testcontainers PostgreSQL/Flyway 测试夹具，真实 JAR 冒烟；默认测试无需 Docker 或模型凭据。
- [x] 工程检查：Spotless、Maven Enforcer、文档链接检查；CI 运行与本地相同入口。
- [x] 文档：导航、开发与测试说明、编码约定、依赖查阅地图、操作边界、ADR 模板和架构议题。
- [x] 核验：执行快速测试、完整构建、容器集成、JAR/镜像冒烟和文档检查；读取报告并记录实际限制。
- [x] 复核：独立审查一次整体交付，处理影响初始化可用性的发现。

## 重点检查

- 默认启动和快速测试不能依赖生产服务、Docker、模型密钥或真实账号。
- 容器集成缺少 Docker 时不能静默跳过；资源仅由测试创建并清理。
- 文档命令必须实际执行；未落地能力必须标明状态。
- 业务框架锁定候选版本与实际运行接入必须分开记录。
- 产物健康检查应检查真实进程，失败必须返回非零退出码并回收自身进程。

## 执行记录

- 2026-11-07：确认目标目录不存在；现有 DontsKb 工作区干净。Java 25.0.3、Maven 3.9.16、Docker 29.8.2 可用。
- 决定：使用独立目录和 codex/bootstrap-harness 分支；本次先完成基建，架构后讨论。业务依赖在资料表与 Maven
  dependencyManagement 中登记，实际应用只启用 Web/Actuator。

- 依赖源：按用户建议优先使用腾讯云 Maven 镜像；Central 作为依赖与插件补充。Maven Wrapper 分发包仍使用 Central 与固定
  SHA-256；不修改全局 Maven 设置。
- 构建修正：Spotless 的 Google Java Format 固定为兼容 Java 25 的 1.30.0；健康检查使用 Actuator 根路径与 ready
  分组，显式验证敏感端点不可访问。
- 容器冒烟实测发现端口转发建立后、应用启动前可能返回空响应；CI 使用有时间上限的 curl 重试，兼容该启动窗口，最终仍要求
  readiness JSON 精确匹配。

## 验收证据（2026-11-07）

| 检查                                                            | 实际结果                                                                                        |
|-----------------------------------------------------------------|-------------------------------------------------------------------------------------------------|
| `./mvnw -B -ntp spotless:apply verify -Pintegration`            | BUILD SUCCESS；HTTP 3 项、ArchUnit 1 项、PostgreSQL/Flyway 2 项全部通过，无跳过；生成可执行 JAR |
| `python3 -m unittest discover -s scripts/tests`                 | 3 项通过，覆盖有效链接、缺失目标与仓库外目标                                                    |
| `python3 scripts/check_docs.py`                                 | 18 个 Markdown 文件，0 个失效本地链接                                                           |
| `python3 scripts/smoke_jar.py`                                  | 实际 JAR 的 readiness/liveness 为 UP，`/env` 返回 404；自身进程已回收                           |
| `docker build -t dontskb-server:local .` 及 CI 同款容器冒烟     | 构建成功；随机本机端口 readiness 为 UP；镜像用户为 10001:10001；自身容器已停止并自动删除        |
| Python 编译、Wrapper shell 语法、YAML 解析与 `git diff --check` | 通过                                                                                            |
| 独立只读审查                                                    | 无阻断或重要问题；README 的 Python 最低版本已与开发指南统一为 3.10+                             |

验证环境：macOS、Corretto 25.0.3、Maven 3.9.16、Docker 29.8.2、Python 3.14.6。报告位于 `target/surefire-reports` 与
`target/failsafe-reports`，JAR 日志为 `target/smoke-jar.log`，容器响应为 `target/container-readiness.json`；这些均为忽略的本地产物。

GitHub Actions 已配置，其主要构建与冒烟命令在本地通过；尚未创建远程仓库或运行远程 CI。当前仅 Web/Actuator
实际运行，候选业务组件的组合兼容性、业务 API、认证、Agent 与迁移尚未验收。业务架构留待下一步讨论。本次未提交、推送或部署。
