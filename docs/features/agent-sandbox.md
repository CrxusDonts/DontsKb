# E2B 代码执行与可复用作品

Agent 根据任务需要调用远端文件与执行工具，首次实际使用才创建环境，同一任务后续步骤复用。用户只提交目标与材料，输入框没有执行模式开关。普通问答不创建沙箱；执行服务缺项只在实际调用时产生任务阻塞，不阻止普通问题提交。源码、环境说明、资源和结果作为固定版本保存到私有 S3；沙箱销毁后，从已发布版本重建工作区，无需重新生成原脚本。

本功能位于现有 Java 单体的 agent / asset 模块。业务服务器不运行 Node、浏览器、用户代码或渲染 Docker；Mermaid / draw.io 作为预置脚本模板，和 Python/Node 共用同一份 E2B 环境与执行入口。Web、原生壳复用同一 API；生产 Agent 入口和通用沙箱配置默认关闭。

## 使用流程

1. 新建任务，沿材料菜单选择知识文章、收集卡片或已保存代码作品。服务端冻结已保存的正文和版本；Web 首版不新增本地文件选择器，API 支持最多五个本人 `inputAssetIds`。
2. Agent 在离线 E2B 工作区编写、运行及修正代码。Python 模板提供 numpy、pandas、matplotlib、Pillow，另有 Node；不允许任意联网安装依赖或公开服务端口。
3. Agent 调用 `prepare_code_artifact` 冻结清单，逐文件 `deliver_artifact`，最后 `commit_code_artifact`。上传和命令退出成功都不代表已发布；只有产品回执代表已保存。
4. 作品卡展示版本和执行状态，可查看源码、依赖及结果，下载原字节。PNG 预览先验证摘要和尺寸；HTML / SVG 只显示文本。源码预览有长度上限，下载保留完整字节。
5. “再次使用”“继续修改”或作品选择器固定 `artifactId/version`，准备新的排队任务。草稿、网络未知重试均保留同一版本，不随另一设备的新版本自动变化。继续修改使用新版本，不覆盖旧字节。
6. 用户可从作品卡显式发布个人代码技能，在统一 Agent 设置中查看、撤销。技能绑定已发布固定版本，不自动学习，也由Agent按需使用，材料不会扩大连接、网络或正式写入权限。同名发布先精确查询当前修订，明确显示更新或重新启用；409 必须手动重新核对，未知结果固定原 operationId 与 baseRevision 重试。

## 正式 API

均使用 opaque Bearer，业务 JSON 仍为 `{code, desc, data}`。权威定义见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml)，客户端按该文件生成类型，不手改生成文件。

| 方法与路径（前缀 `/api/v1/agent`） | 行为 |
| --- | --- |
| `POST /conversations/{id}/tasks` | 可选 `executionInputs: {inputAssetIds?, reuse?}` 只携带材料；Agent按需执行，旧sandbox开关字段严格拒绝 |
| `GET /sandbox/capabilities` | 当前可用性、配置缺项和限额，不返回凭据 |
| `GET /code-artifacts?q=&cursor=&limit=` | 本人已发布作品，默认 20、最多 50 |
| `GET /code-artifacts/{id}/versions/{version}` | 本人固定已发布版本与真实文件回执 |
| `GET /code-artifacts/{id}/versions?cursor=&limit=` | 明确选择历史版本 |
| `GET /code-skills?name=` | 不传 name 返回本人当前有效技能（最多 20 项）；传稳定名称只精确返回 0/1 项，包含 revoked 修订 |
| `POST /code-artifacts/{id}/versions/{version}/skill` | 显式发布，body 的 artifact 必须与 path 一致；operationId / baseRevision 防重和 CAS |
| `POST /code-skills/{id}/revoke` | 显式撤销，精确重放原结果，终止绑定的旧运行 |

文件读取沿既有私有 `GET /api/v1/assets/{id}/content`。任务快照新增 `sandbox` 和必填、非空值数组 `codeArtifacts`（无作品时为 `[]`）；SSE 新增 `sandbox_state`、`code_artifact_ready`、`code_artifact_failed`、`workspace_checkpointed`，沿现有 authenticated fetch、sequence 和快照重同步恢复，不把凭据放入 URL。

`agent_sandbox_unavailable` 是代码受理前的 503 拒绝，用户可修改草稿或关闭代码开关；不能将它误报为模型配置故障。派发前预算不足不会记为 unknown。真正派发后的未知创建或命令不自动重发；断线不等于取消。

## 权威状态与实际目录

PG 保存授权、任务和预算 epoch、租约 fencing、沙箱创建操作、加密连接状态、命令结果、检查点、作品版本和技能操作。Redis 不保存权威作品或审批结果。AgentScope 2.0.4 负责模型循环、实际文件与执行工具和 Skills 运行时，产品决定完成、保存和授权。

```text
agent/{ownerId}/
├── conversations/{conversationId}/tasks/{taskId}/
│   ├── inputs/{inputId}/content
│   ├── runs/{agentRunId}/execution.json
│   └── snapshots/{checkpointId}/workspace.tar
└── artifacts/{artifactId}/versions/v{version}/
    ├── source/{relativePath}
    ├── environment/{relativePath}
    ├── resources/{relativePath}
    └── outputs/{relativePath}
```

`inputs` 和正式作品通过不可变 `assets` 与 `asset_placements` 保存。临时 `runs` / `snapshots` 通过独立 `asset_ephemeral_objects` 账本保存，默认七天过期，删除字节后保留审计。上传先原子预留受控目的地；不同 operation 指向同一键返回 409，不让 S3 相同内容触发随机 assetId 冲突。未知 PUT 和崩溃恢复均先核对实际字节摘要与大小，再标 stored；缺失对象不伪造上传成功。已完结请求退出 pending 部分索引，通用扫描只处理到期 RUNS 和合法相对路径，不反复遍历正常历史。SNAPSHOTS 由检查点用例在任务行锁下重验状态与活跃引用后领取 expiring，远端删除在事务外，30 秒领取到期可重试，每项失败不阻塞后续。没有对整个 agent 前缀设置过期，也不删除已发布源码或历史附件。

运行记录是有界执行事实快照，每通道最多 4096 字符，不包含远端 token、业务 Bearer 或主机环境。正常收尾写临时 S3；硬中断或归档失败时，PG 命令账本仍是权威事实，不能伪造 S3 归档成功。临时工作区不是持久作品，也不是进程内存快照；七天后或临时对象不可恢复时，可从已发布作品开始新任务。

## 执行与恢复边界

- 实际使用执行环境前，每预算 epoch 12 次模型请求 / 32 次工具 / 300 秒；首次使用在围栏事务内激活为 30 / 80 / 600 秒，原用量继续累计。选择作品或附件不提前激活预算。跨失租 run 累计，仅显式 resume 开新预算 epoch。每 owner 最多一个占用中的沙箱，不扩大 Worker 总并发。
- 每次工具调用和 I/O 重验原设备身份、任务归属、目标 revision、fencing、期限及技能撤销。固定模板和依赖不能由模型替换。授权输入和技能目录为 root 所有、用户可读且不可写；用户代码仅以 E2B 的普通用户运行。
- E2B 创建请求关闭网络及公共流量、隐式重试、代理与重定向。真实 REST 字段是 `allow_internet_access`，不是 JS SDK 的 camelCase 参数。创建操作 metadata 仅包含本次随机标识，无账号、内容或秘密。
- SDK `delete()` 是空实现，不能当作释放。产品控制面按原 remote ID 或创建 operation 核实、DELETE 并确认 GET 404；失败保留占用槽和清理租约。取消、撤销、失租和 JVM 中断由持久回收器终止原实例，未知创建不会再次创建。
- SDK 连接状态独立 AES-256-GCM 加密，owner / run 作为 AAD；明文 token 仅在当前 Java 会话内存。框架 checkpoint、业务快照、SSE 和日志不包含连接凭据。
- 文件交付有清单、路径、SHA256、大小和归属检查。包最多 32 文件 / 32 MiB，单文件与 checkpoint tar 最多 6 MiB；相对路径最多 256 个 UTF-16 单元、8 段。拒绝符号链接、硬链接、设备、路径逃逸、秘密文件、归档炸弹及输入/技能回写。
- 发布时重验 fencing、goalRevision、baseVersion。已发布版本不可覆盖，冲突保留真实失败事件，不生成回执；一个已发布作品不能掩盖同任务中另一作品的冲突。业务完成与框架执行结束分别判断。
- 稳定源码优先正式交付。execute 前保存检查点；write_file、edit_file、load_code_artifact 成功后先保存修改后的工作区，再允许工具成功进入框架状态。必要检查点失败会阻塞当前执行，不生成“成功工具 + 旧工作区”状态。暂停收尾归档另为尽力保存。只有 S3 确认且当前 fence 有效，才标记可恢复。
- 已有检查点时只恢复检查点，不再装载初始 reuse；有效空检查点也覆盖初始工作区。只读 inputs/skills 每次按当前授权投影。临时字节缺失明确返回 workspace_checkpoint_unavailable，不降级为重新生成或重新装载旧文件。
- 正式 2.0.4 工具会将异步异常转成工具结果；执行范围锁存致命故障，框架保存和下一模型请求均重验，派发未知原因不被 sandbox_not_running 覆盖。普通可修正输入错误仍回到工具循环。
- 个人 Skill 用正式 `RuntimeContextSkillRepository` 和 `LazyResourceCapable`，按可信 owner 和固定绑定修订过滤。产品另将源码投影到 `skills/{name}/`，不依赖 SDK 对宿主 Path 的 MarketplaceStager，不扫描宿主目录、不开放 `skill_manage`。撤销重验包括缓存资源和后续执行，并关闭原远端运行。

迁移为 V40 受控寻址/临时对象、V41 授权/沙箱/作品/预算、V42 检查点/命令/清理租约、V43 个人技能、V44 查询及过期索引、V45 孤立临时上传的受控扫描索引、V46 唯一目的地与上传完结状态/部分索引、V47 检查点到期领取、读取索引、严格预算指标和 200 字符调用 ID（检查点操作带前缀最多 240）；V48移除逐任务开关约束，按真实使用激活预算；没有改写已有基线。

## 本地配置与模板

已有私有 Agent 配置文件继续使用，不提交或覆盖。Java 通用沙箱需要：

- `BACKEND_AGENT_SANDBOX_ENABLED=true`；生产默认 false。
- `BACKEND_AGENT_SANDBOX_E2B_API_KEY`，或 `E2B_SANDBOX_API_KEY` 别名。
- `BACKEND_AGENT_SANDBOX_TEMPLATE_ID`：唯一私有通用环境，同时包含图表程序与 Python/Node；不再有独立渲染模板变量。
- `BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY`：独立、随机 32 字节的 Base64 主密钥，不能复用模型 Key。
- 已启用的私有 S3 配置、现有 Java Agent/模型配置。

开发启动器仅向 Java 子进程传递 Agent 配置，可读取 `.local/e2b-sandbox.json` 和权限 0600 的 `.local/e2b-sandbox-state.key`。本机私有文件为 `agent-model.env`；部署能力开关由运维控制，配置可用后由Agent按需调用，不要求用户逐任务授权。Web 生产 Agent 开关保持关闭。

唯一模板构建入口为 `scripts/build_e2b_sandbox.py`，包含 Python 依赖与只读图表程序/vendor。构建工具使用独立本地 Python venv 中的 `e2b==2.63.0`，构建发生在 E2B，构建器不在业务服务器运行浏览器。`scripts/build_e2b_sandbox.py --env-file /absolute/private/file --activate-local` 只在没有旧选择文件时创建本地选择；保留旧模板与已有选择，不自动覆盖。Python/依赖版本和构建报告在本次私有证据目录中；只读父目录必须保留用户的遍历权限。

主密钥需随部署秘密单独备份；丢失后不能连接旧执行状态，但正式源码和结果仍通过资产恢复。停写备份须停止整个应用与回收器，正式作品参与现有 PG / S3 联合备份；临时对象可过期，不把它们冒充长期源码保证。

## 验证入口

```sh
# 必须先构建当前 Java JAR；无模型/E2B Key：真实独立 PG/S3 业务测试及 HTTP/浏览器拒绝边界
python3 scripts/test_agent_sandbox.py --client-root /absolute/path/DontsKb
# 真实 E2B / PG / S3 / HTTP / SSE / 浏览器，模型传输明确为 deterministic fixture
python3 scripts/test_agent_sandbox.py --client-root /absolute/path/DontsKb --real-e2b --env-file /absolute/private/agent-model.env
# 真实模型单独启用；缺 provider 配置明确失败，不降级成合成模型
python3 scripts/test_agent_sandbox.py --client-root /absolute/path/DontsKb --real-e2b --real-model --env-file /absolute/private/agent-model.env
# 专用真实数据库切片；脚本自己创建本次 TEST_DATABASE_URL，绝不回退日常库
python3 scripts/test_agent_sandbox.py --client-root /absolute/path/DontsKb --database-only --test-class CodeArtifactPersistenceTest
```

初版证据见[沙箱实现报告](../verification/2026-11-14-agent-sandbox.md)，本次评审修复、红绿与重跑见[评审修复报告](../verification/2026-11-14-agent-sandbox-review.md)。浏览器窄屏不代表物理输入法、真机软键盘、原生壳或屏幕阅读器验收；真实模型和外部 MCP 也分别报告。

`E2bRuntime` 创建/连接会话，`E2bExecutionSession` 执行服务端预置 `SandboxExecutionTemplate` 或供任务桥接借用 SDK，`E2bFiles` 统一原生字节传输；生命周期与控制面没有渲染专用实现。图表业务校验仍由 E2bArtifactRenderer 负责。合并证据见[统一执行报告](../verification/2026-11-14-unified-sandbox-runtime.md)。

## 按需执行实现

`DemandSandbox` 实现正式2.0.4的Sandbox/文件协议，构造、start、getState及未使用时的close均不创建实例；首次实际I/O才通过SandboxExecution完成围栏检查、投影和恢复。首次创建失败锁存，不由工具重试二次创建。框架内部消息总线/异步登记使用每Harness独立的内存Filesystem，避免其默认收件箱轮询触发远端；产品任务、命令、审批和恢复仍由PG/S3权威保存，没有新增框架异步任务或子Agent。技能目录先冻结，实际启动绑定同一修订，期间变更或撤销拒绝而不偷偷加载新版。

公开任务快照只在实际运行存在时携带安全sandbox状态，不再携带enabled授权位。Web草稿使用新协议的v2键，不转换或删除v1记录；未确认操作保留原operationId与选中的固定版本。

前后端按需执行与V48的最新红绿、真实模型/远端/浏览器证据见[本轮验证报告](../verification/2026-11-14-agent-demand-execution.md)。
