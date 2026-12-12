# E2B 代码执行与个人技能

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明个人 Agent 按需调用 E2B 代码沙箱、工作区产物沉淀与标准 `SKILL.md` 技能加载的现行实现。公开 HTTP 契约以 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml) 为准，Agent 总体执行与审批模型见 [Agent 运行边界](../agent-runtime.md)。

Agent 根据任务需要调用远端文件与执行工具。只有首次实际使用沙箱工具时才创建 E2B 实例，同一任务后续步骤复用该实例；普通问答不创建沙箱，缺少执行配置也只在实际调用时产生任务阻塞，不影响普通消息提交。

本能力位于 Java 单体的 `agent` 与 `asset` 模块。业务服务器不运行 Node、浏览器、用户代码或渲染 Docker；Mermaid、draw.io 与 HTML 视觉自检作为预置脚本运行在相同的 E2B 模板中。Web 与 Flutter 客户端共用同一套 HTTP 与 SSE 契约。生产环境不设功能总开关，是否可用由部署密钥、账号在设置中启用的 E2B 凭据与固定模板 ID，以及私有资产存储状态共同决定。

## 工作流与产物桥接

1. **提交材料与技能**：通过 `POST /api/v1/agent/conversations/{id}/messages` 发送任务时，可用 `contextRefs` / `targetRef` 传入文章或收集卡片，用 `executionInputs.inputAssetIds` 附带客户端直传的本地文件，并用 `skillIds` 指定最多 5 项优先挂载的技能。本地上传附件单文件不超过 6 MiB、最多 5 个，加上下文引用与目标合计不超过 16 个、总计 32 MiB。服务端冻结所选资产版本，经 `WorkspaceInputNaming` 清洗文件名后投影到只读目录 `inputs/files/`，同时把文章内嵌 `assetImage` 提取到 `_assets/`；运行期间新增的冻结材料会在下一次 `read_file` 或 `execute` 前尝试增量同步。同步失败不会阻止命令启动，脚本应按 `inputs/manifest.json` 中的实际路径读取。
2. **在 E2B 中执行代码**：Agent 默认在断网的 E2B 工作区编写、运行和调试代码。账号在「设置 / 连接与授权 / E2B」显式开启 `allowInternet` 后才会放开出网，但仍禁止公网入站，也不会透传业务凭据；图表与 HTML 视觉渲染则始终保持完全离线。镜像预装了 `/opt/dontskb-python`（依赖清单位于 `/opt/dontskb-requirements.txt`）与 Playwright `1.62.0`。命令默认超时 60 秒（`timeout` 参数最高 180 秒）；遇到 SDK 超时（`ExecTimeoutException`）时，后端按可恢复退出码 `124` / `failed` 记账，保留当前沙箱继续修复或加时重试，不会直接锁定为未知错误。
3. **自动采集与版本化产物**：每回合沙箱工具批量收尾与任务暂停/结束时，后端执行单次条件增量检查点，自动扫描 `outputs/` 与工作区脚本（单文件 ≤ 6 MiB、每任务 ≤ 32 个），按 `sha256` 去重存入私有 S3 资产，并通过 SSE 推送 `workspace_output` 与 `sandbox_command` 事件。模型也可调用 `publish_output` 主动将工作区文件发布到产物栏，或直接用 `read_file` 读取并经 `ImageDownscaler` 缩放检查刚生成的图片。同一路径再次产出时，会按 `agent_workspace_output_versions` 递增版本号，避免覆盖旧版本字节。
4. **预览与文章写入桥接**：客户端工作台聚合展示任务输入、自动采集与显式发布的产物、文件树与终端日志，支持 HTML 隔离预览/源码切换、光栅图与惰性 SVG 预览、Markdown、CSV/TSV 表格、代码高亮及原字节下载。沙箱文件与图稿通过以下原语工具桥接至文档（仍须用户审批或遵循会话 Bypass 模式与 `baseRevision` CAS，不绕过正文校验）：
   - `render_diagram(kind=mermaid|drawio|html, source|sandboxPath)`：优先复用活跃热沙箱执行离线 `render.cjs` 渲染（单次调用使用独立 UUID 临时路径、显式传入 `PLAYWRIGHT_BROWSERS_PATH` 与 `NODE_PATH` 并做脱敏故障日志记录；暖沙箱出现瞬时环境故障时自动隔离且不毒化主沙箱，并单次降级至临时离线沙箱重试），返回经 `ImageDownscaler` 缩放的 PNG 供视觉自检；DrawIO 与 HTML 同步上传不可变私有资产，Mermaid 仅渲染视觉自检不上传永久资产；
   - `write_doc(sandboxPath=...)` 与 `edit_doc(sandboxPath=...)`：通过无状态 `DocumentAuthoringService` 直接从沙箱 Markdown 构建文档新建/重写或局部编辑操作；文章中指向 `outputs/...` 相对路径的 Markdown 图片引用还可直接按任务产物表零沙箱解析并校验归属，无需拉起新沙箱实例。
5. **标准技能沉淀**：用户可让 Agent 将可复用流程写成标准 `SKILL.md` 产物，再在客户端预览中确认导入为个人技能，或通过技能管理接口直接创建、上传压缩包或从 URL 导入。保存后的技能在 Agent 设置中管理，由后续任务按冻结目录准入加载。

## 正式 API

所有接口均使用 opaque Bearer 鉴权，业务 JSON 响应遵循 `{code, desc, data}`，详细字段定义见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml)。

| 方法与路径（前缀 `/api/v1/agent`） | 行为 |
| --- | --- |
| `POST /conversations/{id}/messages` | 统一对话与任务入口；可选 `executionInputs`（`inputAssetIds`、`timeZone`）、`contextRefs`、`targetRef` 与 `skillIds`（最多 5 项） |
| `GET /sandbox/capabilities` | 返回沙箱可用性、缺项列表、文件与槽位限额、当前生效执行预算及 `internetEnabled`，不返回任何凭据 |
| `GET /tasks/{id}/workspace` | 返回本人任务工作区只读聚合：本地输入资产、工作区产物、文件树、沙箱状态与终端命令日志（`Cache-Control: no-store`） |
| `GET /skills`、`POST /skills`、`GET/PUT/DELETE /skills/{id}`、`GET /skills/{id}/files?path=...`、`PATCH /skills/{id}/enabled` | 标准 `SKILL.md` 个人技能列表、详情（单 SQL 零 R2、仅返回文件摘要）、按需读取单个附带文件、增量增删改与启停 |
| `POST /skills/import`、`POST /skills/inspect-url`、`POST /skills/import-url` | 技能文件/压缩包导入与远端 URL 检查/导入（可选经已启用的 `outbound_proxy` 出站代理抓取） |

产物与附件字节读取沿用既有私有接口 `GET /api/v1/assets/{id}/content`。E2B 凭据、固定模板 ID、`allowInternet` 与 `outbound_proxy` 在 [工具服务设置](tool-service-settings.md) 中配置。任务快照与工作区接口返回 `sandbox`（含 `idle` 状态、`idleUntil`、`allowInternet`）、`inputAssets` 与 `workspaceOutputs`；SSE 通过鉴权 `fetch` 推送 `sandbox_state`、`workspace_checkpointed`、`workspace_output` 与 `sandbox_command`，断线后按 sequence 与快照重同步恢复。

`agent_sandbox_unavailable` 为执行前 503 拒绝，不视为模型配置故障；派发前预算不足不记为 `unknown`。真正派发后响应丢失的创建或命令不自动重发，客户端断线也不等于取消任务。

## 权威状态与实际目录

PostgreSQL 负责保存全部权威状态：账号授权、任务与预算轮次、租约 fencing、沙箱运行态与加密连接状态、命令账本、工作区检查点、产物版本以及个人技能元数据。Redis 不保存权威产物或审批结果。AgentScope Java `2.0.5` 负责模型循环与沙箱文件/执行协议，技能目录与按需激活由 `AgentSkills` / `SkillToolHandler` 托管，而任务生命周期、授权校验、预算扣减与落库回执全部由产品控制面掌握。

```text
agent/{ownerId}/
└── conversations/{conversationId}/tasks/{taskId}/
    ├── inputs/{inputId}/content
    ├── outputs/{outputSlotId}/{relativePath}
    ├── runs/{agentRunId}/execution.json
    └── snapshots/{checkpointId}/workspace.tar
```

- `inputs` 与 `outputs`（`TaskFileArea.INPUTS` / `OUTPUTS`）通过不可变 `assets` 与 `asset_placements` 保存，不设自动过期。
- 临时 `runs` 与 `snapshots` 记录在独立的 `asset_ephemeral_objects` 账本中，默认 7 天过期，清理远端字节后保留审计记录。
- 上传先原子预留受控目的地键，不同 `operationId` 指向同一键返回 409。未知 PUT 与崩溃恢复先核对实际对象摘要与大小再标为 `stored`，不伪造上传成功。
- 通用清理仅扫描到期的 `runs` 与合法临时相对路径；`snapshots` 在任务行锁下重验活跃引用后领取 `expiring`，远端删除在事务外执行，30 秒租约到期可重试，单条失败不阻塞后续清理。
- 执行日志归档（`execution.json`）每通道最多保留 4096 字符，不包含远端 token、业务 Bearer 或宿主环境。归档失败时以 PostgreSQL 命令账本为准。临时工作区检查点不是进程内存快照，超过保留期或临时字节缺失时返回 `workspace_checkpoint_unavailable`，不降级为静默重建。

## 数据库演进

核心沙箱与工作区表结构已全部归并至 2026-12-06 单文件 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)，包括受控寻址与临时对象表、沙箱运行与单账号槽位索引（含 `idle` 状态、`idle_until`、`allow_internet`）、命令账本、检查点、`agent_tasks.activated_skills`、个人技能表及 `agent_workspace_outputs`。其中：

- 个人技能解耦存储（已并入 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)）：PostgreSQL `agent_skills.skill_md` 与轻量 `file_manifest`（`jsonb`，≤ 256 KiB）为唯一权威元数据；R2 `bundle.zip` 仅存储伴生附带文件（不含 `SKILL.md`，≤ 6 MiB），0 附带文件技能不上传 R2（`bundle_asset_id`/`bundle_sha256`/`bundle_size` 均为 `NULL`，文件清单为空）。纯 `SKILL.md` 更新走零 R2 快路径，伴生文件变更支持 `fileUpserts`/`fileDeletes` 增量合并，旧 bundle 在事务提交后通过有界虚拟线程异步回收。
- [MybatisWorkspaceOutputStore](../../agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/sandbox/MybatisWorkspaceOutputStore.java) 在应用层核对产物版本。新版本必须紧接上一版，同版本重试要核对已有内容。发生变更时向 `agent_workspace_output_versions` 追加一条记录，旧版本字节保持不变。

## 执行、网络与恢复边界

### 预算与并发

- 任务执行预算统一由账号级执行设置（`GET/PUT /api/v1/agent/execution-settings`、`ExecutionPolicies`）管理，每轮预算开启时冻结一份策略快照（`ExecutionLimits`）：默认每预算轮次 `128` 次模型请求、`512` 次工具调用、`3,600,000 ms`（1 小时）主动执行时长与 `1,048,576` output tokens，受部署硬上限（默认 `512` 次请求、`2048` 次工具、4 小时、`4,194,304` tokens）裁切。
- 跨失租 run 继续累计本轮用量，仅显式恢复（`resume`）开启新预算轮次。
- 每个账号最多占用 1 个 E2B 沙箱槽位（含 `idle` 热保活实例），不扩大 Worker 总并发。通过 `delegate_tasks` 派生的只读子 Agent 运行在受限只读工具集上，不共享或直接操作 E2B 沙箱。

### 出网策略与出站代理

- 每次工具调用与文件 I/O 均重验原设备会话、任务归属、目标修订、fencing 租约、实例期限及技能撤销状态。固定模板与预装依赖不可由模型替换；`inputs/` 与 `skills/` 为 `root` 只读（`0555`/`0444`），用户代码以普通用户运行。
- `E2bCreatePolicy` 严格限定控制面与运行面目标为 `api.e2b.app` 及 `*.e2b.app`，关闭公共入站（`network.allowPublicTraffic: false`）、启用 `secure: true`，底层 OkHttp 禁用系统代理、重定向与隐式重试。`allowInternet=false` 时下发 `allow_internet_access: false` 与 `network.denyOut: ["0.0.0.0/0"]`；`allowInternet=true` 时仅下发 `allow_internet_access: true` 放开出网。`E2bArtifactRenderer` 渲染图表与 HTML 始终强制 `allowInternet=false`。创建 metadata 仅写入本次随机操作标识。
- 业务服务器访问 E2B 控制面与运行面时，若账号在设置中启用了 `outbound_proxy`，`E2bRuntime` 通过 `E2bProxyRelayInterceptor` 将已通过 `E2bCreatePolicy` 校验的 HTTPS 请求改写至代理的 `/proxy?url=...` 端点，附带 `X-Proxy-Authorization` 请求头并通过公网 DNS 校验拦截非公网目标。

### 同会话 `idle` 热保活与实例回收

- 任务正常结束或等待审批暂停时，执行引擎调用 `parkIdle` 将活动实例转入 `idle` 状态（最长保活 5 分钟，且不超过原实例期限）。`idle` 仍占用 `agent_sandbox_owner_slot` 唯一槽位。
- 同账号同会话、且 `templateId`、`credentialVersion`、`allowInternet` 一致（且剩余保活与实例期限均超过 30 秒）时，直接复用远端实例免重建；跨会话或配置变更时先主动请求关闭驱逐原 `idle` 实例再建新实例；到期 `idle` 由回收器按 `idle_expired` 终止并释放槽位。
- SDK 的 `delete()` 为空实现，不能视作释放。控制面按原远端 ID 或创建操作核实后发 `DELETE` 并确认 `GET 404`；失败保留占用槽位与清理租约，由持久回收器继续收敛。
- SDK 连接状态使用独立 AES-256-GCM 加密（`owner` 与 `run` 作为 AAD），明文 token 仅驻留当前 Java 进程内存，不写入框架 checkpoint、任务快照、SSE 或日志。

### 只读任务怎样读附件

用户上传 `gateway.csv` 并选择「本次只读」。模型能看到文件名、类型、大小和任务内句柄 `input:1`，通过 `read_ref({"handle":"input:1"})` 分页读取文本。支持的图片可作为图片返回，其他二进制文件会收到无法直接读取的提示。这条路径也适用于没有启用沙箱的任务。

句柄按任务受理时的附件顺序分配，读取时重新校验归属。只有一个文件时，`input:2` 不可用。文件失效后其他文件也不会递补到这个位置。读取附件不会开放命令、文件写入或发布权限。可用[只读与引用验收](../../scripts/acceptance/agent/reading.py)核对这一过程。

### 文件边界、检查点与按需技能投影

- 沙箱输入投影 `WorkspaceInputNaming` 清洗本地文件名并拦截路径穿越及 `.env`、`.ssh`、`.aws`、`.npmrc`、`id_rsa`、`id_ed25519`、`agent-model.env` 等敏感名称。工作区产物与交付包限制为最多 32 文件、总计 32 MiB、单文件与 checkpoint tar 最多 6 MiB；相对路径最多 256 个 UTF-16 单元、8 段，拒绝符号链接、硬链接、设备节点、归档炸弹及输入/技能目录回写。
- 回合级增量检查点：`write_file`/`edit_file`/`execute` 执行期间不逐次全量 tar 上传；在整批沙箱工具调用完成（`TaskExecutionMiddleware.onActing` `doOnComplete`）及任务暂停/结束收口时，统一执行 1 次基于内容指纹的条件增量检查点并同步 `outputs/` 产物。仅当临时对象已确认写入 S3 且当前 fence 有效时才标为可恢复。
- `FencedSandbox` 维护最近持久化指纹 `lastSavedFingerprint`。存在历史指纹时优先运行远端条件脚本 `snapshot_if_changed.py`：未变化直接返回 `UNCHANGED:<sha256>`，同账号/任务/目标修订/同实例且无在途 `dispatched`/`unknown` 命令时，`WorkspaceCheckpoints.saveWithFingerprint` 复用已有物理临时对象创建逻辑检查点；发生变化则返回 `CHANGED:<sha256>` 并上传新 PAX tar。
- 恢复时仅恢复最新有效检查点。大批量只读 `inputs/` 投影通过 `E2bWorkspaceFiles.projectReadOnlyBatch` 分块打包确定性 ZIP（每块 ≤ 4 MiB、单次 ≤ 1,000 条目 / 32 MiB）交由 `project_readonly_zip.py` 解压并按 `root` 密封。开启 `allowInternet=true` 时，检查点与用户技能包优先签发 60 秒只读预签名 GET 由 E2B 直连拉取并核验字节数与 SHA-256，避免占用业务服务器出口流量；离线模式或预签名不可用时自动回退为服务端内联传输。
- `SandboxToolBindings` 为 `execute` 注入默认 `timeout=60`（上限 `180s`），并在返回 `ToolResultBlock` 前重检致命失败；执行收尾若沙箱已处于致命状态，跳过无效的 `pause:` 快照。
- 个人与内置技能由 `AgentSkills` 与 `SkillToolHandler` 按可信 owner 和任务冻结快照 `FrozenSkill` 过滤提供。`load_skill` 按需加载技能完整 `SKILL.md` 正文、附带文件列表与沙箱路径提示，并将已激活技能名持久化至 `agent_tasks.activated_skills`；首次激活 `SKILL.md` 时直接读取冻结快照，不需要额外访问 R2。
- 当 `TaskExecutionMiddleware.onActing` 分派技能读取工具前，会先通知 `DemandSandbox.notifySkillAccessed`：如果沙箱已经激活，则通过 `SandboxSkillProjector` 按需将对应技能增量挂载到 `/home/user/workspace/skills/<name>/`，避免并发 `execute` 找不到文件。自定义技能的附带文件由 `AssetSkillBundleStore`（带 32 MiB / 64 条目进程内 LRU 缓存）从私有 `assets` 读取，不扫描宿主机目录，也不向模型开放 `skill_manage`。远端 `mount_skills.py` 直接接收来自 PostgreSQL 的权威 `skillMd` 与可选伴生包（验证 `bundleSha256` 并自动跳过历史包中残留的 `SKILL.md`），依据组合摘要 `mountDigest = sha256(COALESCE(bundleSha256, "") + "\n" + sha256(skillMd))` 校验 `skills/.manifest.json`，既在纯 `SKILL.md` 修改时自动刷新挂载，又在未变更时零下载跳过并清理过期目录。

### 按需激活与实例续期

- `DemandSandbox` 实现 AgentScope `2.0.5` 的 Sandbox 与文件协议，构造、`start`、`getState` 及未使用时的 `close` 均不创建远端实例；首次实际 I/O 才触发围栏检查、投影与恢复，首次创建失败立即锁存，不隐式重试。框架内部消息总线使用独立内存文件系统，避免其默认轮询触发远端。
- 新实例默认按任务剩余时长与 10 分钟上限创建；持有实例期间后台控制任务定时巡检，距实例期限不足 2 分钟且预算允许时调用 E2B timeout 续期接口并回查 `running` 与 `endAt`，通过 revision CAS 更新持久期限。
- 续期核验返回 `sandbox_verification_unavailable` 且当前会话、目标修订与租约均有效且无在途/未知命令时，暂停新 I/O、对原实例做双轮指纹一致校验后保存恢复检查点，确认关闭原实例再从检查点重建新实例，已执行命令不重派。其他续期错误、业务截止或取消保留原致命错误，不自动恢复。

## 本地配置与模板

Java 通用沙箱运行依赖以下配置：

- 在「设置 / 连接与授权 / E2B」保存 API Key、固定模板 ID 并启用，按需配置 `allowInternet`（默认关闭）。
- 部署环境变量 `BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY`：独立随机 32 字节 Base64 主密钥，用于加密沙箱连接状态。
- 部署环境变量 `BACKEND_AGENT_CREDENTIAL_MASTER_KEY`：用于加密账号保存的工具与模型服务凭据；同时需要已启用的私有 S3 存储与账号模型配置。

业务运行不从环境变量或 `.local/e2b-sandbox.json` 自动加载模板 ID，模板构建输出仅供查阅并手动填入页面设置。`BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY` 需随部署秘密单独备份；密钥丢失会导致无法重连旧运行态，但不影响已保存到私有资产的产物与文件恢复。停写备份需停止整个应用与回收器，持久化产物参与常规 PG 与 S3 联合备份。

唯一模板构建脚本为 `backend/scripts/build_e2b_sandbox.py`（基于 `mcr.microsoft.com/playwright:v1.62.0-noble`），在 E2B 云端构建，不在业务服务器本地运行浏览器：

- APT 预装：基础与字体（`python3-venv`、`fonts-noto-cjk`、`fonts-noto-color-emoji`、`fonts-dejavu-core`）、搜索与文件工具（`ripgrep`、`fd-find` 及 `/usr/local/bin/fd` 软链、`jq`、`tree`、`file`、`patch`、`gawk`、`rsync`、`zip`、`unzip`）、数据与开发 CLI（`sqlite3`、`curl`、`git`）、文档与图表转换（`poppler-utils`、`pandoc`、`graphviz`、`librsvg2-bin`、`imagemagick`）。
- Python 独立环境 `/opt/dontskb-python` 预装：科学计算与表格（`numpy`、`pandas`、`scipy`、`scikit-learn`、`sympy`、`networkx`、`duckdb`、`matplotlib`、`seaborn`、`tabulate`、`openpyxl`、`xlrd`）、文档与图文处理（`pillow`、`cairosvg`、`pypdf`、`pdfplumber`、`pymupdf`、`python-docx`、`python-pptx`、`beautifulsoup4`、`lxml`、`markdown`、`jinja2`）、格式与网络工具（`pyyaml`、`tomlkit`、`pydantic`、`chardet`、`python-dateutil`、`httpx`、`requests`）。
- 渲染目录 `/opt/dontskb-render`（只读）包含 `playwright@1.62.0`、`scripts/e2b-renderer/render.cjs` 及锁定哈希的 `vendor/`，构建报告 `report.json` 记录 `programs: ['diagram-render', 'html-render']`；同时通过容器 `ENV`、`/etc/environment`、`/etc/profile.d/dontskb-env.sh`、`/etc/bash.bashrc` 与 `/usr/local/bin/node` 包装确保非登录 `sandbox.exec` 始终继承 `PLAYWRIGHT_BROWSERS_PATH` 与 `NODE_PATH`。
- 目录权限：`/home/user/workspace` 与 `/home/user/workspace/outputs` 为 `1777`，`inputs` 与 `skills` 为 `0555`（root 所有）。

## 验证入口

从仓库根目录运行。真实 E2B 用例上传一份 JSON，用 Python 读值绘图，按工作台返回的附件 ID 下载 PNG 和 JSON 并复核摘要、原值和跨账号隔离。使用脚本模型时，还会中断当前测试进程并从已保存的回合检查点继续，核对删除和改名仍生效。只有 `remote-cleanup.json` 中 `verified` 为真且 `forced` 为 0 才算产品自行完成回收。

```sh
# 离线单测与架构/契约检查（无需 Docker 或外部凭据）
(cd backend && ./mvnw -q -pl agent -am -Dsurefire.failIfNoSpecifiedTests=false -Dtest='*Sandbox*Test,*Skill*Test,*Workspace*Test' test)
python3 -m unittest discover -s backend/scripts/tests -v

# 隔离 PostgreSQL / S3 / Redis 验收（需先构建当前 JAR 与运行中的 Docker）
python3 backend/scripts/test_agent_sandbox.py --client-root /absolute/path/DontsKb

# 真实 E2B 远端验收（模型为确定性夹具）
python3 backend/scripts/test_agent_sandbox.py --client-root /absolute/path/DontsKb --real-e2b --env-file /absolute/private/agent-model.env

# 真实 E2B + 真实模型验收
python3 backend/scripts/test_agent_sandbox.py --client-root /absolute/path/DontsKb --real-e2b --real-model --env-file /absolute/private/agent-model.env

# 专用数据库持久化切片（脚本自动创建并清理临时 TEST_DATABASE_URL）
python3 backend/scripts/test_agent_sandbox.py --client-root /absolute/path/DontsKb --database-only --test-class SandboxPersistenceTest
```

浏览器自动化与模拟接口测试不能替代物理中文输入法、真机软键盘或屏幕阅读器验收；真实 E2B、真实模型与外部 MCP 需在对应凭据环境下分别验证。
