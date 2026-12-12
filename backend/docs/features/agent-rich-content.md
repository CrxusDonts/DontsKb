# Agent 原生文档写作与图表渲染

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明 Harness v3 的无状态单跳文档读写工具（`read_doc`、`write_doc`、`edit_doc`）、`render_diagram` 离线渲染自检与 E2B 通用渲染模板。总体执行边界见 [Agent 运行边界](../agent-runtime.md)，对外内容变更规范见 [对外内容操作](content-operations.md)。

模型在写作协作中通过无状态应用服务 `DocumentAuthoringService` 编译并提交文档变更，不再维护独立草稿候选表或作品版本表：

- **Default 审批模式**：单跳编译并冻结不可变提案（`agent_proposals`），工具抛出 `ToolSuspendException("awaiting_approval")` 挂起任务，等待用户确认后再经 `baseRevision` 乐观锁与知识模块单事务落库；
- **Bypass 免审批模式**：在当前可信会话与租约围栏内直接原子提交至知识库并记录 `auto_approved=true` 审计提案，同时保留 `knowledge_document_versions` 不可变改前历史快照以便随时恢复。模型仅输出自然语言结束不代表文章已保存。

## 无状态文档读写原语

| 工具 | 用途与边界 |
| --- | --- |
| `read_doc` | 按 `documentId` 读取文档标题、当前 `revision`、结构化块与 Markdown 正文；支持 `offset` UTF-8 字节分页（`BoundedToolOutput`）及按 `blockId` 聚焦读取 Mermaid / draw.io / HTML 等块源码，同时自动登记本轮阅读证据 |
| `write_doc` | 新建文章或整体重写已有文章（`documentId` + `baseRevision`）；支持内联 `markdown` 或沙箱路径 `sandboxPath`，自动解析指向 `outputs/...` 相对路径的 Markdown 图片引用（有产物记录时零沙箱解析并校验归属与像素上限） |
| `edit_doc` | 面向已读文章的精准局部编辑（绑定 `documentId` + `baseRevision`）；支持 `replace_text`（唯一匹配校验，重复或缺失直接返回 `ambiguous_match` / `target_not_found` 零副作用拒绝）、`replace_block`、`insert_after`、`insert_before`、`delete_blocks`、`append`、`prepend`，可从内联 `markdown`、结构化 `blocks` 或 `sandboxPath` 展开并编译为既有 `ContentEditOperation` 事务提交 |

文档写作语法与受控可视化块（思维导图、图表、指标卡、时间线、标签页、draw.io、HTML）约定按需通过 `load_skill` 加载对应技能规范，不在静态系统提示词中长期常驻。所有编辑操作在单事务内经正式 `KnowledgeEditApi` / `EditorContent` 校验预算（深度 64、50,000 节点、100 资源）与 `baseRevision` CAS，任一步失败整体不写入正文。

## `render_diagram` 离线渲染与视觉自检

`DiagramRenderTool` 暴露统一的 `render_diagram(kind, source|sandboxPath, title?, externalResources?)`（仅账号配置 E2B 时挂载），覆盖 `mermaid`、`drawio` 与 `html` 三类作品；执行前先通过 `ActiveRenderSession` 优先复用当前任务已激活的热 E2B 沙箱，未激活时再按需冷启动：

- **Mermaid**：在离线 E2B 沙箱内通过固定版本 Mermaid（`11.17.2`）执行真实 `parse` 与渲染，返回诊断与经 `ImageDownscaler` 缩放的 PNG 供模型视觉自检，不额外上传永久资产（模型确认排版无误后直接将 Mermaid 代码块写入 `write_doc` / `edit_doc`）。
- **draw.io**：先做有界 XML 与压缩页解析、引用与资源检查，再通过固定 Graph / `mxCodec`（`26.2.2`）导出每一页 PNG，并将原始 XML 与预览图幂等上传为不可变私有资产；遇到未知图形、缺失字体、外部依赖或超预算时直接失败，不静默退化。
- **HTML**：源码上限 5 MiB，由 `jsoup`（`1.24.1`）校验完整 `html`/`body` 结构与外部资源声明（默认关闭外部资源，显式开启须传 `externalResources=true`）。在完全断网的 Headless Chromium 中以 `1280×800` 视口加载并按实际高度截图（高度钳位在 `[1, 3200]` 像素，加载与字体等待各 2000 ms、测量 5000 ms、稳定 300 ms），拦截一切外链并透传 `externalBlocked` 与最多 10 条脱敏的 `pageerror` / `console.error` 诊断，同时上传不可变 `text/html` 私有资产供文章块引用；Web 端沿用隔离 `iframe srcdoc` 展示。

## 审批落库、幂等与视觉自检边界

- 所有文档提案、操作回执与任务事件均已纳入 2026-12-06 单文件 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)（历史 `agent_document_candidates` 与 `agent_document_artifacts` 系列表已随 Harness v3 彻底下线）。
- 确认审批或 Bypass 原子提交时，文档 `baseRevision` CAS 保存、当前与历史资源引用投影、操作回执与任务事件在同一 PostgreSQL 事务内完成；遇到 `revision_conflict` 直接拒绝且不改写 `baseRevision`。
- `render_diagram` 返回的预览图使用 AgentScope Java `2.0.5` 原生 `ImageBlock` / `Base64Source`（单次最多内联 4 页，且全部经 `ImageDownscaler` 控制尺寸与体积，仅在当前会话模型支持视觉输入时附带图像块）；执行时间线仅记录非文本标记，不持久化 Base64。
- 模型收到渲染 PNG 后应检查排版、留白、文字与连线，发现问题直接修改源码并重新调用 `render_diagram` 复检，确认无误后再经 `write_doc` / `edit_doc` 写入正文。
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
  - 沙箱源路径读取上限 `2 MiB`；单次内联视觉预览最多返回 `4` 页且统一经 `ImageDownscaler` 缩放；展开后 `8 MiB` 正文提交预算独立校验。

## 验证入口

从仓库根目录运行 `python3 backend/scripts/test_agent.py --scenario delivery`，用本地模拟模型验证局部修改、审批和回执。检查改标题的结果时，除了标题和版本，还要确认原有正文完全保留。

验证图表源码、渲染器与文档工具契约，可在 `backend/` 运行以下测试。

```sh
./mvnw -pl agent -am -Dtest=ArtifactSourceTest,ArtifactRendererTest,E2bArtifactRendererTest,DocumentToolContractTest -Dsurefire.failIfNoSpecifiedTests=false test
```

要验证真实模型读图、修改图表和写入正文，请按[测试说明](../../../docs/testing-and-environments.md)准备私有环境文件，选择 `document-workflows` 的 `mermaid` 或 `drawio` 场景。离线测试不调用真实 E2B。
