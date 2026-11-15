# 生产流水线初始化验证

[生产部署说明](../production-deployment.md) · [实施计划](../superpowers/plans/2026-11-15-production-pipelines.md)

## 实际完成

- 创建 `CrxusDonts/DontsKb-server` 私有仓库并配置本地 origin；尚未推送源码，首次推送应建立 main。
- 两仓库创建 production 环境、部署变量和专用 SSH 秘密，`AUTO_DEPLOY=false`；专用受限 SSH 密钥实际连接验证通过，本地临时私钥已删除。
- 后端新增 deploy 工作流、JRE/Node/Python 运行镜像、Java/Redis Compose 和激活脚本；客户端新增 Web/博客材料构建、Compose 和激活脚本。
- 部署不跑测试，PR/手动验证独立；Maven/Wrapper 和 Docker GHA 缓存配置已纳入。按用户后续要求，流水线复用 `.mvn/settings.xml` 的腾讯云优先、中央仓库回源配置，取消 CI 强制中央仓库的独立 settings。
- 不保留本机历史版本，不自动回退。成功后清理旧受管版本及当前传输包；共享博客产物、数据库、卷和附件排除在外。

## 本轮命令与结果

| 命令或检查 | 本次结果 |
| --- | --- |
| `python3 -m unittest discover -s scripts/tests` | 102 项通过，含后端激活7项 |
| 客户端 `python3 -m unittest discover -v -s deploy -p test_activate.py` | 8 项通过 |
| 客户端 `node --test tests/tooling/*.test.mjs` | 51 项通过 |
| `./mvnw -B -ntp -pl backend-app -am -Dmaven.test.skip=true -Dspotless.skip=true -Dcheckstyle.skip=true package` | BUILD SUCCESS，无测试执行 |
| `docker build --platform linux/amd64 -f deploy/Dockerfile ...` | 后端镜像构建通过 |
| 客户端 `docker build --platform linux/amd64 -f apps/web/Dockerfile ...` | Web 镜像构建通过，包含 TypeScript 编译 |
| 同 Dockerfile 的 `--target blog-export --output type=local,...` | 博客 workspace/依赖包实际生成 |
| Java 生产镜像内 `--network none`、UID10001、按 Worker 白名单清空环境后运行博客 build | 实际产出 blog-preview/index.html；没有 npm 网络或真实模型 |
| 两份 `docker compose ... config --quiet` | 通过；只使用本次临时占位配置 |
| 两仓库新增/修改工作流 `actionlint` | 通过，包含 shellcheck 检查 |
| Web 镜像内 `caddy validate --config /etc/caddy/Caddyfile` | Valid configuration |
| 触碰的客户端 JS 测试 `biome check` | 通过 |
| 服务端 `python3 scripts/check_docs.py` 与客户端 `corepack pnpm check:docs` | 零本地断链 |
| 两仓库 `git diff --check` | 通过 |

日志和不含凭据的结果在 `.local/production-pipeline/`；博客构建材料包生成尺寸及 SHA256 记录于 results.json。临时验证容器和卷只清理本次创建者。

独立只读代码评审未发现可证明的 Critical/Important，复核了清理边界、部署/博客锁与失败路径；按评审建议补充实际 root 部署账号前提。该评审未独立重跑上述测试。

## 红绿与实测发现

新增激活测试先因能力未实现而红；实现后验证损坏包/错误 SHA/缺少新环境不派发 Docker、健康失败不写成功标记、无自动回退、同日历史版本全部清理、共享用户数据不变。博客材料不完整时先保持未发布，纠正包后可以重试。

真实容器检查发现并解决了：浮动 JRE 基础镜像 Ubuntu26.04 在本机 x86 模拟环境中无法解包，生产镜像固定到 Noble；搬迁 workspace 触发 pnpm 默认重装，生产副本禁用隐式安装并通过断网构建；非root用户 HOME 不可写，为运行用户配置 HOME/预装缓存；Astro 临时目录与输出跨挂载 rename 失败，TMPDIR 改为与输出同一挂载。

客户端工具回归首轮50/51，旧断言读取已退役的 apps/blog/Dockerfile。按当前单 Web 镜像/博客材料设计将其目标同步为 deploy/compose.yaml，保留禁止 Node 业务后端的断言，复跑51/51。

## 尚未验证/执行

没有提交、推送、GitHub Actions 实际执行、GitHub 缓存冷热命中测量、新生产库初始化/文章导入、公开入口切换或真实模型调用。远端只新增了 Actions SSH 授权，四个旧生产业务容器仍健康运行，新18080/18081端口未占用。

正式启用前按部署说明先完成新库与配置，审核提交源码，推送 main；首次显式部署及公网验证通过后再启用两端 AUTO_DEPLOY。本文本地验证不代表生产迁移或部署已经完成。
