# Agent 原生语义与作品准备

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明 Agent 原生块级语义编辑工具、受控作品（Mermaid、draw.io、HTML、位图）准备与 E2B 离线渲染自检。总体执行边界见 [Agent 运行边界](../agent-runtime.md)，对外内容变更规范见 [对外内容操作](content-operations.md)。

模型在写作协作中只能准备候选稿与受控作品；正式文章落库必须经过不可变提案、确认（或会话审批模式）、`baseRevision` 乐观锁、知识模块事务和正式回执。模型输出自然语言结束不代表文章已保存。生产环境默认开放，不设功能总开关，能力随账号模型与工具配置就绪。

## 普通块语义

`get_document_capabilities(family)` 按需返回现行节点属性、28 类节点、8 类 marks、有效示例与语义动作；`family` 取值为 `summary`、`all`、`text`、`list`、`table`、`layout` 或 `media`。示例资源 ID 仅用于说明结构，不可直接充当当前账号资源。

| 操作 | 用途与边界 |
| --- | --- |
| `format_text` | 按精确文本与出现次数添加或移除 marks，保留其余样式，不跨硬换行或内部链接，避免与 `code` 样式冲突 |
| `convert_block` | 段落与标题互转，保留原 `blockId` |
| `wrap_blocks` / `unwrap_block` | 包装连续块或解除包装；折叠标题拆解时转为段落保留内容，不丢弃子块 |
| `edit_list` | 调整列表类型、编号起点、勾选状态、增删项及缩进/提升；任务列表去除勾选状态时产生告警 |
| `edit_columns` | 调整分栏比例与内容重排；减少列数时必须显式声明所有原有内容的去向 |
| `edit_table` | 支持跨合并格的行列增删、矩形合并/拆分、表头、宽度、对齐与单元格内容；合并时拼接原生子块，不把代码、列表、marks 或资源降级为纯文本 |

语义操作按数组顺序编译为既有的七类 `ContentEditOperation`，再交由正式编译器预览并冻结；确认落库时不重新执行模型语义。索引从 0 开始，单个编辑计划最多展开 100 条操作，任一步校验失败整体不写入正文。原生块操作同样保持可用。

## 特殊作品工具

- `read_block_source(documentId, blockId, expectedRevision, cursor?)`：读取本人文档中 Mermaid、draw.io、HTML 或允许的文本附件源码；游标绑定文章修订与源摘要，返回 `complete` / `truncated` 与冻结 `sourceMaterialId`，受任务材料条数与总字节预算约束，大源码不写入 SSE。
- `prepare_document_artifact(kind, ...)`：当读取回执带有 `editableArtifactKind` 时，可传入 `sourceMaterialId` 与 `edits`（每批 1 至 32 项，每项含 `oldText` 和 `newText`）；所有片段在同一份原件上唯一匹配，空 `newText` 表示删除，任一片段缺失、重复、歧义或重叠时返回该项诊断，整批不产生作品。新建作品可传完整源码或沙箱路径 `sandboxPath`；`kind=image` 仅接受 `sandboxPath`，经 `ImageIO` 核验图片格式与像素上限后存入私有资产并生成原生 `assetImage` 块。
- `revise_document_artifact(artifactRef, edits)`：基于确切版本继续修改已有作品；净结果与原文相同时返回 `no_change`。多批修改按版本串联，同一候选中不可独立替换同一块两次；HTML 省略 `externalResources` 时沿用原件配置。
- `inspect_document_artifact(artifactRef, view?, cursor?)`：按需查看已保存作品的校验报告（`summary`）、渲染预览页（`preview`）或分页完整源码（`source`）。

准备好的作品在原生候选中使用 `{type: "artifact", artifactRef: "...", attrs: {...}}` 插入；原块替换使用 `{type: "replace_artifact", blockId: "已读块", artifactRef: "..."}`，保留原 `blockId`、标题和排版属性。基于冻结源码生成的替换候选同时绑定原文章、原块与内容指纹：若用户已修改同一块，即使获取了更新的文章修订号也必须重读并重新生成；若仅有其他块变更，可在最新修订上继续提交。模型不能自行填写资产 ID 绕过当前任务的 `READY` 校验。

### 各类作品的校验与渲染边界

- **Mermaid**：在离线 E2B 沙箱内通过固定版本 Mermaid（`11.17.2`）执行真实 `parse` 与渲染，保存原始源码与实际 PNG，正文保持原生 Mermaid 代码块。
- **draw.io**：先做有界 XML 与压缩页解析、引用与资源检查，再通过固定 Graph / `mxCodec`（`26.2.2`）导出每一页 PNG；原始 XML 原样保存，正文引用首页预览，审批面展示全部页面。遇到未知图形、缺失字体、外部依赖或超预算时直接失败，不静默退化为矩形或丢页。
- **HTML**：源码上限 5 MiB。服务端先用 `jsoup`（`1.24.1`）校验完整 `html`/`body` 结构与外部资源声明，默认关闭外部资源（显式开启须在审批前标示）。如果账号已启用 E2B，`E2bArtifactRenderer.supportsHtmlRender` 会自动开启离线视觉渲染：`/opt/dontskb-render/render.cjs` 在完全断网的 Headless Chromium 中以 `1280×800` 视口加载页面，并按内容实际高度截图（高度钳位在 `[1, 3200]` 像素，加载与字体等待各 2000 ms、测量 5000 ms、稳定 300 ms）。渲染器拦截一切外链并记录 `externalBlocked` 与最多 10 条脱敏的 `pageerror` / `console.error` 诊断，将 PNG 返回给模型自检；Web 端继续沿用隔离 `iframe srcdoc` 展示。

## 账本、幂等与恢复

作品版本表、调用摘要、别名重放、累计材料预算与提案绑定均已纳入 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)。作品准备先在受租约 fencing 保护的事务内写入 `PREPARING`，再在事务外执行校验、渲染与幂等上传，最后复核当前设备会话与租约后切至 `READY`。

源码与每页预览各自拥有稳定上传操作键。上传结果未知时保留原版本、稳定键与保守预算占用，后续环境异常也不回退可能已写入的字节计数。环境故障仅重试原始源码，`STOPPED` 状态禁止再修订；同调用传入不同输入返回冲突，修订推进使用版本 CAS。

正式确认时，将作品标为 `BOUND`、执行文档 CAS 保存、更新当前与历史资源引用、落库操作回执与任务事件放在同一数据库事务中；修订冲突直接拒绝，不绑定作品也不改写 `baseRevision`。已绑定作品不可原地修改源码，后续整图调整需准备新作品。

`AgentProposalDetail.artifacts` 仅暴露作品 ID/版本、私有源码 `assetId`/哈希、全部预览 PNG 元数据及限制信息，不内联源码字节或执行凭据。私有字节仍由统一鉴权客户端拉取，预览加载失败时禁止确认并允许重试。

## 渲染后的模型视觉自检

当前使用 AgentScope Java `2.0.5` 官方发布包的 `ImageBlock` / `Base64Source`、`ToolResultBlock` 与请求映射：

- `prepare_document_artifact` 在渲染完成后返回校验报告与实际渲染 PNG；`inspect_document_artifact` 在 `view=preview` 时支持 `page`（从 1 开始），每次最多返回 4 页且合计不超过 8 MiB。
- 图片字节由后端通过 `AssetApi` 按可信 owner 先核验元数据再读取，并复核 PNG 签名、尺寸与执行租约；模型收到原生图片块，不会接触 S3 地址、签名 URL 或应用 Bearer。执行时间线仅记录非文本标记，不持久化 Base64。
- 超出单次页数或字节预算时需分批查看，读取失败不可视作自检通过。`READY` 仅说明机械渲染完成，模型仍需基于图片核对排版、留白、文字与连线，发现问题应基于原作品版本调用 `revise_document_artifact` 修正。
- Web 原生正文已展示 Mermaid 图时，不再重复堆叠缩略图与冗余尺寸文案，保留附件可用性检查与失败重试；draw.io 保留多页预览入口；放大查看器跟随工作区明暗主题，不强制黑底。

## 通用沙箱执行模板

图表与 HTML 视觉渲染共用通用 E2B 沙箱模板中的预置程序。`E2bArtifactRenderer` 将渲染输入编码为 JSON，调用 `SandboxExecutionTemplate` 执行 `/opt/dontskb-render/render.cjs`，再解码校验页数、诊断与 PNG；不再维护第二套渲染 SDK 工厂或独立容器渲染器。`E2bRuntime`、`E2bExecutionSession` 与 `E2bFiles` 统一基于 AgentScope Java `2.0.5` 管理创建、连接、有界字节传输、取消与回收。

一份 E2B 私有模板（基于 `mcr.microsoft.com/playwright:v1.62.0-noble`）同时包含 Python 数据依赖、Node Playwright `1.62.0`、Mermaid `11.17.2`、draw.io `26.2.2` 与 `fonts-noto-cjk`。渲染脚本与锁定哈希的 `vendor/` 只读挂载于 `/opt/dontskb-render/`，业务服务器不运行浏览器或 Node。

```sh
python3 -m venv .local/e2b-build-tools
.local/e2b-build-tools/bin/pip install -r backend/scripts/e2b-renderer/requirements.txt
.local/e2b-build-tools/bin/python backend/scripts/build_e2b_sandbox.py --env-file /absolute/private/agent-model.env --activate-local
```

构建过程在 E2B 云端完成，构建报告写入 `.local/e2b-sandbox-builds/{build}/report.json`（含 `programs: ['diagram-render', 'html-render']` 与依赖摘要）。模板 ID 通过「设置 / 连接与授权 / E2B」保存并按任务冻结版本，详见 [工具服务设置](tool-service-settings.md) 与 [代码沙箱](agent-sandbox.md)。

### 渲染隔离、超时与容量上限

- **网络与安全**：渲染实例始终强制 `allowInternet=false`（`allow_internet_access: false` + `network.denyOut: ["0.0.0.0/0"]`）、关闭公网入站、启用 `secure: true`，禁用重定向与隐式重试；若账号启用了 `outbound_proxy`，服务端访问 E2B 控制面/运行面经 `/proxy` 中继。
- **超时与并发**：
  - 沙箱内层命令硬杀超时：`timeout --signal=KILL 30s`；
  - `SandboxExecutionTemplate` 命令超时：`35s`；
  - 单次 E2B HTTP 会话：`readTimeout=40s`、`callTimeout=45s`、实例生命周期上限 `90s`；
  - 单 JVM 并发限制：`Semaphore(2, true)`（最多 2 份并行远端渲染）。
- **输入输出与作品预算**：
  - 渲染 JSON 输入上限 `20 MiB`，输出协议上限 `30 MiB`，公共 HTTP 响应上限 `32 MiB`；
  - Mermaid 源码 ≤ `50,000` 字符 / `500` 条边；draw.io 源码 ≤ `2 MiB`、展开 XML ≤ `8 MiB`、最多 `10` 页 / `5,000` cell；HTML 源码 ≤ `5 MiB`；
  - 单张 PNG ≤ `4096×4096`、`16M` 像素、`10 MiB`，单作品全部预览页合计 ≤ `20 MiB`；
  - 单任务累计生成作品材料 ≤ `50 MiB`，最多准备 `10` 次作品；模型内联参数 `64 KiB` 上限与展开后 `8 MiB` 正文准备预算各自独立校验。

## 验证入口

```sh
# 离线局部编辑、原文不匹配、修订冲突、审批与幂等回执回归（确定性模型夹具）
python3 backend/scripts/test_agent.py --client-root . --scenario rich-content

# 富文本相关独立回归
python3 backend/scripts/test_rich_content.py

# 真实 E2B 图表/HTML 渲染验收（需显式测试 E2B Key 与模板 ID，隔离 PG/Redis/S3）
python3 backend/scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario artifacts
```

离线模拟与开发机浏览器测试不替代真实模型推理、外部 MCP、原生端、物理输入法及屏幕阅读器验收。
