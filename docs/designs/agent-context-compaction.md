# Agent 上下文自动压缩与手动会话压缩

[首页](../../README.md) / [文档中心](../README.md) / Agent 设计

为解决单次长任务上下文膨胀与跨多轮长会话瘦身问题，DontsKb 采用「L1 零成本微压缩 + L2 任务内自动摘要压缩 + 可配模型窗口 + 手动会话压缩」四层体系，不启用依赖宿主磁盘且绕过预算/租约围栏的框架内置压缩器。

## 1. 模型上下文窗口与超窗识别

- **可选配置**：`ModelExecutionOptions` 新增可选 `contextWindowTokens`（`8_192..4_000_000`，显式填写时须大于 `maxOutputTokens`），随现有 `agent_model_profile_versions.options` JSONB 持久化，Web 与 Flutter「设置 → 模型服务 → 高级设置」提供留空自动输入项。
- **自动推断（`ModelContextWindowPolicy` / `ModelContextWindows`）**：留空时按「内嵌目录快照精确/归一化匹配（`backend/agent/src/main/resources/agent-models/context-windows.json`，可通过 `python3 backend/scripts/refresh_model_context_windows.py` 从 `models.dev` 与 OpenRouter 刷新）→ 主流模型族前缀兜底 → 默认 `500_000`」解析生效硬窗口：
  - OpenAI：`gpt-6*` / `gpt-5.5–5.6` / `gpt-5.4`（`1_050_000`），`gpt-5.0–5.3` / `5.4-mini` / `5.4-nano` / `5.6-cyber`（`400_000`），`gpt-4.1*`（`1_047_576`），`o3*`/`o4*`（`200_000`），`gpt-4o*`/`o1*`（`128_000`）。
  - Anthropic：`claude-*-5*` / `claude-opus-4.6+` / `claude-sonnet-4.5+`（`1_000_000`），其余早期 `claude-*`（`200_000`）。
  - Google：`gemini-*` 主力模型（`1_048_576`），`gemini-omni-*` / `*-image`（`131_072` / `65_536`），`gemma-4*`（`262_144`）。
  - 国产与开源主流：`deepseek-v4*` / `glm-5.2+` / `kimi-k3*` / `hy4*` / `mimo-v2*` / `mistral-large-4*`（`1_048_576`），`qwen4*` / `qwen3.7–3.8*` / `minimax-m3+/m4*`（`1_000_000`），`grok-4.20`（`2_000_000`）/ `grok-4.3`（`1_000_000`）/ `grok-4.5–4.7`（`500_000`），`qwen3` 开源尺寸 / `kimi-k2*` / `hy3*` / `seed-2*`（`262_144`），`deepseek-v3*/r1*`（`163_840`）；其余未知模型默认 **`500_000`**。
  - 主动触发阈值：显式配置与自动推断统一按 `floor((W - reservedOutput - schemaTokens) * 0.80)` 计算，不再施加固定软护栏截顶。
- **双端超窗识别（`ContextOverflowDetector`）**：统一遍历异常 cause 链，覆盖 OpenAI Responses（HTTP 413、`context_length_exceeded`、400 上下文长度消息）与 Gemini（400 `INVALID_ARGUMENT` + token 超限消息），映射为可恢复的 `ContextWindowOverflowException`。

## 2. L1 零成本微压缩（`ToolResultProjection`）

- 折叠范围扩展：父任务将倒数第 4 次之前且超 `8 KiB`（或内联工具结果总计超 `96 KiB`）的旧只读/可恢复工具返回存至 `ExecutionResults` 换为含 `resultRef`、`byteLength` 与前 160 字符 `preview` 的轻量存根，覆盖 `search_knowledge`、`read_capture`、`query_connection`、`read_document`、`open_reference`、`execute`、`read_file`、`list_files`、`glob_files`、`grep_files`、`tavily_*`、`delegate_tasks`、`list_connection_*`。
- 严格保护集：最近 4 次结果、失败结果、图片/二进制结果、结构化编辑基准与提案/审批/回执工具（`read_document_blocks`、`read_block_source`、`prepare_*`、`revise_*`、`inspect_*`、`apply_*`、`create_capture_note`、`ask_user`、`request_mcp_access`）永不折叠。

## 3. L2 任务内自动摘要压缩（`ContextCompactionMiddleware`）

- 挂载在主 `HarnessAgent` 的 `onReasoning`（`order = 5000`，先于 `TaskExecutionMiddleware`），通过 AgentScope 2.0.5 公开 API `RuntimeContext.resolveAgentState(ctx, agent).contextMutable()` 原地写回断点，随 `JdbcAgentStateStore` 持久化，零宿主文件写入。
- **原子轮次切分**：`SYSTEM` 提示词常驻；将含 `ToolUseBlock` 的助手消息与其紧随的全部 `ToolResultBlock` 打包为不可分割的原子轮次单元，绝不拆散配对；保留尾部活跃上下文（至少 2 个原子单元，约占有效窗口 20%、上限 `24_000` tokens）。
- **受控摘要与应急重试**：通过 `SelectedTaskModel.forCompaction()` 走共享 `AgentModelGate` 与父任务预算（不改写父在途投影、不向主回答推送正文），在独立虚拟线程 `compactionScheduler` 上以非阻塞 Reactor `Mono` 执行（单次上限 `90s`，不再阻塞主 `BoundedAgentIo`），与手动压缩统一对齐推理强度降级（Responses `high`/`medium` -> `low`，Gemini 保持 `null`）及终态/非空校验；按 `completion/context-compaction.md` 保留目标、已核实结论、冻结 `materialId`/文件路径/`resultRef`、已提交回执与待办。若放行推理后尚未输出任何可见内容即触发 `ContextWindowOverflowException`，自动执行一次应急压缩（仅保尾部 1 个原子单元）并无缝重试；若仍超限则上抛 `AGENT_SCOPE_REQUIRED`。
- **执行线轻提示**：压缩完成时向 `ExecutionHistoryStore` 写入一条 `ExecutionItemKind.COMPACTION`（`name = "context_compaction"`）记录，Web 与 Flutter 在执行时间线展示「已自动压缩较早上下文 · 释放约 Xk tokens」，点击按需展开查看交接摘要。

## 4. 手动会话级压缩（`POST /api/v1/agent/conversations/{id}/compactions`）

- **数据模型（`V29__agent_context_compaction.sql`）**：新增 `agent_conversation_compactions` 表（按 `(owner_id, conversation_id, operation_id)` 幂等），放宽 `agent_execution_items_kind_check`、`agent_conversation_messages_role_check` 与 `agent_conversation_messages_kind_check` 以支持 `compaction` / `system` / `compaction_summary`。
- **三段式异步编排与严格递增超时链**：`AgentController` 返回 `DeferredResult<ApiResponse<ConversationCompactionView>>(92_000L)`（严控在 Cloudflare 100s 回源上限与客户端 105s 超时之内），超时回调显式执行 `future.cancel(true)` 并阻止孤儿提交；`ConversationCompactionService` 按 `ownerId:conversationId:operationId` 做在途去重：(1) 短事务加会话锁校验归属、设备活跃、幂等、无活动任务（否则 `409`）与存在新增可压缩历史（否则 `400`），收集上次压缩点之后的终态任务与分支历史并释放锁；(2) 在 `agentIoExecutor` + `AgentModelGate`（门禁等待 `15s` + 模型上限 `min(72s, requestTimeoutSeconds)`，最坏 `87s < 92s`）下调用会话绑定模型生成结构化交接摘要（≤ 8,000 字，保留最高 `16_384` 输出上限并将 Responses 的 `high`/`medium` 推理强度降为 `low`、Gemini 保持 `null` 以防思考阶段截断，支持可选 `instruction` 保留重点）；(3) 在 `agentIoExecutor` 异步线程上执行短事务复验并发状态与取消标记，原子写入 `agent_conversation_compactions` 与一条可见 `system/compaction_summary` 会话消息，并同步计算压缩后权威 `contextUsage` 随 `ConversationEventKind.MESSAGE` 推送 SSE。
- **实时上下文占用投影（`AgentSnapshot.contextUsage` 与真实 Provider Token 实时结算）**：`AgentService.snapshot` 在单一 `REPEATABLE_READ` 只读事务内经 `ConversationContextUsageCalculator` 计算当前占用，表盘分母 `meterMaxTokens` 直接等于真实生效硬窗口 `hardWindowTokens`（如 `gemini-4-neon` `1,048,576`，未知模型默认 `500,000`），`triggerTokens` 统一标明有效输入窗口 80% 处的自动压缩触发线。`ModelRequestObservation` 同时结算 Gemini（缺失可选字段 `thoughtsTokenCount`/`toolUsePromptTokenCount`/`cachedContentTokenCount` 按 0 参与核验）与 OpenAI Responses 的真实 `inputTokens`/`outputTokens`，并经 `ExecutionUsageView.latestInputTokens` 支持多轮尝试任务在 `exact` 模式下精准对齐真实输入（保证 `sum(breakdown) == usedTokens == exactInput`）；父任务每次主模型结算成功及任务进入终态（`completed`/`blocked`/`cancelled`）时均经轻量单表投影同事务随 SSE 推送最新 `contextUsage`，运行中与结束后无需刷新即可实时更新。
- **历史窗口截断**：`ConversationHistory.freeze` 以最近一次会话压缩锚点为界，将锚点及之前历史收敛为 `HistoryWindow.compactionSummary`，仅保留锚点之后的完整轮次，同时保留全部 `WorkingSet` 短句柄与原页面历史记录。
- **跨端交互**：Web 与 Flutter 均将 Cuelark `ContextMeter` 环形表盘（Flutter 原生 `CustomPainter` 1:1 对齐）收口至输入框底栏模型选择器旁（桌面向上弹 Popover、移动根导航弹 BottomSheet 覆盖底栏），点击展开「占用明细 + 会话统计 + 内置压缩上下文表单」一体化面板，并随 SSE 实时刷新；时间线中将 `compaction_summary` 渲染为默认折叠的细线分割条，点击展开 Markdown 交接摘要。
