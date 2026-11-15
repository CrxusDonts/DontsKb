# 2026-11-14 E2B 用户评审修复

按用户提供的评审修复当前两仓库代码，保留已有未提交实现。不提交、推送、合并或部署；不操作日常数据库，不覆盖环境文件。对应[修复计划](../superpowers/plans/2026-11-14-agent-sandbox-review-fixes.md)与[沙箱专题](../features/agent-sandbox.md)。以下证据属于本次重跑，初版报告只保留历史。

## 修复与红绿

私有日志目录为服务端 `.local/e2b-review-fixes-20261114/`，各独占 PG/S3/HTTP/远端验收另有运行 ID。测试夹具编译/缺字段错误均单独保留，不冒领为目标缺陷的红。

| 问题 | 红证据 | 修复及绿证据 |
| --- | --- | --- |
| 渲染清理覆盖主异常；DELETE 丢响应 | `render-red.log` 3 项目标失败 | 保留主异常与安全 suppressed，DELETE 后 GET404；`render-style-green.log` |
| 工具异步致命错误被框架吞掉 | `fatal-tool-red-confirmed.log`；`shell-skill-red.log` 的真实 shell 路径均请求第二次模型、保存伪 ToolResult | Sandbox 锁存、状态保存与模型前重验；`workspace-skill-followups-green.log`，原 unknown 原因保留；派发前取消/未知重放另有 `pre-dispatch-fatal-red.log` 2 项红→`pre-dispatch-fatal-green.log`（总 6 项） |
| 恢复复活已删文件；写前快照错位 | `workspace-red.log` 6 项；`workspace-followups-red-executed.log` 4 项 | Optional 区分空快照，跳过 reuse；write/edit/load 成功后快照、失败不报成功；当前任务材料读取；缺失字节明确 blocker |
| 随机 assetId 对确定性键冲突，未知 PUT 损坏被吞，恢复虚假 stored | `asset-safety-red.log`；真实 PG/S3 `53dab0615f30` 7 项全红 | V46 原子唯一声明与结算，真实字节核实；`173eed3432ec` 7 项全绿；最新性能全类 `3e5b2db05422` 8 项通过 |
| 历史重复扫描与检查点保护竞态 | 单行清理 `checkpoint-batch-red.log`；`5010f245b0ef` 真实竞态/metric/ID 失败；旧扫描回退 `b829f2e2f781` 实际访问 10001 行 | V46 pending 部分索引，EXPLAIN 仅访问 pending 索引（0 历史行）；V47 行锁重验/expiring 领取；`0ead4ee5597c` 4 项、`checkpoint-batch-green.log` 通过 |
| 技能升级/重新启用闭环 | `skill-http-red.log` 命名查询为空；`skill-ui-red.log` 4 项目标失败 | 有界本人 name 查询含 revoked；UI 固定修订，409 手动重读，未知操作原样重试；`skill-ui-green.log` 7 项、HTTP 定向通过 |
| 超长 starter 重放/错误状态文案 | `composer-red.log`；`task-state-ui-red-corrected.log` 5 项 | 消费被拒 starter，手改清提示；7 态真实标签；`composer-green.log`、`task-state-ui-green.log` |
| 标准构建样式/契约/本地产物 | `style-red.log`；首次类型检查明确缺 required 字段 | ReasoningTextTranslator 命名 Builder；Skill 413/no-store 与 codeArtifacts required，正式生成镜像/类型/CLI；嵌套 .DS_Store 与 Bun 文件只忽略不删除 |

V46 新增目的地声明、上传状态与待处理索引，历史重复声明保留 conflict 记录，不删除数据；V47 新增清理领取/索引/严格 budget metric 和调用 ID 列宽。V1–V45 均未改写。Repository 批量查询消除 N+1，原子 SQL 保证登记/结算，远端调用不放进事务。SecureRandom 复用；技能锁显式禁用查询缓存。

## 技术裁决

- `asset.api.placement` 是已确认的纯 JDK 值契约。保留统一位置规则，不为分层偏好复制或迁包。公开 HTTP 不接受 placement 对象；模型文件路径由 CodeArtifactFile 校验并映射 INVALID_INPUT，公开上传的受控位置由服务端构造。保留构造器 IAE 语义。
- 七天临时对象不加入不可变 assets 的长期备份保证。实际缺失检查点映射 workspace_checkpoint_unavailable，过期或清理中不能回退旧文件；正式源码/结果仍参与原联合备份。
- 文件成功后立即保存检查点优先保障框架与工作区一致。当前没有承诺合并所有文件写快照；仍有每次成功修改一次快照的成本，tar/文件总量受既有限额约束。
- MyBatis 技能锁按既有规范显式禁用缓存，以真实事务发布/撤销回归检查行为；当前事务边界不会保留跨事务一级缓存，不虚构这类缺陷的红。SecureRandom 复用通过既有 nonce/密封安全回归，未模拟 Linux 低熵环境。
- 不改变生产能力开关，不恢复主机浏览器/Node/用户代码。真实外部 MCP、真机、物理中文输入法、原生壳和屏幕阅读器不由本轮浏览器或远端测试推断。

## 实际验证

本次最终 Java JAR SHA256 为 `8e3d2b93d514425ebe84b93b133ebd31e3e8d952dc5a701c4efe2281d26c7ee9`。日志以真实退出码和本轮运行目录为准，不从 target 的历史 XML 推断当前结果。

| 实际执行命令 | 输出与结果 |
| --- | --- |
| `./mvnw verify` | 最终 `verify-final.log`：`BUILD SUCCESS`，811 项注册、778 项实际执行、33 项专用环境测试跳过，0 失败/错误；没有排除样式测试 |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb` | 最终 `28c1c1cc70c4`：`Agent deterministic transport acceptance passed`；标准 `-Pagent-integration verify`，真实 JDBC 37 项（22+3+1+11），合计 848 项注册/815 项实际执行/33 项专用环境跳过、0 失败/错误；完整 HTTP/鉴权 SSE/Chromium 通过；提供方明确为合成模型/MCP |
| `python3 scripts/test_agent_sandbox.py --database-only --test-class AssetSafetyPersistenceTest` | `a1551c52a263`：8 项真实 PG/S3，0 失败/错误/跳过；`orphan-query-plan.json` 只访问 `asset_unsettled_run_uploads`，正常历史访问行数 0 |
| 同入口 `--test-class SandboxSafetyPersistenceTest` | `8b5ad839fd42`：4 项真实 PG/S3，0 失败/错误/跳过 |
| `python3 scripts/test_agent_sandbox.py --client-root /Users/donts/Desktop/DontsKb` | `988c0b0c63f8`：真实 PG/S3 与无配置 HTTP/浏览器通过；不冒领远端执行或真实模型 |
| 同入口 `--real-e2b --env-file /Users/donts/Desktop/DontsKb-server/agent-model.env` | 最终 `5c5a260e4c78`：16 条 HTTP/远端/S3/SSE/浏览器检查通过，11 个原操作，远端清理 `verified=true, forced=0`；模型为确定性 Responses fixture |
| 同入口 `--real-e2b --real-model --skip-browser --env-file /Users/donts/Desktop/DontsKb-server/agent-model.env` | 最终独立重测 `a232da448bfe` exit 0，同一最终 JAR，`modelVerified=true, syntheticModel=false`；真实发布/重启/跨会话固定版本复用/SSE，2 个原操作清理 `verified=true, forced=0`；浏览器证据取前行，不用合成提供方冒领模型质量 |
| `./mvnw -q -pl agent -am -Dtest=ArtifactRuntimeTest,E2bRemoteLifecycleTest -Dsurefire.failIfNoSpecifiedTests=false test` | 仅对本次子进程传入 `E2B_RENDERER_TEST=true` 与私有 Key/固定模板；最终 `renderer-release.log` exit 0，4+2 项真实渲染/生命周期、0 跳过，XML 立即复制入本轮证据目录 |
| `./mvnw -q -Pintegration -Dit.test=MaintenanceIT -Dfailsafe.failIfNoSpecifiedTests=false verify` | `maintenance-release.log` exit 0，快速测试与完整源备份/空目标恢复校验；本轮 MaintenanceIT 2 项、45.42 秒，0 失败/错误/跳过 |
| `corepack pnpm --filter @dontskb/web test` / `check` / `build` | `202 passed` 文件、`1421 passed` 测试；类型检查和构建 exit 0，保留既有大 chunk 提示与 jsdom navigation 提示 |
| API-client `test` / `check`，CLI `test` / `check` | 17 / 43 项通过，类型检查 exit 0 |
| `corepack pnpm --filter @dontskb/api-client backend:generate --source /Users/donts/Desktop/DontsKb-server/backend-app/src/main/resources/static/openapi.yaml`；`node apps/cli/scripts/generate-java-content-schema.mjs` | 正式生成，二次运行摘要无漂移、镜像与权威 OpenAPI 字节相等；`generated-drift.json` |
| `corepack pnpm exec biome check --write <本轮14个文件>` | `Checked 14 files. Fixed 7 files.`；包含要求的 java-acceptance.mjs/java-extension-acceptance.mjs；最终对全部触碰的 TS/TSX/MJS 及指定脚本 check 无改动 |
| `python3 -m unittest discover -s scripts/tests` | `Ran 45 tests` / `OK` |
| 服务端 `python3 scripts/check_docs.py`；客户端 `corepack pnpm check:docs` | 130 / 284 个 Markdown，0 本地断链 |
| 两仓库 `git diff --check` | 无空白错误；没有提交、推送或部署 |

真实 E2B 的本次中断恢复检查：先正常加载已发布 v1，创建 helper.py，再删除它、将 requirements.txt 改名为 deps.txt，write_file 成功后持久 marker.txt 检查点。强杀本次 JVM，等原实例 GET404 且 PG closed，再显式同 revision 继续。新的真实 E2B 执行 `test ! -f helper.py && test ! -f requirements.txt && test -f deps.txt && cat marker.txt` 成功，工作区没有重装载旧 reuse。该检查验证工作区，不宣称保留了被中断进程的内存。

## 失败与未验证边界

- `97eb648cab83`：新增验收在旧实例尚未回收时过早 resume，任务返回 sandbox_owner_busy；本次测试兜底清理 1 项，不能算产品清理通过。
- `6e1c77d2753e`：合成恢复脚本重复初始化旧文件调用，检查点操作被拒并阻塞，清理 forced=0。修正脚本的恢复步骤优先级后，由最终 `5c5a260e4c78` 验证；没有放宽断言，也没有为通过而自动重派未知命令。
- `fd4baf1c97f2`：既有检查点测试夹具在任务仍 running 时期待删除；加强运行态保护后该期待不成立。将真实 `tasks.finish` 移到清理之前，原删除/审计断言保留，`988c0b0c63f8` 通过。
- 真实模型 `758db6d15c49` 在本轮较早的 `7d990c…` JAR 完成真实模型/E2B/S3 发布、跨 JVM/会话复用和 SSE，2 个原操作均 forced=0；不能冒领为最后边界锁存改动后的模型验证。
- 最终 JAR 的真实模型 `b97a5682f873` 在普通未授权执行场景等待任务终态 90 秒超时，尚未创建沙箱（原操作 0）；现有证据不能区分提供方耗时、传输与任务收尾延迟。同一最终 JAR 独立重测 `a232da448bfe` 通过，2 项原操作产品清理 forced=0；不能据此宣称首次超时的根因已消除。
- 尚未执行真实外部 MCP、真实设备软键盘/物理中文输入法、原生壳、屏幕阅读器或完整 OS/内核攻击与提供方故障 SLA 验收。浏览器窄屏、合成模型/MCP 和确定性失响应测试分别只证明自己的边界。

## 截图与保留

本次真实流程的 11 张 Chromium 截图保存在独立目录，没有替换初版历史证据。已人工查看核心画面：

- [同名 v1→v2 升级](2026-11-14-agent-sandbox-review/code-skill-upgrade.png)、[撤销后重新启用](2026-11-14-agent-sandbox-review/code-skill-reactivate.png)
- [超长草稿拒绝后手工恢复](2026-11-14-agent-sandbox-review/code-composer-oversize-recovered.png)、[任务详情的 closed 状态](2026-11-14-agent-sandbox-review/code-details-closed.png)
- [桌面结果](2026-11-14-agent-sandbox-review/code-desktop-light.png)、[真实 PNG](2026-11-14-agent-sandbox-review/code-image-output.png)、[长源码滚动](2026-11-14-agent-sandbox-review/code-long-source.png)
- [390px 浅色](2026-11-14-agent-sandbox-review/code-narrow-light.png)、[390px 深色](2026-11-14-agent-sandbox-review/code-narrow-dark.png)、[统一设置](2026-11-14-agent-sandbox-review/code-skill-settings.png)、[版本冲突恢复入口](2026-11-14-agent-sandbox-review/code-version-conflict.png)

生产 Agent 两项开关保持 false。初始未提交迁移 V40–V45 字节未变；V46/V47 只做增量，本地产物通过忽略规则保留，没有删除。最终凭据扫描与差异核查记录在本轮私有证据目录。


最终只读 E2B 控制面核对 HTTP 200：本轮 30 个原操作剩余实例 0，没有执行额外删除。`credential-audit.json` 包含私有 Key 与独立状态主密钥的扫描，0 明文命中；`generated-drift.json` 证明正式生成无漂移。
