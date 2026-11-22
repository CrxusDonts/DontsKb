# E2B 代码执行与可复用作品

Agent 根据任务需要调用远端文件与执行工具，首次实际使用才创建环境，同一任务后续步骤复用。用户只提交目标与材料，输入框没有执行模式开关。普通问答不创建沙箱；执行服务缺项只在实际调用时产生任务阻塞，不阻止普通问题提交。源码、环境说明、资源和结果作为固定版本保存到私有 S3；沙箱销毁后，从已发布版本重建工作区，无需重新生成原脚本。

本功能位于现有 Java 单体的 agent / asset 模块。业务服务器不运行 Node、浏览器、用户代码或渲染 Docker；Mermaid / draw.io 作为预置脚本模板，和 Python/Node 共用同一份 E2B 环境与执行入口。Web、原生壳复用同一 API；生产 Agent 入口和通用沙箱配置默认关闭。

## 使用流程

1. 新建任务，可沿材料菜单选择知识文章、收集卡片或已保存代码作品，也可在 Web Composer 通过 `+` 菜单或拖拽直接上传本地文件（单文件最多 6 MiB、每任务最多 5 个，直传私有资产）。服务端冻结已保存的正文、版本与 `inputAssetIds`（可与 `reuse` 并存），并将本地文件按安全可读文件名投影至只读 `inputs/files/`，文章内嵌 `assetImage` 同步提取至 `_assets/`；任务中途新读取的材料支持增量同步，模型也可显式调用 `sync_materials_to_sandbox` 刷新 `inputs/manifest.json`。
2. Agent 默认在离线 E2B 工作区编写、运行及修正代码；账号在设置中显式开启「允许沙箱访问公网」（`allowInternet`）后仅放开出网（仍禁止公网入站与凭据透传），且图表/HTML 渲染始终强制离线。Python 环境 `/opt/dontskb-python`（清单 `/opt/dontskb-requirements.txt`）预装数据处理与办公文档依赖（numpy、pandas、matplotlib、seaborn、scipy、pillow、pymupdf、pypdf、pdfplumber、openpyxl、python-docx、python-pptx、cairocffi 等），镜像另预装 Playwright 1.62 + Headless Chromium（`NODE_PATH=/opt/dontskb-render/node_modules node`）、`fonts-noto-cjk`、`jq`、`poppler-utils`、`zip`/`unzip` 及可写 `/home/user/workspace/outputs`，`sandbox.md` 提示词直接告知模型可用环境以避免重复试探。沙箱命令默认超时 `60s`（`timeout` 参数最高 `180s`），SDK 超时（`ExecTimeoutException`）按可恢复的退出码 `124` / `failed` 落账，不锁定 `sandbox_command_unknown`。
3. 命令检查点与任务收尾自动扫描 `outputs/` 及工作区脚本（单文件 ≤6 MiB、每任务 ≤32 个，按 `sha256` 去重入库私有 S3 资产）并推送 `workspace_output` / `sandbox_command` SSE 事件；模型也可调用 `publish_workspace_output` 主动发布文件到右侧工作台。用户可从工作台通过 `POST /api/v1/agent/tasks/{id}/promote-code-artifact` 一键固化为正式代码作品（缺环境文件时自动合成 `requirements.txt`）；正式代码作品链路仍保留 `prepare_code_artifact` 冻结清单、逐文件 `deliver_artifact` 与 `commit_code_artifact`，上传和命令退出成功都不代表已发布，只有产品回执代表已保存。
4. 右侧任务工作台与作品卡统一展示工作区产物、正式版本、输入与终端日志，支持 HTML 隔离预览/源码切换、PNG/JPEG/WebP/GIF 与惰性 `<img>` SVG 预览、Markdown、CSV/TSV 有界表格、代码高亮及原字节下载。沙箱文件还可通过 `prepare_document_artifact(kind=image|html|..., sandboxPath=...)`、`prepare_document_create(format=markdown, markdownSandboxPath=...)` 与 `prepare_document_edit` 的 `insert_markdown_from_sandbox` 桥接至文章提案（正式写入仍须用户审批）。
5. “再次使用”“继续修改”或作品选择器固定 `artifactId/version`，准备新的排队任务。草稿、网络未知重试均保留同一版本，不随另一设备的新版本自动变化。继续修改使用新版本，不覆盖旧字节。
6. 用户可从作品卡或工作台显式发布个人代码技能，在统一 Agent 设置中查看、撤销。技能绑定已发布固定版本，不自动学习，也由Agent按需使用，材料不会扩大连接、网络或正式写入权限。同名发布先精确查询当前修订，明确显示更新或重新启用；409 必须手动重新核对，未知结果固定原 operationId 与 baseRevision 重试。

## 正式 API

均使用 opaque Bearer，业务 JSON 仍为 `{code, desc, data}`。权威定义见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml)，客户端按该文件生成类型，不手改生成文件。

| 方法与路径（前缀 `/api/v1/agent`） | 行为 |
| --- | --- |
| `POST /conversations/{id}/tasks` | 可选 `executionInputs: {inputAssetIds?, reuse?}` 只携带材料（二者可并存），可选 `skillIds` 指定激活技能；Agent按需执行，旧sandbox开关字段严格拒绝 |
| `GET /sandbox/capabilities` | 当前可用性、配置缺项、限额与 `internetEnabled`（是否开启沙箱出网），不返回凭据 |
| `GET /tasks/{id}/workspace` | 本人任务工作区只读聚合：本地输入资产、工作区产物、文件树、沙箱状态与终端命令日志 |
| `GET /skills` / `POST /skills` / `POST /skills/import-url` | 标准 Agent Skills 管理与远程导入（可选经已启用的 `outbound_proxy` 出站代理转发） |

文件读取沿既有私有 `GET /api/v1/assets/{id}/content`；工具服务设置接口（见[工具服务设置](tool-service-settings.md)）提供 `allowInternet`（仅 E2B 可开启，默认 `false`）与 `outbound_proxy`（技能 URL 抓取可选代理）配置。任务快照与工作区接口返回 `sandbox`（含 `idle` 状态、`idleUntil`、`allowInternet`）、`inputAssets` 与 `workspaceOutputs`；SSE 推送 `sandbox_state`、`workspace_checkpointed`、`workspace_output`、`sandbox_command`，沿现有 authenticated fetch、sequence 和快照重同步恢复，不把凭据放入 URL。

`agent_sandbox_unavailable` 是执行前的 503 拒绝，用户可修改草稿或调整执行配置；不能将它误报为模型配置故障。派发前预算不足不会记为 unknown。真正派发后的未知创建或命令不自动重发；断线不等于取消。

## 权威状态与实际目录

PG 保存授权、任务和预算 epoch、租约 fencing、沙箱创建操作、加密连接状态、命令结果、检查点、作品版本和技能操作。Redis 不保存权威作品或审批结果。AgentScope 2.0.5 负责模型循环、实际文件与执行工具和 Skills 运行时，产品决定完成、保存和授权。

```text
agent/{ownerId}/
├── conversations/{conversationId}/tasks/{taskId}/
│   ├── inputs/{inputId}/content
│   ├── outputs/{outputSlotId}/{relativePath}
│   ├── runs/{agentRunId}/execution.json
│   └── snapshots/{checkpointId}/workspace.tar
└── artifacts/{artifactId}/versions/v{version}/
    ├── source/{relativePath}
    ├── environment/{relativePath}
    ├── resources/{relativePath}
    └── outputs/{relativePath}
```

`inputs`、`outputs`（对应 `TaskFileArea.OUTPUTS`，保存任务工作区自动采集与显式发布的不可变产物）和正式作品均通过不可变 `assets` 与 `asset_placements` 保存。临时 `runs` / `snapshots` 通过独立 `asset_ephemeral_objects` 账本保存，默认七天过期，删除字节后保留审计。上传先原子预留受控目的地；不同 operation 指向同一键返回 409，不让 S3 相同内容触发随机 assetId 冲突。未知 PUT 和崩溃恢复均先核对实际字节摘要与大小，再标 stored；缺失对象不伪造上传成功。已完结请求退出 pending 部分索引，通用扫描只处理到期 RUNS 和合法相对路径，不反复遍历正常历史。SNAPSHOTS 由检查点用例在任务行锁下重验状态与活跃引用后领取 expiring，远端删除在事务外，30 秒领取到期可重试，每项失败不阻塞后续。没有对整个 agent 前缀设置过期，也不删除已发布源码或历史附件。

运行记录是有界执行事实快照，每通道最多 4096 字符，不包含远端 token、业务 Bearer 或主机环境。正常收尾写临时 S3；硬中断或归档失败时，PG 命令账本仍是权威事实，不能伪造 S3 归档成功。临时工作区不是持久作品，也不是进程内存快照；七天后或临时对象不可恢复时，可从已发布作品开始新任务。

## 执行与恢复边界

- 实际使用执行环境前，每预算 epoch 12 次模型请求 / 32 次工具 / 300 秒；首次使用在围栏事务内激活为 30 / 80 / 600 秒，原用量继续累计。选择作品或附件不提前激活预算。跨失租 run 累计，仅显式 resume 开新预算 epoch。每 owner 最多一个占用中的沙箱，不扩大 Worker 总并发。
- 每次工具调用和 I/O 重验原设备身份、任务归属、目标 revision、fencing、期限及技能撤销。固定模板和依赖不能由模型替换。授权输入和技能目录为 root 所有、用户可读且不可写；用户代码仅以 E2B 的普通用户运行。
- E2B 创建请求按账号配置的 `allowInternet`（默认 `false`）受控决定出网策略，始终关闭公共入站流量（`network.allowPublicTraffic: false`）、启用 `secure: true`、禁用隐式重试/代理与重定向，并限定目的地为 `*.e2b.app`。`allowInternet=false` 时固定下发 `allow_internet_access: false` 与 `network.denyOut: ["0.0.0.0/0"]`；`allowInternet=true` 时仅下发 `allow_internet_access: true` 放开出网，不传递任何业务凭据。真实 REST 字段是 `allow_internet_access`，不是 JS SDK 的 camelCase 参数。`E2bArtifactRenderer` 渲染图表与 HTML 始终强制 `allowInternet=false` 离线隔离，不受账号开关影响。创建操作 metadata 仅包含本次随机标识，无账号、内容或秘密。
- 同会话 `idle` 热保活与单槽位/回收：任务正常结束或等待审批暂停时，`AgentScopeEngine` 通过 `parkIdle` 将活动实例转入 `idle`（最长 5 分钟，且不超过原实例期限）。`idle` 仍占用 `agent_sandbox_owner_slot` 单账号唯一槽位；同账号同会话且 `templateId`、`credentialVersion`、`allowInternet` 一致（且剩余保活与实例期限均超过 30 秒）时直接复用远端实例免重建；跨会话或配置变化时先主动请求关闭驱逐原 `idle` 实例，再创建新实例；过期 `idle` 由 `recoverExpired` 回收器按 `IDLE_EXPIRED` 终止并释放槽位。
- 可读输入投影与沙箱↔文章桥接：`WorkspaceInputNaming` 清洗本地文件名并投影至只读 `inputs/files/`（保留安全扩展名、重名消歧，拦截路径穿越及 `.env`/`.ssh`/`.aws`/`.npmrc`/`id_rsa`/`id_ed25519`/`agent-model.env` 等敏感名），文章内嵌 `assetImage` 提取至 `_assets/`；`WorkspaceOutputs` 自动采集与显式发布均受单文件 6 MiB、每任务 32 文件与敏感路径段拦截约束。`prepare_document_artifact` 支持 `ArtifactKind.IMAGE`（仅接受 `sandboxPath`，经 `ImageIO` 校验格式与像素后入库私有资产并生成原生 `assetImage` 块）及 `mermaid`/`drawio`/`html` 从 `sandboxPath` 读取；E2B 可用时 `kind=html` 由离线 `render.cjs` 渲染 PNG（宽 1280、高钳位 `[1, 3200]`、拦截一切外链并脱敏错误）回传模型视觉自检。`prepare_document_create(format=markdown, markdownSandboxPath=...)` 与 `prepare_document_edit` 的 `insert_markdown_from_sandbox` 仍必须走不可变提案与用户确认，不绕过审批或 CAS。
- SDK `delete()` 是空实现，不能当作释放。产品控制面按原 remote ID 或创建 operation 核实、DELETE 并确认 GET 404；失败保留占用槽和清理租约。取消、撤销、失租、过期 `idle` 和 JVM 中断由持久回收器终止原实例，未知创建不会再次创建。
- SDK 连接状态独立 AES-256-GCM 加密，owner / run 作为 AAD；明文 token 仅在当前 Java 会话内存。框架 checkpoint、业务快照、SSE 和日志不包含连接凭据。
- 文件交付有清单、路径、SHA256、大小和归属检查。包最多 32 文件 / 32 MiB，单文件与 checkpoint tar 最多 6 MiB；相对路径最多 256 个 UTF-16 单元、8 段。拒绝符号链接、硬链接、设备、路径逃逸、秘密文件、归档炸弹及输入/技能回写。
- 发布时重验 fencing、goalRevision、baseVersion。已发布版本不可覆盖，冲突保留真实失败事件，不生成回执；一个已发布作品不能掩盖同任务中另一作品的冲突。业务完成与框架执行结束分别判断。
- 稳定源码优先正式交付。execute 前保存检查点；write_file、edit_file、load_code_artifact 成功后先保存修改后的工作区，再允许工具成功进入框架状态。必要检查点失败会阻塞当前执行，不生成“成功工具 + 旧工作区”状态。暂停收尾归档另为尽力保存。只有 S3 确认且当前 fence 有效，才标记可恢复。
- 已有检查点时只恢复检查点，不再装载初始 reuse；有效空检查点也覆盖初始工作区。只读 inputs/skills 每次按当前授权投影，大批量投影经 `E2bWorkspaceFiles.projectReadOnlyBatch` 分块打包为确定性 ZIP（每块 ≤ 4 MiB、单次 ≤ 1,000 条目 / 32 MiB）交由远端只读脚本 `project_readonly_zip.py` 解压并按 root `0o555`/`0o444` 密封。开启 `allowInternet=true` 时，检查点恢复经 `WorkspaceCheckpoints.preparePresignedRestore` 签发 60 秒短时只读预签名 GET（`AssetMaintenanceApi.presignTemporaryRead`），远端 `restore_archive.py` 经一次性 JSON 规范直连拉取并核验精确字节数与 SHA-256 后解压，不占用业务服务器出口流量；`allowInternet=false` 或预签名不可用时平滑回退到服务端读取后经 `uploadFile` 写入。临时字节缺失明确返回 workspace_checkpoint_unavailable，不降级为重新生成或重新装载旧文件。
- 正式 2.0.5 工具契约中，`SandboxToolBindings` 为 `execute` 注入默认 `timeout=60`（并在 schema 描述说明默认 60s / 上限 180s）、在返回 `ToolResultBlock` 前重检致命失败（`fatalCheck`）以保证框架先收口工具异常；E2B `ExecTimeoutException` 按退出码 `124` / `failed` 记录并抛回工具异常，保留原沙箱继续修复或加时重试，`runs.unknown` 与致命锁只用于响应真正丢失或失租场景；执行收尾遇到已致命沙箱时跳过无效 `pause:` 快照。普通可修正输入错误仍回到工具循环。
- 个人与内置 Skill 用正式 `UserSkillRepository`（`RuntimeContextSkillRepository` + `LazyResourceCapable`），按可信 owner 和任务准入冻结快照 `FrozenSkill` 过滤；`getAllSkills(RuntimeContext)` 读取完整 `SKILL.md` 正文并附加沙箱目录提示传入框架 `AgentSkill.skillContent`，确保 `load_skill_through_path(..., "SKILL.md")` 返回完整技能指引而不访问 R2。`TaskExecutionMiddleware.onActing` 在分派 `load_skill_through_path` 前触发 `onSkillAccessed` -> `DemandSandbox.notifySkillAccessed` 预激活挂载，避免同批并发 `execute` 尚看不到 `/home/user/workspace/skills/<name>/`。自定义技能附带文件经 `SkillBundleArchive` 与 `AssetSkillBundleStore`（带 32 MiB / 64 条目有界进程内 LRU 缓存）以确定性 `bundle.zip` 存入私有 `assets`，PG 仅保存 `skill_md`、`file_manifest` 与资产引用（读取 `SKILL.md` 与 `list()` 不访问 R2）。`SandboxSkillProjector` 按需将技能投影至 `/home/user/workspace/skills/<name>/`（目录名严格为技能名 `<name>`，不含 `_dontskb-agent-skills-v1` 后缀），不依赖 SDK 对宿主 Path 的 MarketplaceStager，不扫描宿主目录、不开放 `skill_manage`：沙箱打开时（`projectInitial`）仅挂载内置、`pinned` 与打开前已访问技能（单次 ≤ 1,000 文件 / 24 MiB），任务中途访问其余冻结技能时由 `DemandSandbox.notifySkillAccessed` 触发增量 `mountSingle`。远端 `mount_skills.py` 通过一次性 JSON 规范与 `skills/.manifest.json`（`<name> -> sha256`）实现 `idle` 复用跳过与 `pruneStale=true` 过期目录清理，并在校验 SHA-256 与安全相对路径后以 root `0o555`/`0o444` 密封；`allowInternet=true` 时用户技能通过 60 秒短时只读预签名 GET（`AssetApi.presignRead`）由 E2B 直连拉取并核验 SHA-256（无后端出口流量），`allowInternet=false`（或内置技能 / 预签名不可用）时平滑回退为服务端内联 ZIP 写入 `/tmp` 解包。撤销重验包括缓存资源和后续执行，并关闭原远端运行。

以下旧迁移编号均已并入当前 [V1 基线](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)，仅记录切片来源：V40 受控寻址/临时对象、V41 授权/沙箱/作品/预算、V42 检查点/命令/清理租约、V43 个人技能、V44 查询及过期索引、V45 孤立临时上传的受控扫描索引、V46 唯一目的地与上传完结状态/部分索引、V47 检查点到期领取、读取索引、严格预算指标和 200 字符调用 ID（检查点操作带前缀最多 240）；V48移除逐任务开关约束，按真实使用激活预算。后续严格追加增量迁移，不改写已应用迁移：

- 原 V6 增量（已于 2026-11-22 并入 [V1 基线](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)）：新增 `agent_tool_service_versions.allow_internet`（含 Tavily 禁用检查约束）、`agent_workspace_outputs` 表与查询索引；为 `agent_sandbox_runs` 增加 `conversation_id`、`idle_until`、`allow_internet` 列与 `idle` 状态，更新包含 `idle` 的 `agent_sandbox_owner_slot` 局部唯一索引、`agent_sandbox_cleanup` 索引并新增 `agent_sandbox_idle_lookup` 索引；在 `agent_events_kind_check` 新增 `workspace_output` 与 `sandbox_command`。
- V2 增量（[V2 迁移](../../backend-app/src/main/resources/db/migration/V2__agent_skill_r2_bundle.sql)）：改造 `agent_skills` 表，移除内联 `files_json` 列及 `agent_skills_files_json_array` / `agent_skills_files_json_size` 约束，新增轻量 `file_manifest`（`jsonb`，≤ 256 KiB）、`bundle_asset_id`、`bundle_sha256`、`bundle_size`（∈ `(0, 6291456]`）与复合外键 `(bundle_asset_id, owner_id) -> public.assets(id, owner_id)` 及 `agent_skills_bundle_asset_idx` 索引。

## 本地配置与模板

已有私有 Agent 配置文件继续使用，不提交或覆盖。Java 通用沙箱需要：

- 在「设置 → 连接与授权 → E2B」保存Key、固定模板ID并启用；按需配置「允许沙箱访问公网」（默认关闭，仅放开出网）。
- `BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY`：独立、随机32字节Base64主密钥，保护执行状态。
- `BACKEND_AGENT_CREDENTIAL_MASTER_KEY`：加密页面保存的服务凭据；已启用的私有S3、Java Agent及个人模型配置。

业务模板不从环境变量或`.local/e2b-sandbox.json`加载。模板构建器的本地输出仅供查阅，将其ID填入页面；不自动覆盖业务配置。详情见[工具服务设置](tool-service-settings.md)。状态主密钥仍仅由部署提供，启动器可读取现有受保护的状态Key文件。

唯一模板构建入口为 `scripts/build_e2b_sandbox.py`，包含 Python 依赖与只读渲染脚本 `scripts/e2b-renderer/render.cjs` / vendor。APT 预装 `python3-venv`、`fonts-noto-cjk`、`jq`、`poppler-utils`、`zip`、`unzip`；Python 独立环境（`/opt/dontskb-python`）固定版本安装 `numpy`、`pandas`、`matplotlib`、`pillow`、`pypdf`、`pdfplumber`、`openpyxl`、`python-docx`、`python-pptx`、`beautifulsoup4`、`lxml`、`markdown`、`tabulate`、`scipy`、`duckdb`、`seaborn`、`pyyaml`；镜像预建可写 `/home/user/workspace/outputs`（`1777`），`inputs` / `skills` 保持只读（`0555`）；`render.cjs` 新增离线 `html` 视觉渲染分支，构建报告 `report.json` 的 `programs` 为 `['diagram-render', 'html-render']`。构建工具使用独立本地 Python venv 中的 `e2b==2.63.0`，构建发生在 E2B，构建器不在业务服务器运行浏览器。`scripts/build_e2b_sandbox.py --env-file /absolute/private/file --activate-local` 只在没有旧选择文件时创建本地选择；保留旧模板与已有选择，不自动覆盖。Python/依赖版本和构建报告在本次私有证据目录中；只读父目录必须保留用户的遍历权限。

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
python3 scripts/test_agent_sandbox.py --client-root /absolute/path/DontsKb --database-only --test-class SandboxPersistenceTest
```

初版证据见[沙箱实现报告](../verification/2026-11-14-agent-sandbox.md)，本次评审修复、红绿与重跑见[评审修复报告](../verification/2026-11-14-agent-sandbox-review.md)。浏览器窄屏不代表物理输入法、真机软键盘、原生壳或屏幕阅读器验收；真实模型和外部 MCP 也分别报告。

当前通用工作台与沙箱文章桥演进的离线验证覆盖 Java 单元/HTTP 契约/架构/迁移基线/OpenAPI 测试、Python 模板与 `render.cjs` 离线单测（`python3 -m unittest discover -s backend/scripts/tests -v`）、以及前端 Vitest 与 Mock API Playwright 工作台 E2E（`apps/web/tests/e2e/redesign/agent-workspace.spec.ts`）。涉及独立 PostgreSQL/MinIO 容器的 Maven `-Pintegration` / `test_agent_sandbox.py` 集成测试，以及需 `TEST_REAL_E2B=true`（或 `--real-e2b`）的真实 E2B 远端验收依赖本地 Docker 守护进程与真实 E2B 凭据，未在无 Docker 环境下执行，需单独启动对应环境验收。

`E2bRuntime` 创建/连接会话，`E2bExecutionSession` 执行服务端预置 `SandboxExecutionTemplate` 或供任务桥接借用 SDK，`E2bFiles` 统一原生字节传输；生命周期与控制面没有渲染专用实现。图表业务校验仍由 E2bArtifactRenderer 负责。合并证据见[统一执行报告](../verification/2026-11-14-unified-sandbox-runtime.md)。

## 按需执行实现

`DemandSandbox` 实现正式2.0.5的Sandbox/文件协议，构造、start、getState及未使用时的close均不创建实例；首次实际I/O才通过SandboxExecution完成围栏检查、投影和恢复。首次创建失败锁存，不由工具重试二次创建。框架内部消息总线/异步登记使用每Harness独立的内存Filesystem，避免其默认收件箱轮询触发远端；产品任务、命令、审批和恢复仍由PG/S3权威保存，没有新增框架异步任务或子Agent。技能目录先冻结，实际启动绑定同一修订，期间变更或撤销拒绝而不偷偷加载新版。

公开任务快照只在实际运行存在时携带安全sandbox状态，不再携带enabled授权位。Web草稿使用新协议的v2键，不转换或删除v1记录；未确认操作保留原operationId与选中的固定版本。

前后端按需执行与V48的最新红绿、真实模型/远端/浏览器证据见[本轮验证报告](../verification/2026-11-14-agent-demand-execution.md)。

### 实例续期与检查点复用

任务主动执行额度与单个 E2B 实例期限分别记录。新实例默认按任务剩余时间和 10 分钟上限创建；持有实例期间独立控制任务定时检查，距实例期限不足 2 分钟且预算允许时，对原实例调用 E2B 官方 timeout 控制接口，再读取同一实例的 running 状态和 `endAt`。持久期限列与运行快照通过同一 revision CAS 更新，事务前后都重验原任务、设备和租约；响应丢失只核验原实例，不创建替代实例。SDK 的 connect 也可能延长实例，连接和管理员投影连接后均核实实际期限。旧记录没有任务期限时沿用原有期限，不能自动扩权。关闭和续期并发时，关闭重试冲突，迟到续期不能重开已关闭实例；远程命令若已派发但结果未知，仍按原命令账本核实，不因线程取消而重派。

write/edit 后、命令 `before:`/`after:` 与收尾 `pause:` 保留独立逻辑检查点。`FencedSandbox` 维护最近已持久化指纹 `lastSavedFingerprint`；当其存在时，工作区通道优先执行单次远端条件脚本 `snapshot_if_changed.py`（`before:` 仍执行两轮扫描防并发写入）：若计算出的规范化 SHA-256 指纹命中则直接输出 `UNCHANGED:<sha256>` 且不生成或下载 tar；发生变化则输出 `CHANGED:<sha256>` 并原子产出 PAX tar 上传 R2。`WorkspaceCheckpoints.saveWithFingerprint` 在同账号、任务、目标修订、同实例（`sandboxRunId`）且其余命令均已终态完成（`succeeded`/`failed` 且 `exitCode != null`，排除当前正在落账的 `after:<callId>`）时直接复用已有物理临时对象创建独立逻辑检查点记录，不再重复回源下载 `readTemporary` 字节；若存在在途 `dispatched` 或 `unknown` 命令、指纹未命中、对象过期或跨实例，则拒绝复用并回退到完整快照上传。共享物理对象的活动引用和未到期检查点均会阻止提前清理。

续期控制核验返回 `sandbox_verification_unavailable` 时，仅在当前设备、任务目标和租约仍有效，且没有在途或未知命令时，暂停新的沙箱 I/O 并为原实例保存恢复检查点。保存前扫描、实际归档解包和保存后扫描的文件内容指纹必须一致；不一致或无法读取时停止恢复。随后确认原实例关闭，再从该检查点启动新实例，框架始终使用同一沙箱门面，已执行的命令不重派。检查点只描述确定的文件，不保存后台进程；变化发生在观察区间之外时不会被宣称已经捕获。恢复检查点的操作标识包含原沙箱实例，允许同一任务中多次独立恢复。其他续期错误、业务截止与取消保留原始致命错误，不触发自动恢复。
