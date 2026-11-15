# 产品 monorepo 与首次 Java 生产切换

## 当前范围

用户于 2026-11-15 授权合并两仓、测试后提交推送部署、V1 初始化、导入已转换的 20 篇正常文章并复用原 S3。实施计划见[计划](../plans/2026-11-15-product-monorepo.md)。生产 V1 和文章导入已完成；正式 HTTP 与新服务器构建发布尚待实际执行，本文不预报成功。

## 历史与目录

- 客户端来源提交 `3ef903a428522d98091ab343c5091cb51305e9c5`。
- Java 后端来源提交 `2160b57f7a4e2476d23502bfd1945a2638cfb5fc`。
- 双亲合并提交 `68fcbfe940120c4017b1b6ac3f0c7f2a0d684bde` 以 `backend/` 引入 Java 工程；两来源经 `git merge-base --is-ancestor` 确认为祖先，提交 ID 与原始历史未改写。
- 产品 Git 主分支为当前 `DontsKb/main`。旧 `DontsKb-server` checkout、本地工作树与私有产物保留，未清理；其原始历史路径仍可在来源提交中查阅。
- 博客跟踪源码由 `apps/blog` 移入 `backend/blog/frontend`；旧目录下忽略的验收、缓存与构建产物保留。包名 `@dontskb/blog` 不变，锁文件只调整 importer 与 workspace link，依赖未升级。
- 同一个提交分别构建 Java 和 Web 镜像。后端工作流只检出并传输编排脚本，服务器只读检出完整 SHA；Node/pnpm 仅在 Docker 构建阶段生成浏览器资源，JAR 携带 manifest 与资源，生产不运行 Node 或浏览器。

## 修复及红绿证据

- 同仓路径测试先确认旧兄弟 checkout 默认值、旧 blog workspace、旧 Docker COPY 不满足目标，再更新路径并通过。
- Docker 构建上下文补排除嵌套 `.local`、`target`、`dist-assets` 与私有 env；新测试先红后绿。
- Web Tunnel 端口测试先红后绿：仅监听 `127.0.0.1:${WEB_HTTP_PORT:-80}:80`，复用既有远程管理 Cloudflare Tunnel；后端仍为本地 18080。
- Maven 默认资产目录与 Vite `dist-assets` 先测试确认不一致，再修正。实际打包进一步发现 Enforcer 的规范路径校验拒绝含 `..` 的路径；测试改为工程根路径后先红，改为 `${maven.multiModuleProjectDirectory}` 后打包通过。
- 文档链接检查允许 backend 到产品根的合法链接，同时新增越界链接拒绝测试；两种情况通过。
- OpenAPI 生成命令使用根 shell 展开的绝对路径，实际生成后镜像和类型无额外差异。
- 既有 UI 测试中不支持的 `getByRole exact` 改为名称正则锚定，保持精确匹配；12 项定向测试与 Web 类型检查通过。
- 真实浏览器复跑中发现旧验收脚本仍选择已退役的“系统默认”项；改为本轮实际创建的模型名称，保留原选择回执和 task revision 断言。

## 已执行验证

- `corepack pnpm test`：9 个任务成功；其中 Web 227 文件、1651 测试通过，存在一个 Turbo 缓存任务，未将缓存称为新执行。
- `corepack pnpm check`：10 个任务成功。
- `corepack pnpm build`：8 个任务成功，3 个使用 Turbo 缓存；保留 Vite 既有 chunk 大小警告。
- 博客独立测试 34 项、类型检查及构建通过；离线 frozen lockfile 安装通过。
- `corepack pnpm test:tooling`：56 项通过。
- `python3 -m unittest discover -s backend/scripts/tests`：110 项通过。
- Java 快速 Surefire 报告：1204 项、0 failure/error、45 项原有环境门禁跳过。最初 package 在资源路径检查失败；修正后同仓生产等价 package 成功，JAR 仅含 `V1__initial_schema.sql`，博客 manifest 存在。
- `python3 backend/scripts/test_agent.py --skip-format-check`：真实专用 PostgreSQL/Redis 的 JDBC 构建及验收通过；HTTP 通过后浏览器在旧模型菜单项超时。证据 `backend/.local/agent-tests/b03bee4e6f3a`，随后 `--skip-jdbc` 仅复跑 HTTP/浏览器通过，证据 `backend/.local/agent-tests/a327ad0b4e9c`，保存 23 张截图。未跳过 JDBC 失败，未对日常库测试。
- 根文档检查 496 份、backend 检查 183 份，均 0 断链；根检查已包含后端文档，不能相加。
- 三个受影响工作流 actionlint、触碰脚本的 Biome 与 `git diff --check` 通过。
- 独立集成评审两项 Important（生成命令 cwd、显式 client-root）已修复，并经定向复查关闭。

## 生产准备与边界

- 首次只读核实业务表为 0。初始化遇到残留的旧 Node 触发器函数；核对旧迁移、签名及归属后定点删除该函数（无 CASCADE），保留扩展，再正常执行 V1。已创建 owner 并导入 20 篇；10 张表所有转换字段与 owner 映射逐字段读回一致。
- 基础设施 env 从原生产配置生成，local 与 remote 均 600、传输字节一致，未纳入 Git。模型、Tavily、E2B 业务 Key 留在设置页管理。
- 原 S3 6 个对象已实际读回，长度与 SHA256 全部匹配，未改动对象或桶策略。
- 独立组件部署锁只串行激活，不提供双镜像原子切换；最终须分别核对部署 SHA、容器健康与公网行为。
- 确定性验收使用显式合成模型/MCP；不代表真实模型、真实远程 MCP/E2B 验证。浏览器自动化不代表物理中文输入法、真机键盘、原生壳或屏幕阅读器验收。

浏览器复跑的 `report.json` 记录 31 项检查；合成模型与 MCP 已显式标识。服务连接保存/重载/清空使用真实 Java HTTP 与 PostgreSQL。

## 用户确认的服务器构建发布

用户明确选择“服务器拉代码并构建”。新链路中 Actions 不编译、不传镜像归档，只通过 SSH 触发 `deploy/release.py`；服务器独占 `source` 使用专用只读 deploy key 和官方 GitHub host key 检出完整 SHA。旧 Actions Web 镜像构建成功，旧 backend 构建因更换链路主动取消，不能当作部署成功。

- `deploy/release.py` 将 fetch、checkout、Docker build、激活纳入同一宿主锁；传递锁描述符避免重复 flock 自锁。
- source 必须有受管标记和精确 origin，拒绝脏树、未知目录和软链接；构建不写源码 checkout。
- 博客 Node → Java JDK25 → JRE25 多阶段镜像；BuildKit 缓存 pnpm store、Maven 依赖及 Wrapper，宿主不装 Node/JDK。Compose 健康后才写组件 deployed-sha，按组件清理受管历史，保留缓存和数据。
- 本地完整 ARM64 Docker 镜像构建通过（Maven 5 分 15 秒）；运行镜像 Python、UID10001、JAR 中 manifest 与两个入口的资源均核实。证据 `.local/server-build-docker/backend-retry.log`。首次失败是 Temurin 未安装 unzip，使官方 Wrapper 改下 tar.gz 却使用 ZIP 校验值；只补 unzip，未修改或跳过官方校验。
- 后端 Python 116 项、部署 Python 28 项及其 Node wrapper 2 项通过；包含真实跨进程互斥和连续 backend/Web 激活不死锁测试。
- 独立只读评审未发现尚未解决的 Critical/Important；真实服务器 AMD64 构建与公网行为仍需后续核验。

本轮首次数据库引导使用已通过真实 JDBC 验收的同源 JAR，V1 与提交 `3f1eea29` 字节一致，不开放 HTTP。导入回执记录 20 篇、2188 块、29 内链和 6 资源引用；没有移动、重传或修改 S3 对象。

## 首次生产结果

V1、owner、20 篇文章和 6 个原 S3 附件已完成真实迁入/读取核验，首次运行 SHA `6f8a013c`；前后端 Actions、容器健康、公网 readiness、完整文章与附件私有下载、生产浏览器通过。单仓 AUTO_DEPLOY 已启用，后续验收文档提交仍由服务器构建自动发布。实际命令、最初失败及恢复、Git 缓存预热与未验证边界见[生产记录](../../../backend/docs/verification/2026-11-15-java-production-cutover.md)。
