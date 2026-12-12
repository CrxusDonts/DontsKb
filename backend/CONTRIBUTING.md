# 后端开发与交付说明

[全仓首页](../README.md) · [全仓文档中心](../docs/README.md) · [后端首页](README.md) · [后端文档](docs/README.md) · [后端 Agent 约定](AGENTS.md)

开始改动前先阅读 [backend/AGENTS.md](AGENTS.md) 与根 [AGENTS.md](../AGENTS.md)。从具体问题或验收行为出发，核实相关代码、公开契约（[OpenAPI 3.1](backend-app/src/main/resources/static/openapi.yaml)）和已接受的 ADR，再做最小范围实现。

## 日常流程

1. 检查 `git status --short`，保留无关修改与本地产物；阅读对应专题与 [依赖与官方资料](docs/dependencies.md)。
2. 遵循 [开发规范](docs/coding-conventions.md)，对行为变更补充聚焦的自动化测试。
3. 按 [测试与可测性](docs/testing.md) 选择对应验证入口：
   - 快速回归与格式/架构检查：`./mvnw test`
   - 真实 JAR 与容器验收：`./mvnw verify -Pintegration`
   - 文档链接检查：`python3 scripts/check_docs.py`（根目录同步执行 `corepack pnpm check:docs`）
4. 修改公开 HTTP 契约后，在仓库根目录同步生成 `@dontskb/api-client`：
   ```bash
   corepack pnpm --filter @dontskb/api-client backend:generate --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"
   ```
5. 同步受影响文档，涉及重大技术取舍时在 [ADR 索引](docs/decisions/README.md) 中新增决策记录。
6. 交付前运行 `git diff --check`，如实报告本次执行的命令、结果与未验证边界。

本地单测、可执行 JAR、Docker 镜像与生产部署属于不同层级的证据；未执行的检查须说明原因，历史报告不能冒充本次重跑。

## 提交与评审

提交信息遵循全仓 [中文 Conventional Commits](../docs/commit-convention.md)，格式为 `类型(范围): 中文说明`（例如 `fix(backend): 修正附件直传票据过期检查`），常用类型为 `feat`、`fix`、`refactor`、`test`、`docs`、`build`、`ci`、`chore`。

提交、推送与生产变更均按当前授权分别执行。评审说明应写明具体问题、行为变化、执行的验证命令及数据或兼容性影响。

## 文档维护

跨端流程和接口样例按[全仓文档维护指南](../docs/documentation.md)与服务端契约一起核对。

- `README.md` 负责入口与导航；专题文档描述当前生效行为与硬边界；ADR 记录技术取舍。
- 跨文档信息坚持单一信源，修改同一事实时更新唯一权威正文，其余位置以相对链接指向。
- 新增后端文档须同步收录至 [后端文档导航](docs/README.md) 并确保符合 Spotless Markdown 格式（无行尾空格、末尾单换行）。
