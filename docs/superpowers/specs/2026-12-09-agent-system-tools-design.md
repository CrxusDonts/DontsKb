# Agent 系统级工具（Phases 1–3）设计规格

## 1. 背景与目标

DontsKb 内置个人助手此前仅有 21 个核心工具原语，系统操作只覆盖知识页正文读写（`write_doc` / `edit_doc`）与最小化的收集条目创建（`create_capture`），无法完成日常知识库管理（收集整理与晋升、文档树与标签/版本/附件整理、博客发布与分享链接管理、工作区动态与偏好/技能治理）。

本规格采用 **Approach A（固定 24 原语 + 4 个按领域分组的系统工具 + 通用 `SYSTEM_ACTION` 提案）**，一次性设计并落地 Phases 1–3：

- **零 `reset_equipped_tools`**：4 个领域工具直接纳入核心 24 原语，保持整轮对话的 Prompt Cache 前缀稳定，避免工具切换导致缓存失效。
- **零数据库结构迁移**：`V3` 已移除 `agent_proposals` 的 `CHECK` 约束，`ProposalKind.SYSTEM_ACTION("system_action", "系统操作")` 与结构化 `SystemActionDetail` 直接写入现有 `kind` 与 `content_json` 列；保留历史 `capture_note` / `create_capture` 提案与轨迹完全可读。
- **统一审批与安全红线**：读写分离、可逆内部写操作支持 Bypass 自动批准并落盘 `OperationReceipt`；高敏对外公开动作强制人工确认；彻底排除高危凭据与不可逆物理删除操作。

## 2. 固定 24 核心原语清单

| 分类 | 原语（共 24 个） | 变更说明 |
| --- | --- | --- |
| 核心知识与引用（5） | `read_doc`, `write_doc`, `edit_doc`, `search`, `read_ref` | 不变 |
| 核心系统领域工具（4） | `capture`, `manage_doc`, `manage_blog`, `workspace` | `capture` 在活跃目录中替代 `create_capture`；新增 `manage_doc`、`manage_blog`、`workspace` |
| 核心交互、委派与定时（3） | `ask_user`, `delegate_tasks`, `manage_schedule` | 不变（定时任务执行期不挂载 `manage_schedule`） |
| 条件沙箱与图表渲染（6） | `render_diagram`, `read_file`, `write_file`, `edit_file`, `execute`, `publish_output` | 按 E2B/沙箱配置条件挂载 |
| 条件联网、外联与技能记忆（6） | `web_search`, `web_fetch`, `mcp_discover`, `mcp_call`, `load_skill`, `memory` | 按账号配置条件挂载 |

历史兼容约束：
- `AgentToolNames.CREATE_CAPTURE = "create_capture"`、`AgentToolCatalog` / `AgentTool` 与 `ProposalKind.CAPTURE_NOTE` 保留解码与只读展示能力；历史任务或历史工具轨迹仍可正常渲染。
- `ExecutionHistoryMapper` 的 `agent_proposals` 关联集合同时包含 `'capture'`, `'manage_doc'`, `'manage_blog'`, `'workspace'` 以及历史 `'create_capture'`。

## 3. 通用 `SYSTEM_ACTION` 提案契约

### 3.1 OpenAPI 与服务端模型

- `ProposalKind.SYSTEM_ACTION("system_action", "系统操作")` 同步加入 OpenAPI 的 `AgentProposal.kind`、`AgentOperationReceipt.action` 与 `AgentDeliveryItem.kind` 枚举。
- `AgentProposalDetail` 新增可空字段 `systemAction: AgentSystemActionDetail | null`。
- `AgentSystemActionDetail` 结构：
  - `domain`: `'capture' | 'document' | 'blog' | 'workspace'`
  - `action`: string（动作名，例如 `update`, `move`, `publish`, `share_create`）
  - `title`: string（中文标题，供审批卡片直接展示，如「发布博客文章」「移动文档到新父节点」）
  - `summary`: string（一句话变更摘要）
  - `riskLevel`: `'low' | 'medium' | 'high'`
  - `requiresExplicitApproval`: boolean（为 `true` 时服务端硬性禁止 Bypass 自动批准）
  - `targetRef`: `AgentWorkRef | null`（可选，例如 `DocumentRef`、`CaptureRef`）
  - `targetLabel`: `string | null`（目标资源可读名称）
  - `changes`: `Array<{ label: string; before?: string | null; after?: string | null }>`（字段级前后变更清单）

### 3.2 审批策略与安全红线

| 操作类别 | 默认审批模式 (`default`) | 自动执行模式 (`bypass`) | 落盘与回执 |
| --- | --- | --- | --- |
| 只读查询动作 | 直接执行并返回结构化 JSON | 直接执行并返回结构化 JSON | 无提案 |
| 可逆内部写操作 (`requiresExplicitApproval = false`) | 创建 `SYSTEM_ACTION` 提案并暂停等待人工确认 | 服务端自动批准（`autoApproved = true`）并原子执行 | 产生 `OperationReceipt` |
| 高敏对外操作 (`requiresExplicitApproval = true`) | 创建 `SYSTEM_ACTION` 提案并暂停等待人工确认 | **强制暂停等待人工确认，禁止自动批准** | 确认后执行并产生 `OperationReceipt` |

**强约束（服务端不变量）**：
1. `ApprovalService.createAutoApprovedSystemAction` 必须硬校验 `!content.detail().requiresExplicitApproval()`，违规直接抛出 `BusinessException(ErrorCode.INVALID_INPUT)`，确保即使调用方误用也无法绕过人工确认。
2. 高敏对外操作固定包括：`manage_blog(action="publish")` 与 `manage_blog(action="share_create")`，`riskLevel = "high"` 且 `requiresExplicitApproval = true`。
3. **绝对排除的安全红线（永不通过 Agent 工具暴露）**：
   - 认证、账号密码、设备会话与令牌管理；
   - API Key、模型提供商配置、出站代理配置；
   - 切换或修改审批模式（`default` / `bypass`）；
   - 不可逆物理删除（文档彻底删除、清空回收站、收集永久删除、资产物理清理等；只暴露可逆 `trash` / `restore`）。

## 4. 四大领域工具与动作矩阵

### Phase 1：`capture`（收集箱管理）

- **只读动作（4）**：`list`, `stats`, `get`, `list_tags`
- **写动作（11，均为可逆内部写 `requiresExplicitApproval = false`）**：
  - `create`（低风险；保留与既有短时 `CaptureGrantStore` 授权的兼容或走 `SYSTEM_ACTION` 流程）
  - `update`, `add_entry`, `update_entry`, `delete_entry`（删除单条子记录，中风险）, `add_tag`, `remove_tag`, `trash`（中风险）, `restore`（低风险）, `promote`（晋升为知识页，中风险）, `refresh_snapshot`（低风险）
- **排除**：任何物理永久删除动作。

### Phase 1：`manage_doc`（文档结构、标签、版本与附件管理）

- **只读动作（7）**：`tree`, `tags_list`, `doc_tags`, `links`, `versions`, `version_detail`, `attachments_list`
- **写动作（11，均为可逆内部写 `requiresExplicitApproval = false`）**：
  - `move`, `create_tag`, `rename_tag`, `set_tags`, `checkpoint`, `restore_version`（中风险）, `favorite`, `trash`（中风险）, `restore`（低风险）, `attach_asset`, `detach_asset`（中风险）
- **排除**：永久删除文档、清空回收站。

### Phase 2：`manage_blog`（博客与公开发布管理）

- **只读动作（4）**：`list`, `get`, `tags_list`, `share_list`
- **可逆内部写动作（3，`requiresExplicitApproval = false`）**：
  - `unpublish`（中风险，撤回公开）, `update_meta`（低风险）, `share_revoke`（中风险，撤销公开分享链接）
- **高敏对外写动作（2，`riskLevel = "high"`, `requiresExplicitApproval = true`，Bypass 下仍强制暂停）**：
  - `publish`（公开发布文章到博客）
  - `share_create`（创建可公开访问的分享链接）

### Phase 3：`workspace`（工作区状态、偏好与助手元信息）

- **只读动作（6）**：`activity`, `navigation`, `preferences_get`, `skills_list`, `conversations_list`, `schedules_list`
- **可逆内部写动作（2，`requiresExplicitApproval = false`）**：
  - `preferences_update`（低风险，仅允许白名单界面/写作偏好字段）
  - `skill_save`（低风险，保存用户自定义 Agent 技能）
- **架构边界**：`backend/agent` 定义 `WorkspaceActivityPort`，由 `backend/backend-app` 提供薄 Spring 适配器委托 `WorkspaceActivityService`，避免反向模块依赖。其余能力全部经由各领域公开 `*.api.*` 接口调用（`CaptureManageApi`、`KnowledgeManageApi`、`BlogManageApi`、`AccountPreferencesApi`）。

## 5. 测试与验收口径

- **单元测试**：覆盖 24 原语目录与准入测试、`SYSTEM_ACTION` 提案创建/确认/拒绝/Bypass 自动执行/高敏不可绕过保护、4 个领域工具的读写分发与安全红线断言、OpenAPI 契约测试与 ArchUnit/Checkstyle/FileLength（<= 600 行）检查。
- **真实集成测试（`AgentSystemToolsAcceptanceIT`）**：基于 PostgreSQL + Redis Testcontainers 端到端验证：
  1. 4 个工具的只读动作直接返回预期数据；
  2. `default` 模式下可逆写动作挂起 `SYSTEM_ACTION` 提案，确认后生效并记录回执，拒绝后不落盘；
  3. `bypass` 模式下可逆内部写动作自动批准执行（`autoApproved = true`）；
  4. `bypass` 模式下 `manage_blog(publish)` 与 `manage_blog(share_create)` 仍强制挂起为 `pending` 提案（`requiresExplicitApproval = true`），人工确认后才生效；
  5. 安全红线：非法/高危动作（如永久删除、改密、切审批模式）一律被拒绝。
