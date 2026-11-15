# Java 单仓首次生产切换核验

## 结果

2026-11-15 单产品 monorepo 已推送 main，生产在 `https://kb.ddonts.com` 恢复。首次切换源码 `6f8a013c539d3dbbfe5f3783fb3f2b50043301aa`；后续验收文档提交自动发布时，以宿主 `backend.deployed-sha`、`web.deployed-sha`、镜像 revision 和对应 Actions 共同确定当前版本。

- [后端服务器构建部署](https://github.com/CrxusDonts/DontsKb/actions/runs/43697069826/attempts/2)：success，Linux AMD64。
- [Web 服务器构建部署](https://github.com/CrxusDonts/DontsKb/actions/runs/43698508043)：success。
- API、Web、Redis 均 healthy，公网 `/health/ready` 返回 `{"status":"UP"}`。
- 单仓 `AUTO_DEPLOY=true`，main 后续推送由 Actions SSH 触发服务器检出完整 SHA、Docker 构建、健康确认后激活。部署流水线不跑测试；验证工作流独立保留。

## 数据与存储

使用已测 JAR 的一次性无 HTTP CLI 执行 V1 并初始化 owner。JAR 内 V1 与 main 源文件逐字节一致，SHA256 为 `4218eb95701ba8aa04cf187fa681388cd1773e62339e888c8d0d17b066cb2f16`。生产运行镜像再次核对，仅含 V1 且哈希相同，运行 UID10001。

首次 Flyway 拒绝非空 schema：业务表虽为 0，旧 Node 0015 迁移遗留 `invalidate_document_asset_projection()`。核对旧源码、无参 trigger 签名、dontskb 归属及非扩展对象后仅删除该函数，无 CASCADE、baseline 或 repair；保留 pg_trgm，随后 V1 正常成功。

| 表 | 实际导入行数 |
| --- | ---: |
| assets | 6 |
| knowledge_documents | 20 |
| knowledge_document_versions | 20 |
| knowledge_document_navigation | 20 |
| knowledge_tags | 1 |
| knowledge_document_tags | 1 |
| knowledge_document_blocks | 2188 |
| knowledge_document_links | 29 |
| knowledge_document_content_assets | 6 |
| knowledge_document_version_assets | 6 |

10 张表所有转换字段与新 owner 映射已通过只读连接逐字段核对。公网逐篇 GET 再次核对 20 篇 id、title、revision 和完整原生正文相等。保留当前版本快照；回收站与旧发布/会话状态未迁入。

原私有桶、6 个附件 ID、完整对象键和原始字节复用，没有上传、移动、覆盖或删除 S3 对象。原桶直接读回的长度/SHA256 与备份一致；随后通过 Java 的认证私有下载再读回 6 个对象，长度/SHA256 全部一致。未登录业务与附件均返回 401。

## 构建与实际命令

- 本地 `corepack pnpm test/check/build` 通过；Web 1651 项测试，部分跨包任务有明确 Turbo 缓存，详见[单仓报告](../../../docs/superpowers/reports/2026-11-15-product-monorepo.md)。
- 交付改动后的 `corepack pnpm test:tooling`：60/60。
- `python3 -m unittest discover -s backend/scripts/tests`：116/116。
- `python3 -m unittest discover -s deploy -p 'test_*.py'`：28/28；包括真实跨进程互斥与两个组件连续激活不死锁。
- `python3 backend/scripts/test_agent.py --skip-format-check` 的真实专用 JDBC 构建通过；修正旧模型菜单验收项后，以已验构建运行 `--skip-jdbc`，31 项 HTTP/浏览器检查通过。证据 `backend/.local/agent-tests/a327ad0b4e9c`、23 张截图。模型/MCP 为显式合成传输，数据库、Redis、SSE、认证和浏览器是真实链路。
- 后端完整本地 Docker 构建通过（ARM64）；生产 Docker 构建与两个部署 Actions 通过（AMD64）。服务器首次 Maven 构建 2 分 35 秒，持久缓存保存 Wrapper/依赖和 pnpm store。Temurin 构建阶段补 unzip，官方 Wrapper 版本/校验未改未跳过。
- 受影响 Biome、actionlint、两级文档链接与 git diff 检查通过。未将捕获到的旧断言、路径或校验失败计为通过；修正与复跑经过见单仓报告。

首次服务器 GitHub clone 过慢，受管空 checkout 用本地已推送 main 的 Git bundle 一次性预热对象缓存，再由只读 GitHub fetch 核对完整 SHA；之后仍使用正常服务器拉取。第一次运行因此主动取消，成功证据为上述 attempt2。传输临时 bundle 已删除，工作树未强制重置、未清理其他来源目录。

## 公网与浏览器证据

私有本地证据目录 `.local/monorepo-20261115` 和 `.local/production-20261115`，不进 Git：

- public-verification.json：公网 readiness、登录、20 篇正文、6 个私有附件、401、模型/会话空状态、博客缺失站点的 HTML 404。
- production-import-field-verification.json：10 表全部转换字段与 owner 读回一致。
- browser-verification.json：实际生产 Chromium 登录、导入文章加载、Agent 桌面/窄屏、模型设置、0 pageerror。
- screenshots：4 张实际生产截图；等待真实标题和欢迎内容就绪后拍摄。窄屏暗色为真实浏览器的 token 样式切换，不代表物理设备系统主题验收。trace/HAR 关闭，不保存会话 token 或密码截图。

密码和部署 env 不写入报告或 Git；新 owner 的初始凭据只保存在本人电脑的权限 600 私有交付文件中。基础设施 env、加密主密钥与只读仓库密钥在宿主 shared 私有目录，跨部署保留。

## 未验证边界

- 生产模型列表为空，模型、Tavily、E2B 的业务 Key 需在设置页配置；未自动复制本地 Key，未调用真实模型或真实远程 MCP/E2B。
- 未恢复旧博客发布状态；缺失站点正确显示 404，未发布私有文章来冒充博客验收。
- 未验收物理中文输入法、真机软键盘、原生壳或屏幕阅读器。
- 两组件串行激活，不能保证原子切换；最终必须分别核对两份部署 SHA。

## 后续登录名增量

本人要求维护既有账号后，增加 `V2__account_username_at_sign.sql`，只为现有用户名规则加入 `@`；V1 原文件和 checksum 保持不变。同步应用校验、OpenAPI、生成镜像与类型。该变更不增加邮箱注册或验证邮件，不改变初始化密码策略。Identity/common 35 项测试及真实 PostgreSQL 的用户名迁移 1 项、基线/下一增量 2 项通过；迁移验证旧账号整行不变、唯一性和非法输入仍受约束。实际凭据维护针对既有 owner ID，不创建新账号或重新导入文章，真实账号名与密码不纳入仓库。
