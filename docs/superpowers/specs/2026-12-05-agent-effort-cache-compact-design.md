# Agent 思考强度、Prompt 缓存命中率与 `/compact` 极简遥测全栈设计规格

- **状态**：已实施（全栈已按本规格落地并通过验证）
- **适用范围**：Java 后端（`backend/agent` + `backend/backend-app`）· OpenAPI & `@dontskb/api-client` · Web（`apps/web`）· Flutter 原生客户端 macOS / Android（`apps/flutter_client`）
- **视觉母本**：[DESIGN.md](../../../DESIGN.md) · [Native 设计系统](../../design/design-system.md) · [产品共识](../../product.md)
- **前置参考**：[Agent Bypass 模式设计稿](2026-12-04-agent-bypass-mode-design.md) · [Agent 运行说明](../../agent-runtime.md) · [数据库迁移与运维](../../operations.md)
- **已确认产品决策**：思考强度采用 **方案 A（会话级覆盖）**，并在交互上**整合进模型选择器**（零额外底栏胶囊）——零配置自动推断模型可用档位，在同一个模型弹层/抽屉内一站式选模型与调强度并持久化于对话，不污染其他对话或模型全局默认值

---

## 1. 背景与现状核查（源码与依赖实证）

结合实机截图反馈与 `backend/agent`、`apps/web`、`apps/flutter_client` 及本地 Maven 仓库源码逐项核验，当前 Agent 输入框控制与遥测面板存在 **3 组紧密关联的体验断层**：

| # | 领域 | 源码与依赖实证锚点 | 当前痛点与根因 |
| --- | --- | --- | --- |
| 1 | **思考强度（Thinking Effort）** | [ModelProfiles.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/model/ModelProfiles.java#L498-L528)<br>[AgentModelFactory.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/AgentModelFactory.java#L151-L159)<br>[model-profile-editor.tsx](../../../apps/web/src/features/settings/model-profile-editor.tsx#L430-L517)<br>[agent_model_editor.dart](../../../apps/flutter_client/lib/features/agent/agent_model_editor.dart#L330-L349) | ① 用户必须进入「模型高级设置」手打逗号分隔的 `supportedEfforts` 字符串，心智负担重且容易拼错；② 对话输入框无任何切换入口，想临时从「中」切到「高/极高」只能跑去改全局模型配置；③ 后端硬编码拦截 `apiStyle == "gemini"` 的一切 `reasoningEffort`/`supportedEfforts`/`reasoningSummary`，但经查本地 `com.google.genai:google-genai:1.58.0` 与 `GeminiVisualFormatter` 源码，**Gemini 2.5（`thinkingBudget`）与 Gemini 3+/4+（`thinkingLevel`）均可无需补丁第三方包直接原生接入**。 |
| 2 | **Prompt 缓存命中率** | [ModelRequestObservation.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/ModelRequestObservation.java#L231-L241)<br>[ModelRequestObservation.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/ModelRequestObservation.java#L431-L461)<br>[TaskBudgetMapper.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskBudgetMapper.java#L36-L43)<br>[TaskMapper.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskMapper.java#L55-L57) | ① OpenAI `responses` 与 Google `gemini` **双协议的真实 `inputTokens` 与 `cachedTokens` 早已完整结算落库**到 `agent_model_reservations`，但前端上下文浮层完全未展示；② 实查发现 [TaskMapper.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskMapper.java#L55-L56) 在 `mr.unknown_attempts > 0`（任何任务运行中或在途/曾失败尝试）时会将 `executionUsage.inputTokens`/`cachedTokens` 置 `NULL`，且 [TaskContextRow.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskContextRow.java) 未查用量——因此必须由后端直接聚合已结算行写入 `ConversationContextUsage.promptCache`，而非在前端粗糙相加 `TaskView.executionUsage`。 |
| 3 | **上下文浮层与 `/compact`** | [conversation-compaction-popover.tsx](../../../apps/web/src/features/personal-agent/conversation/conversation-compaction-popover.tsx#L325-L398)<br>[context-meter.tsx](../../../apps/web/src/features/personal-agent/cuelark/context-meter.tsx#L167-L179)<br>[agent_context_meter.dart](../../../apps/flutter_client/lib/features/agent/agent_context_meter.dart#L296-L382)<br>[agent_context_meter.dart](../../../apps/flutter_client/lib/features/agent/agent_context_meter.dart#L733-L852) | ① 遥测浮层内硬塞了 `保留重点（可选）` 输入框与整宽亮黄 Glow「压缩上下文」大按钮，视觉喧宾夺主、违背 [DESIGN.md](../../../DESIGN.md) 静谧纪律；② Flutter 实机出现 **两处明确 Bug**：`shadcn_ui` 的 `ShadPopover` 硬编码了 `DefaultTextStyle(textAlign: TextAlign.center)` 导致 `约 826k 自动压缩`、`系统与工具`、`对话历史`、`保留重点（可选）` 与页脚全部异常居中；同时触发按钮的 `Tooltip('上下文窗口 · 1%')` 在浮层打开后未关闭，直接压盖在浮层底部页脚文字之上；③ 输入框 `/` 菜单目前仅支持挂载技能，缺少业界标准的 `/compact [保留重点]` 斜杠命令。 |

---

## 2. 总体架构与设计边界

三项升级共享同一条清晰的全栈链路：后端提供权威策略、增量状态与真实遥测，OpenAPI 统一契约并生成 `@dontskb/api-client`，Web 与 Flutter 在 Native iOS 26 Liquid Glass 语言下保持 100% 交互与视觉对等。

```mermaid
flowchart LR
  subgraph Backend["Java Backend (backend/agent)"]
    P["ModelReasoningEffortPolicy<br/>3-tier 推断 + 压缩降档"]
    M["ModelProfiles + V30<br/>conversation.reasoning_effort"]
    G["AgentModelFactory +<br/>GeminiVisualFormatter<br/>thinkingLevel / thinkingBudget"]
    C["TaskBudgetMapper 聚合<br/>settled input & cached"]
    U["ConversationContextUsage<br/>+ promptCache"]
    P --> M
    M --> G
    C --> U
  end

  subgraph Contract["OpenAPI & SDK"]
    O["openapi.yaml<br/>+ @dontskb/api-client"]
  end

  subgraph Clients["Web & Flutter (macOS / Android)"]
    E["统一模型与思考强度选择器<br/>Model · 高 + 底部 Segmented"]
    S["统一 / 斜杠菜单<br/>命令(/compact) + 技能"]
    T["瘦身只读上下文浮层<br/>窗口 + 左对齐拆解 + 缓存命中率"]
    MS["模型设置预设 Chips<br/>1-click 启用/自定义"]
  end

  Backend --> O
  O --> E
  O --> T
  O --> MS
  S -->|"POST /conversations/{id}/compactions"| Backend
```

### 非目标与反目标

- **绝不补丁或重打包第三方依赖**：遵守 [backend/AGENTS.md](../../../backend/AGENTS.md)，`GeminiVisualFormatter` 仅通过公开继承 `GeminiChatFormatter` 覆写 `applyOptions`，不修改任何 `io.agentscope` 或 `com.google.genai` 类。
- **绝不改写已应用基线迁移（`V1`–`V29`）**：仅新增 `V30__agent_conversation_reasoning_effort.sql` 增量迁移。
- **绝不在输入框底栏增加独立思考强度胶囊，也绝不给未知或非推理模型展示误导性档位**：思考强度统一整合进模型选择器（零底栏额外按钮）；当生效档位数 `<= 1` 时触发器仅展示模型名、弹层内隐藏底部「思考强度」分段区；模型设置页提供一键预设开启。
- **绝不伪造缓存命中率**：提供方未返回 token 用量或本会话尚无已结算请求时彻底省略该行；仅在 `settledRequests > 0 && inputTokens > 0` 时如实呈现。
- **绝不让 `/compact` 泄露为普通聊天消息**：无论会话处于空闲、运行中、未创建（`__new__`）还是参数超长（`> 500` 码点），提交拦截器都必须在最前拦截，绝不透传至 `POST /api/v1/agent/conversations/{id}/messages`。
- **绝不在上下文遥测浮层保留重型表单和大号黄色按钮**：所有压缩触发收敛至 `/compact` 命令流，浮层仅保留安静、轻量的只读遥测与底部一行静默快捷入口。

---

## 3. 升级一：零配置自动推断 + 会话级可覆盖「思考强度」（方案 A）

### 3.1 本地 Maven 依赖能力实证（100% 源码验证）

对 `~/.m2/repository` 中项目当前依赖的实际字节码与源码进行了逐行核对：

1. **OpenAI Responses 协议（`agentscope-extensions-model-openai-official:2.0.5` + `openai-java-core:4.52.0`）**：
   - `ResponsesRequestMapper.buildReasoning(GenerateOptions)` 读取 `options.getReasoningEffort()` 并调用 `ReasoningEffort.of(value).validate()`。
   - `com.openai.models.ReasoningEffort$Known` 枚举包含 **7 个合法值**：`NONE`、`MINIMAL`、`LOW`、`MEDIUM`、`HIGH`、`XHIGH`、`MAX`（小写线值分别为 `none`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`）。**注意**：`.validate()` 会直接拒绝上述 7 个枚举以外的任意字符串，因此服务端在保存模型配置时必须做规范化与白名单校验，防止运行时 500。
2. **Google Gemini 协议（`agentscope-extensions-model-gemini:2.0.5` + `google-genai:1.58.0`）**：
   - `com.google.genai.types.ThinkingConfig.Builder` **完整原生支持 3 个字段**：
     - `includeThoughts(boolean)`：是否在响应流返回 `Part(thought=true)` 思考摘要（`GeminiResponseParser` 已自动解析为 `ThinkingBlock` 供前端 `思考过程` 展示）；
     - `thinkingBudget(Integer)`：**Gemini 2.5 系列专用**（`0` 关闭思考、`-1` 自动、正整数为 token 上限）；
     - `thinkingLevel(ThinkingLevel)` / `thinkingLevel(String)`：**Gemini 3+ / 4+ 系列专用**，`ThinkingLevel.Known` 包含 `MINIMAL`、`LOW`、`MEDIUM`、`HIGH`，且字符串构造器 `new ThinkingLevel(String)` 支持透传未来/扩展档位（如 `XHIGH`）。
   - **关键互斥约束**：Google Gemini API 严禁同一请求同时携带 `thinkingLevel` 与 `thinkingBudget`，否则返回 `400 Bad Request`。
   - **AgentScope 适配缺口与零补丁解法**：`GeminiChatFormatter.applyOptions` 仅读取 `GenerateOptions.getThinkingBudget()`，未读取 `getReasoningEffort()`；但 `GeminiChatModel.doStream0` 每次请求都会调用 `formatter.applyOptions(configBuilder, options, defaultOptions)`，而项目现成的 [GeminiVisualFormatter.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/GeminiVisualFormatter.java) 已直接继承 `GeminiChatFormatter`。因此只需在 `GeminiVisualFormatter` 中覆写 `applyOptions`，零第三方补丁即可原生下发 `thinkingLevel` / `thinkingBudget` / `includeThoughts`！
   - **多轮工具调用回放安全性**：[ModelStreamSupport.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/ModelStreamSupport.java#L58-L63) 与 [SelectedTaskModel.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/SelectedTaskModel.java#L722-L747) 已将非加密 `ThinkingBlock` 在后续轮次剥离，同时通过 [GeminiToolSignature.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/GeminiToolSignature.java) 精确保留 `ToolUseBlock` 的 `thoughtSignature` 字节签名；[ModelRequestObservation.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/ModelRequestObservation.java#L402-L411) 的 `WireGenerationConfig` 已标注 `@JsonIgnoreProperties(ignoreUnknown = true)`，序列化 `thinkingConfig` 不会破坏出站 `maxOutputTokens` 字节核验。

### 3.2 纯应用层策略：`ModelReasoningEffortPolicy`

在 `backend/agent/src/main/java/com/donts/backend/agent/application/model/ModelReasoningEffortPolicy.java` 新建纯应用层策略类（零框架/SDK 依赖，严格镜像 [ModelContextWindowPolicy.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/model/ModelContextWindowPolicy.java) 的归一化管线：`stripProvider` → `stripVariant` → `RELEASE_SUFFIX` 剥离 → `HYPHEN_VERSION` 统一）。

#### 规范词表与固定排序

全局唯一有序档位序列（由低到高）：

| 协议值 | 中文短标（分段 / 触发器后缀） | 状态含义（底栏标题右侧） | `responses` 映射 | `gemini` 3+/4+ (`thinkingLevel`) | `gemini` 2.5 (`thinkingBudget`) |
| --- | --- | --- | --- | --- | --- |
| `null`（未覆盖） | `自动`（触发器有显式默认时示默认短标） | `跟随默认 (高)` 或 `由模型自动决定` | 不下发或用模型默认 | 不下发或用模型默认 | 不下发或用模型默认 |
| `none` | `无` | 关闭扩展思考，最快响应 | `reasoning.effort = "none"` | 不推荐自动推断（需显式配置） | `0`（仅 Flash / Flash-Lite） |
| `minimal` | `极低` | 极少思考，极速响应 | `reasoning.effort = "minimal"` | `MINIMAL` | 映射 `1024`（仅显式配置） |
| `low` | `低` | 轻量思考，响应更快 | `reasoning.effort = "low"` | `LOW` | `2048` |
| `medium` | `中` | 速度与深度均衡 | `reasoning.effort = "medium"` | `MEDIUM` | `8192` |
| `high` | `高` | 深度分析与复杂任务 | `reasoning.effort = "high"` | `HIGH` | `24576` |
| `xhigh` | `极高` | 最大推理深度与耗时 | `reasoning.effort = "xhigh"` | `XHIGH`（显式配置透传） | 不支持 |
| `max` | `极限` | 最高推理上限 | `reasoning.effort = "max"` | 不支持 | 不支持 |

#### 三级解析规则（`ResolvedEfforts(List<String> efforts, String source, GeminiThinkingMode geminiMode)`）

1. **Tier 1 — 显式自定义（`source = "configured"`）**：
   - 当模型配置 `profile.supportedEfforts` 非空时，直接采用用户声明列表（去除空白、统一小写、按规范顺序排序去重）。
   - 为确保 100% 兼容历史配置与现存接口：`profile.supportedEfforts` 为 `null` 或 `[]` 均视为「未自定义」，自动进入 Tier 2。
2. **Tier 2 — 模型族自动推断（`source = "inferred"`）**：
   - **零 400 原则**：自动推断只包含该模型子族**全版本稳定接受**的档位（例如绝不对 `gemini-3.1-pro` 自动推断 `minimal`，绝不对 `gemini-2.5-pro` 或 `gpt-5` 自动推断 `none`，绝不对 `gpt-5.4-pro` 自动推断 `low`），避免首次开箱触发上游 `400 Bad Request`。
   - **优先级 1 — 显式非推理排除表（命中即返回 `[]`）**：
     - 专用模态后缀/前缀：`*-image*`、`*-tts*`、`*-audio*`、`*-live*`、`*-realtime*`、`*-transcribe*`、`*-embed*`、`*-moderation*`、`*-vl-ocr*`、`nano-banana*`、`gemini-omni-*`
     - OpenAI 非推理：`gpt-4o*`、`gpt-4.1*`、`gpt-4-*`、`gpt-3.5*`、`gpt-5.2-chat*`、`gpt-chat-latest`、`o1-mini*`、`o1-preview*`
     - Gemini 非推理：`gemini-1.*`、`gemini-2.0-*`
     - Claude 旧代：`claude-3-*`、`claude-3.5-*`
     - DeepSeek 非推理：精确 `deepseek-chat`、`deepseek-chat-v3-0324`、`deepseek-chat-v3.1`、`deepseek-v2*`、`deepseek-coder*`
     - Qwen 非思考：`*-instruct*`、`qwen2*`、`qwen-2*`
   - **优先级 2 — 主流推理模型族有序规则表**（裸模型名已归一化点号版本，对齐 [context-windows.json](../../../backend/agent/src/main/resources/agent-models/context-windows.json) 命名习惯）：

| 模型族匹配规则 | 适用 `apiStyle` | 自动推断 `effectiveSupportedEfforts` | Gemini 线协议模式 |
| --- | --- | --- | --- |
| OpenAI Pro 旗舰：`gpt-5.[2-9]*-pro*`、`gpt-[6-9]*-pro*` | `responses` | `["medium", "high", "xhigh"]` | N/A |
| OpenAI GPT-5.2+ / 6+（非 mini/nano/chat/image）及 `gpt-5.1-codex-max*`、`gpt-{astra,luna,sol,terra,daybreak}-*` | `responses` | `["low", "medium", "high", "xhigh"]` | N/A |
| OpenAI GPT-5 / 5.1 / mini / nano / codex / `o3*` / `o4*` / `o1`（排除 o1-mini/preview） | `responses` | `["low", "medium", "high"]` | N/A |
| Gemini 4+ 系列：`gemini-4*`、`gemini-5*`、`gemini-{neon,carbon,hydrogen}-latest` | `gemini`、`responses` | `["low", "medium", "high"]` | `THINKING_LEVEL` |
| Gemini 3.x Flash-Lite：`gemini-3*-flash-lite*`、`gemini-flash-lite-latest` | `gemini`、`responses` | `["minimal", "low", "medium", "high"]` | `THINKING_LEVEL` |
| Gemini 3.x Pro / Flash：`gemini-3*`、`gemini-flash-latest`、`gemini-pro-latest` | `gemini`、`responses` | `["low", "medium", "high"]` | `THINKING_LEVEL` |
| Gemini 2.5 Flash / Flash-Lite：`gemini-2.5-flash*` | `gemini`、`responses` | `["none", "low", "medium", "high"]` | `THINKING_BUDGET` |
| Gemini 2.5 Pro：`gemini-2.5-pro*` | `gemini`、`responses` | `["low", "medium", "high"]` | `THINKING_BUDGET` |
| Anthropic Claude 4+ / 5+：`claude-{opus,sonnet,fable,mythos}-4*`、`claude-haiku-4.[5-9]*`、`claude-*-5*`、`claude-{opus,sonnet,fable}-latest` | `responses` | `["low", "medium", "high"]` | N/A |
| DeepSeek 推理：`deepseek-r1*`、`deepseek-r2*`、`deepseek-reasoner*`、`deepseek-v3.2*`、`deepseek-v4*`、`deepseek-{pro,flash}-latest` | `responses` | `["low", "medium", "high"]` | N/A |
| Qwen 3 / 4 推理：`qwen3*`、`qwen4*`、`qwq*`（已排除 `-instruct*`/`-vl-ocr*`） | `responses` | `["low", "medium", "high"]` | N/A |

3. **Tier 3 — 未知模型（`source = "none"`）**：
   - 未命中以上任何规则时返回 `[]`（`source = "none"`）。模型选择器触发器仅展示模型名且弹层内不渲染底部「思考强度」分段区，避免对普通或私有代理模型产生误导；用户可随时在「模型设置」一键点选预设档位升级为 Tier 1。

#### 统一压缩降档函数（收口 3 处重复代码）

当前 [SelectedTaskModel.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/SelectedTaskModel.java#L804-L818)、[ContextCompactionMiddleware.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/context/ContextCompactionMiddleware.java#L586-L595) 与 [AgentConversationCompactionSummarizer.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/context/AgentConversationCompactionSummarizer.java#L223-L232) 各自复制了仅降级 `high`/`medium` 的逻辑，既漏掉了 `xhigh`/`max`，也会在不支持 `low` 的 `gpt-5.4-pro` 上错误降级为 `low`。

统一收口为 `ModelReasoningEffortPolicy.compactionEffort(String configuredEffort, List<String> effectiveSupportedEfforts)`：
- `configuredEffort == null` → 保持 `null`；
- 已为 `none` / `minimal` / `low` → 原样保留；
- 为 `medium` / `high` / `xhigh` / `max` → 若 `effectiveSupportedEfforts` 包含 `"low"`（或为空），返回 `"low"`；否则返回 `effectiveSupportedEfforts` 中排序最低的档位（如 `gpt-5.4-pro` 返回 `"medium"`）。

### 3.3 Gemini 原生适配与模型配置校验更新

1. **[GeminiVisualFormatter.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/GeminiVisualFormatter.java)**：
   - 构造参数扩展为 `(ModelRequestObservation observation, String modelName, boolean reasoningSummary)`（保留原有单参构造重载供探测兼容）。
   - 覆写 `applyOptions(GenerateContentConfig.Builder configBuilder, GenerateOptions options, GenerateOptions defaultOptions)`：
     1. 先调用 `super.applyOptions(configBuilder, options, defaultOptions)` 处理通用生成参数。
     2. 若上游已显式传入 `thinkingBudget`（非空），保持 `super` 已设置的 `ThinkingConfig` 不再覆写（严格遵守互斥规则）。
     3. 否则提取 `effectiveEffort = firstNonNull(options.getReasoningEffort(), defaultOptions.getReasoningEffort())`。
     4. 根据 `ModelReasoningEffortPolicy.geminiThinkingMode(modelName)` 构建单一 `ThinkingConfig`：
        - **`THINKING_LEVEL`**：若 `effectiveEffort != null`（且非 `"none"`），设置 `thinkingLevel(effectiveEffort.toUpperCase(Locale.ROOT))`；若 `reasoningSummary == true`，设置 `includeThoughts(true)`；仅当两者至少设置一项时写入 `configBuilder.thinkingConfig(...)`。
        - **`THINKING_BUDGET`**：将 `effectiveEffort` 查表映射为整数预算（`none -> 0`, `minimal -> 1024`, `low -> 2048`, `medium -> 8192`, `high -> 24576`）；当预算为 `0` 时只设 `thinkingBudget(0)`（不设 `includeThoughts(true)`），当预算 `> 0` 且 `reasoningSummary == true` 时同时设 `includeThoughts(true)`；若 `effectiveEffort == null && reasoningSummary == true`，仅设 `includeThoughts(true)`。
        - **`UNSUPPORTED`**：不写入 `thinkingConfig`。
2. **[AgentModelFactory.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/AgentModelFactory.java)**：
   - 移除 `L154-L156` 对 Gemini `reasoningSummary` / `reasoningEffort` 的一刀切拒绝！
   - 改为精准校验：若 `apiStyle == "gemini"` 且（`reasoningEffort != null` 或 `config.reasoningSummary()`）但 `ModelReasoningEffortPolicy.geminiThinkingMode(config.modelName()) == UNSUPPORTED`，拒绝 `AGENT_MODEL_UNAVAILABLE`；合法推理模型将 `reasoningEffort` 写入 `GenerateOptions.builder().reasoningEffort(reasoningEffort)` 并把 `config.modelName()`、`config.reasoningSummary()` 传入 `new GeminiVisualFormatter(...)`。
3. **[ModelProfiles.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/model/ModelProfiles.java)**：
   - `validateProviderOptions`：对 `gemini` 不再无条件禁止 `reasoningSummary` / `reasoningEffort` / `supportedEfforts`；改为校验：
     - 显式 `supportedEfforts` 若非空，每个值都必须属于该协议/模型的合法思考档位集合（`responses`：7 个规范值白名单；`gemini` `THINKING_LEVEL`：`minimal`/`low`/`medium`/`high`/`xhigh`；`gemini` `THINKING_BUDGET` Pro：`low`/`medium`/`high`；`gemini` `THINKING_BUDGET` Flash：`none`/`minimal`/`low`/`medium`/`high`；`gemini` `UNSUPPORTED`：必须为空）。
     - `reasoningSummary == true` 在 `gemini` 上仅当 `geminiThinkingMode != UNSUPPORTED` 时允许。
   - `validateReasoningEffort`：校验 `command.reasoningEffort()`（若非空）必须命中 **`effectiveSupportedEfforts`**（即 Tier 1/2 解析结果），不再错误要求 `command.supportedEfforts()` 非空！这样用户在 `gpt-5.4` 或 `gemini-4-neon` 上保持 `supportedEfforts = []`（自动推断）同时把模型默认档位设为 `high` 可直接保存通过。
   - **`ModelProfileView` 输出富化与历史回执兼容性**：
     - [ModelProfileView.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/model/dto/ModelProfileView.java) 新增两个只读派生字段：
       - `List<String> effectiveSupportedEfforts`（有序不可变列表，永不为 null）
       - `String supportedEffortsSource`（`"configured" | "inferred" | "none"`）
     - **关键序列化细节**：[JsonUtils.java](../../../backend/common/src/main/java/com/donts/backend/common/json/JsonUtils.java#L27) 开启了 `FAIL_ON_UNKNOWN_PROPERTIES` 且使用 `JsonInclude.Include.NON_NULL`。保留原有 `supportedEfforts` 字段语义（仅存用户显式覆盖，历史数据为 `[]`），在 `ModelProfileView` 紧凑构造器中容忍历史 `agent_model_profile_operations.receipt` 反序列化时新字段为 `null`，并由 `ModelProfiles`（通过 `ModelProfileMapper` 联表读取 `pv_provider.api_style`）在 `list`/`create`/`update`/`archive` 及幂等重放返回前统一补齐 `effectiveSupportedEfforts` 与 `supportedEffortsSource`！

### 3.4 会话级覆盖（方案 A）：增量迁移、状态流转与并发同步

原方案参照当时的 `V26__agent_approval_mode.sql` 设计增量变更。该迁移已并入 [V1 基线](../../../backend/backend-app/src/main/resources/db/migration/V1__initial_schema.sql)。

#### 数据库增量迁移：`backend/backend-app/src/main/resources/db/migration/V30__agent_conversation_reasoning_effort.sql`

```sql
-- 1. 会话级思考强度覆盖（NULL 表示跟随当前绑定模型默认配置）与创建幂等指纹列
ALTER TABLE public.agent_conversations
    ADD COLUMN reasoning_effort character varying(16),
    ADD COLUMN initial_reasoning_effort character varying(16),
    ADD CONSTRAINT agent_conversations_reasoning_effort_check CHECK (
        reasoning_effort IS NULL OR reasoning_effort IN ('none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max')
    ),
    ADD CONSTRAINT agent_conversations_initial_reasoning_effort_check CHECK (
        initial_reasoning_effort IS NULL OR initial_reasoning_effort IN ('none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max')
    );

-- 2. 扩展会话增量事件类型约束以支持多端实时同步思考强度变更
ALTER TABLE public.agent_events
    DROP CONSTRAINT agent_events_kind_check,
    ADD CONSTRAINT agent_events_kind_check CHECK (((kind)::text = ANY (ARRAY[
        ('message'::character varying)::text,
        ('delivery'::character varying)::text,
        ('task'::character varying)::text,
        ('message_delta'::character varying)::text,
        ('message_closed'::character varying)::text,
        ('thinking_delta'::character varying)::text,
        ('result'::character varying)::text,
        ('error'::character varying)::text,
        ('activity'::character varying)::text,
        ('approval'::character varying)::text,
        ('sandbox_state'::character varying)::text,
        ('workspace_checkpointed'::character varying)::text,
        ('workspace_output'::character varying)::text,
        ('sandbox_command'::character varying)::text,
        ('schedule_changed'::character varying)::text,
        ('approval_mode_changed'::character varying)::text,
        ('reasoning_effort_changed'::character varying)::text
    ])));

-- 3. 支撑 §4 会话级已结算 Prompt 缓存命中率聚合的覆盖部分索引（单会话最多 100 任务，毫秒级只扫索引）
CREATE INDEX idx_agent_model_reservations_task_settled_tokens
    ON public.agent_model_reservations (task_id)
    INCLUDE (input_tokens, cached_tokens)
    WHERE settled = true AND input_tokens IS NOT NULL AND input_tokens > 0;
```

> **为何同步保留 `initial_reasoning_effort`**：与 `V26` 的 `initial_approval_mode` 同理——若客户端以 `initialReasoningEffort = "high"` 发起 `POST /conversations`，创建后又将本会话切换为 `"low"`，若原创建请求因网络抖动以相同 `operationId` 重放，需要比对 `initial_reasoning_effort` 而非当前可变的 `reasoning_effort`，避免误报 `409 OPERATION_CONFLICT`。核心业务列仍只有 `agent_conversations.reasoning_effort` 一个可空列。

#### 运行时生效优先级与全生命周期流转

1. **派发期解析（`TaskModelSelections.beginRequest` 与 `TaskModelSelections.initialOptions`）**：
   - 在会话锁内读取当前 `agent_conversations.reasoning_effort`（可空），结合当前生效模型 `profile` 与 `apiStyle` 计算 `effectiveEfforts = ModelReasoningEffortPolicy.resolve(...)`：
     1. 若 `conversationEffort != null && effectiveEfforts.contains(conversationEffort)` → **使用 `conversationEffort`**；
     2. 否则（`conversationEffort == null` 或旧值已不再兼容当前模型）→ **使用 `profile.options().reasoningEffort()`**（前提是命中 `effectiveEfforts`，否则回退 `null` 由提供方决定）。
   - 将最终 `effectiveEffort` 写入本次不可变 `ModelRequestBinding.options()`（以及新任务 `ExecutionPolicySnapshot.initialOptions`）。
   - **在途安全语义**：与切换模型一致——已在网络飞行中的模型请求保持原不可变 `ModelRequestBinding`，会话内后续尚未派发的模型轮次及新任务立即生效。
2. **切换会话思考强度（`PUT /api/v1/agent/conversations/{id}/reasoning-effort`）**：
   - 请求体 `{ "reasoningEffort": "high" | null }`（`null` 表示恢复「跟随模型默认」）。
   - 在 `conversations.lockConversation(ownerId, id)` 会话行锁内：
     - 若 `reasoningEffort != null`，解析会话当前生效模型（显式选择或账号默认）的 `effectiveSupportedEfforts`；若未命中则返回 `400 INVALID_INPUT`。
     - 更新 `agent_conversations.reasoning_effort` 与 `updated_at = clock_timestamp()`。
     - 同事务追加 `ConversationEventKind.REASONING_EFFORT_CHANGED` 事件（`taskId = null`，`EventPayload.builder().reasoningEffort(normalized).build()`）。
     - **Jackson `NON_NULL` 约定的多端解析规则**：当重置为 `null`（跟随模型默认）时，`JsonUtils` 会省略 `payload.reasoningEffort` 键（序列化为 `{}`）；Web 与 Flutter 处理 `kind === 'reasoning_effort_changed'` 时统一执行 `conversation.reasoningEffort = payload.reasoningEffort ?? null`，清晰无歧义！
     - 返回最新 `ConversationView`（含 `reasoningEffort` 字段）。
3. **切换会话模型时的自动协调（`TaskModelSelections.change`）**：
   - 同一会话锁事务中，检查会话当前保存的 `reasoning_effort`：
     - 若新模型的 `effectiveSupportedEfforts` **包含**该值（例如从 `gpt-5.4` 的 `high` 切到 `gemini-4-neon`）→ **无感保留** `high`；
     - 若新模型**不支持**该值（例如切到 `gpt-4o` 或从 `xhigh` 切到只支持 `low/medium/high` 的模型）→ **同事务自动清零为 `NULL`**（恢复跟随新模型默认）并追加一条 `reasoning_effort_changed` SSE 事件，确保模型选择器后缀与弹层底部强度分段立即同步，不残留非法档位。
4. **新建会话与分支继承**：
   - `POST /api/v1/agent/conversations` 新增可选 `initialReasoningEffort`（新建草稿态 `__new__` 用户在发首条消息前选定的档位随首条建会话请求原子提交；服务端按 `initialModelSelection` 或账号默认模型校验合法性）。
   - `POST /api/v1/agent/conversations/{id}/forks`：[ConversationForkStatements.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/conversation/ConversationForkStatements.java#L12-L14) 的 `INSERT ... SELECT` 一并拷贝 `reasoning_effort`，让分支自然继承源会话的思考强度（与继承 `approval_mode` 与模型选择完全一致）。

### 3.5 统一模型与思考强度选择器 & 模型设置页预设化（Web + Flutter）

#### 统一模型与思考强度选择器（Web [model-selector.tsx](../../../apps/web/src/features/personal-agent/cuelark/model-selector.tsx) + [agent-model-control.tsx](../../../apps/web/src/features/personal-agent/composer/agent-model-control.tsx) · Flutter [agent_composer_model.dart](../../../apps/flutter_client/lib/features/agent/agent_composer_model.dart)）

思考强度与模型强绑定，遵循行业主流交互范式，**直接整合进现有模型选择器，不新增任何独立的底栏按钮或独立弹层**：

1. **底栏结构零膨胀（桌面端、移动端 `393px`、陪伴侧栏 `340px` 完全一致）**：
   - 保持既有的干净五段底栏：`+` | `Bypass ▾` | **`G Gemini 4 Neon · 高 ▾`**（统一 `AgentModelControl` / `AgentModelPicker`） | `○ 14%` | `↑`。
2. **触发器文案与窄宽规则（严格遵循 [DESIGN.md](../../../DESIGN.md) 与 `#115` 防溢护栏）**：
   - 令 `supported = activeProfile.effectiveSupportedEfforts`，有效档位 `effectiveEffort = (sessionEffort && supported.includes(sessionEffort)) ? sessionEffort : modelDefaultEffort`（且命中 `supported`）。
   - **推理模型且存在生效档位（`supported.length >= 2 && effectiveEffort != null`）**：展示 `{modelName}` + 轻量分隔 `·` + `{shortEffortLabel}`（`无` / `极低` / `低` / `中` / `高` / `极高` / `极限`，如 `Gemini 4 Neon · 高`）。
     - **色彩层次**：跟随模型默认（`sessionEffort == null` 或与模型默认一致）时，后缀 `· 高` 使用静默 `text-kb-ink-2`（Flutter `kb.ink2`）；当用户在本会话**显式覆盖且偏离模型默认**（`sessionEffort != null && sessionEffort !== modelDefaultEffort`）时，后缀采用克制的琥珀点缀（Web `text-kb-amber` / Flutter `kb.amber`），无需铺满背景色即可一眼识别会话调档。
   - **推理模型但完全自动（`supported.length >= 2 && effectiveEffort == null`）** 或 **非推理模型（`supported.length <= 1`）**：触发器保持纯 `{modelName}` 原样，零额外噪音（推理模型打开弹层后底部分段默认停在 `自动`）。
   - **超窄宽优雅截断**：
     - 常规与较窄容器（`>= 320px`，覆盖陪伴态 `340px` 与移动端 `393px`）：`{modelName}` 使用 `min-w-0 truncate` / `Flexible(Text(..., overflow: TextOverflow.ellipsis))` 优先截断，`· {shortEffortLabel}` 保持 `shrink-0` 始终可读（在 `< 380px` 时收紧模型名截断宽度、保留短后缀清晰可见，如 `Gemini 4… · 高`）；
     - 极窄容器（`< 320px` 或并发出现「补充当前」按钮挤压时）：隐藏 `· {shortEffortLabel}` 后缀（Web `@max-[320px]:hidden` / Flutter `LayoutBuilder` 宽度判断），平滑退化为纯 `{modelName}`，完整名称与当前强度继续通过 `title` / `aria-label` / `Semantics` 暴露。
3. **统一弹层（桌面 Popover / 移动 Bottom Sheet）布局与固定底栏**：
   - 零独立弹层：Web 在 [model-selector.tsx](../../../apps/web/src/features/personal-agent/cuelark/model-selector.tsx) 新增 `suffix?: React.ReactNode`、`footer?: React.ReactNode`、`keepOpenOnSelect?: boolean`，由 [agent-model-control.tsx](../../../apps/web/src/features/personal-agent/composer/agent-model-control.tsx) 统一拼装；Flutter 直接扩展 [agent_composer_model.dart](../../../apps/flutter_client/lib/features/agent/agent_composer_model.dart) 的 `AgentModelPicker` 与 `AgentComposerModel`（新增建会话前 `_heroReasoningEffort` 暂存态，随首条消息作为 `initialReasoningEffort` 提交）。

   ```text
   ┌─────────────────────────────────────────────┐  ← Web w-[288~304px] / Flutter maxWidth 308
   │ 🔍 搜索模型…                                 │  ← Web 保留现有 CommandInput 实时过滤
   │ ─────────────────── 0.5px ──────────────────│
   │ Google                                      │  ← 顶部可滚动区：现有按服务商分组模型列表
   │   G  Gemini 4 Neon                        ✓ │     当前选中模型带琥珀勾号 ✓
   │   G  Gemini 3.1 Pro                         │
   │ OpenAI                                      │
   │   O  GPT-5.4                                │
   │ ═══════════════ 0.5px hairline ═════════════│  ← 底部固定区（仅 effectiveSupportedEfforts.length >= 2 渲染）
   │ 思考强度                   深度分析与复杂任务 │  ← 左 11.5px medium ink-2 · 右 11px 含义 / 跟随默认 (高)
   │ ┌─────────────────────────────────────────┐ │
   │ │   自动   │  低  │  中  │  [高]  │  极高  │ │  ← Native 滑动胶囊分段：Web Segmented / Flutter KbSegmentedControl
   │ └─────────────────────────────────────────┘ │
   └─────────────────────────────────────────────┘
   ```

   - **顶部区域**：保留现有按服务商分组的模型列表（Web 保留顶部搜索框、选中项带琥珀 `✓`），独立滚动不挤压底部强度区。
   - **底部固定区（Pinned Footer）**：以 `0.5px` `--kb-hairline` / `kb.hairline` 分隔，仅当当前激活模型 `effectiveSupportedEfforts.length >= 2` 时显示：
     - **说明行**：左侧 `思考强度`（`11.5px` medium `ink-2`，提交中紧邻微型 `Spinner` / `KbSpinner`）；右侧展示当前状态简明含义（`11px` `ink-2` 单行右对齐），例如 `跟随默认 (高)` / `由模型自动决定` / `响应更快` / `深度分析与复杂任务`。
     - **Native 滑动胶囊分段控件**：
       - Web 复用 [Segmented](../../../packages/ui/src/kit/segmented.tsx)（`@dontskb/ui/kit/segmented`，`size="sm"`、`fullWidth`，内置滑动胶囊 `SelectionIndicator`；以 `'__auto__'` 哨兵映射 `null`）；
       - Flutter 复用 [KbSegmentedControl](../../../apps/flutter_client/lib/ui/core/kb_segmented_control.dart)（`KbSegmentedControl<String?>`，`compact: true`、`expand: true`，内置 `KbSlidingTrack` 滑动胶囊）；
       - 选项固定为 **`自动`**（`null`，继承当前模型默认）+ 按规范序排列的 `effectiveSupportedEfforts`（`none -> 无`、`minimal -> 极低`、`low -> 低`、`medium -> 中`、`high -> 高`、`xhigh -> 极高`、`max -> 极限`）。若自定义超过 5 个档位则收紧分段水平内边距或允许水平轻滚，绝不折行。
     - **单次打开流畅联动**：
       - 点击任意分段立即调用 `PUT /api/v1/agent/conversations/{id}/reasoning-effort`（新建态直接更新本地 hero 暂存态），在标题行显示内联 pending 指示器并暂禁重复点击，**保持弹层/抽屉打开**；失败时在底栏内联展示紧凑 `kb-danger` 错误提示而不关弹层；
       - 点击列表中的另一模型立即触发模型切换并**保持弹层/抽屉打开**，底部「思考强度」实时刷新为新模型的 `effectiveSupportedEfforts` 与后端自动协调后的生效档位（若切到非推理模型则底部强度区平滑收起），让用户单次打开即可一气呵成完成「选模型 + 调强度」；按 `Esc` 或点击弹层外区域关闭。
   - **Flutter WebView 安全与弹窗细节**：
     - 陪伴侧栏模式浮于 `EditorView` 上方时，桌面端 `AgentModelPicker` 的 `ShadPopover` 表面严格采用零模糊 [KbGlassPanel.reading](../../../apps/flutter_client/lib/ui/core/kb_glass.dart#L96)（零 `BackdropFilter`，严格遵守 `#87`）；
     - 弹层外层统一包裹 `DefaultTextStyle.merge(textAlign: TextAlign.start)` 根治 `ShadPopover` 强制居中继承问题，并在 `_modelPopover.isOpen` 时静默禁用触发器 `Tooltip`（开层前先执行 `Tooltip.dismissAllToolTips()`）；
     - 移动端（`isCompactViewport`）复用 `showAgentAdaptiveSheet(scrollable: false, title: '模型与思考强度', ...)`，内部用 `ListenableBuilder` 监听 `AgentComposerModel` 与 `AgentController`，顶部模型列表 `Flexible(SingleChildScrollView)` 滚动、底部 `KbSegmentedControl` 固定贴底于 `SafeArea` 之上。

#### 模型设置页升级（Web [model-profile-editor.tsx](../../../apps/web/src/features/settings/model-profile-editor.tsx) · Flutter [agent_model_editor.dart](../../../apps/flutter_client/lib/features/agent/agent_model_editor.dart)）

彻底淘汰“请手动输入逗号分隔的 `supportedEfforts`”反人类输入框（复用 `effort-options.ts` / `agent_effort_options.dart` 共享词表与本地推断）：
1. **对 Gemini 推理模型同步解锁**：不再用 `!isGemini` 整体隐藏思考配置；仅当 `apiStyle === 'gemini'` 且本地预览判断为明确非推理模型（如 `gemini-2.0-flash`、`*-image*`）时置灰提示「当前模型不支持思考强度配置」。
2. **「支持的思考强度」改为「自动推断 + 一键预设 Chips」**：
   - 默认处于 **自动模式**（`supportedEfforts = []`）：显示状态说明——例如输入 `gemini-4-neon` 时实时展示 `自动识别：低 / 中 / 高`，输入未知模型时展示 `未自动识别（未知模型），可一键启用预设`。
   - 提供 **1-click 快捷预设条**（[DESIGN.md](../../../DESIGN.md) `28pt` Chips）：`恢复自动` · `低 / 中 / 高` · `低 / 中 / 高 / 极高` · `无 / 低 / 中 / 高`。
   - 下方提供 **可逐项点选的规范档位 Chips**（`无` `极低` `低` `中` `高` `极高` `极限`，按协议过滤合法项）：点击任意 Chip 即切换为自定义模式并实时勾选/取消，彻底杜绝拼写错误。
3. **「默认思考强度」改为下拉选择器（`Select` / `KbSelect`）**：
   - 选项为 `自动（由模型决定）` + 当前生效的 `effectiveSupportedEfforts` 列表；当修改支持的档位导致旧默认值失效时自动回退为「自动」。
4. **「显示推理摘要」开关**：`responses` 与支持的 `gemini` 思考模型均可切换（Gemini 上直接映射 `ThinkingConfig.includeThoughts`）。

---

## 4. 升级二：真实 Prompt 缓存命中率（`缓存命中率`）

### 4.1 后端真实采集链路核实（双协议全覆盖）

逐行核查确认，DontsKb 后端**已经**对 `responses` 和 `gemini` 双协议完整采集、校验并落库了真实缓存命中 token：

| 链路环节 | OpenAI Responses（`responses`） | Google Gemini（`gemini`） |
| --- | --- | --- |
| 上游 SDK 提取 | `ResponsesHelper.extractUsage` 读取 `respUsage.inputTokensDetails()._cachedTokens().asKnown().orElse(0L)` → `ChatUsage.cachedTokens` | [GeminiVisualFormatter.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/GeminiVisualFormatter.java#L33-L35) 回调 `observation.acceptGemini(response, finish)`，由 [ModelRequestObservation.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/ModelRequestObservation.java#L435-L457) 读取 `promptTokenCount + toolUsePromptTokenCount` 与 `cachedContentTokenCount().orElse(0)`（注：AgentScope 自身 `GeminiResponseParser.java:86` 也已映射同一字段） |
| 一致性核验 | `ModelTokenUsage.isTrustworthy()` 校验 `0 <= cached <= input` 与终态可信 | `GeminiTokenUsage.from()` 校验 `0 <= effectiveCached <= allInput` 且与 `totalTokenCount` 恒等 |
| 事务落库 | `TaskModelSelections.settle / settleDelegated` → [MybatisTaskBudgetStore.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/MybatisTaskBudgetStore.java#L191-L234) → [TaskBudgetMapper.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskBudgetMapper.java#L36-L43) 写入 `agent_model_reservations(input_tokens, cached_tokens, settled=true)` | 完全走同一 `settle` / `settleDelegated` 与 `agent_model_reservations` 落库链路 |

#### 现有读取投影的两处缺陷（为何不能直接从前端汇总 `TaskView.executionUsage`）

1. **[TaskMapper.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskMapper.java#L55-L56)**：`CASE WHEN mr.unknown_attempts > 0 THEN NULL ELSE mr.cached_tokens END`——只要任务正在进行一次在途模型调用（`settled = false`），或历史上曾有 1 次超时/取消未结算尝试，该任务的 `executionUsage.inputTokens` 和 `cachedTokens` 会被整包置 `NULL`，导致面板中缓存命中率在运行中忽隐忽现甚至永久丢失。
2. **[TaskContextRow.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskContextRow.java)** 与 [LiveConversationContextUsage.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/LiveConversationContextUsage.java)：SSE 实时推送 `contextUsage` 时采用轻量单表查询，不包含 `executionUsage`，且 `TaskMapper.tasks` 仅覆盖当前 `budget_epoch` 与最近 101 条任务。

### 4.2 服务端权威聚合：`ConversationPromptCacheUsage`

在 `ConversationContextUsage` 新增可空聚合子对象 `promptCache`（后端单一真源，Web 与 Flutter 零客户端计算分歧）：

```java
@Builder(toBuilder = true)
public record ConversationPromptCacheUsage(
    long inputTokens,        // 会话全部已结算请求（input_tokens > 0）的输入 token 总和
    long cachedTokens,       // 上述同一批已结算请求的缓存命中 token 总和（<= inputTokens）
    int settledRequests,     // 纳入统计的已结算模型请求数（>= 1）
    Long latestInputTokens,  // 最近一次已结算请求的输入 token（可空）
    Long latestCachedTokens  // 最近一次已结算请求的缓存命中 token（可空）
) {}
```

#### 聚合 SQL（复用 `V30` 部分覆盖索引，位于 `TaskBudgetMapper`）

```sql
SELECT
  COUNT(*)::integer AS settled_requests,
  COALESCE(SUM(r.input_tokens), 0)::bigint AS input_tokens,
  COALESCE(SUM(COALESCE(r.cached_tokens, 0)), 0)::bigint AS cached_tokens,
  (
    SELECT r2.input_tokens::bigint
    FROM agent_model_reservations r2
    JOIN agent_tasks t2 ON t2.id = r2.task_id
    LEFT JOIN agent_model_request_bindings b2 ON b2.request_id = r2.operation_id
    WHERE t2.owner_id = #{owner} AND t2.conversation_id = #{conversation}
      AND r2.settled = true AND r2.input_tokens IS NOT NULL AND r2.input_tokens > 0
    ORDER BY b2.created_at DESC NULLS LAST, r2.operation_id DESC
    LIMIT 1
  ) AS latest_input_tokens,
  (
    SELECT COALESCE(r2.cached_tokens, 0)::bigint
    FROM agent_model_reservations r2
    JOIN agent_tasks t2 ON t2.id = r2.task_id
    LEFT JOIN agent_model_request_bindings b2 ON b2.request_id = r2.operation_id
    WHERE t2.owner_id = #{owner} AND t2.conversation_id = #{conversation}
      AND r2.settled = true AND r2.input_tokens IS NOT NULL AND r2.input_tokens > 0
    ORDER BY b2.created_at DESC NULLS LAST, r2.operation_id DESC
    LIMIT 1
  ) AS latest_cached_tokens
FROM agent_model_reservations r
JOIN agent_tasks t ON t.id = r.task_id
WHERE t.owner_id = #{owner}
  AND t.conversation_id = #{conversation}
  AND r.settled = true
  AND r.input_tokens IS NOT NULL
  AND r.input_tokens > 0
```

- **结果归约**：当 `settledRequests == 0 || inputTokens <= 0` 时返回 `null`（绝不构造虚假 `0 / 0` 对象）。
- **三处统一注入点**：
  1. [AgentService.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/task/AgentService.java#L334-L353) `snapshot(id)`（同一 `REPEATABLE_READ` 事务内读取）；
  2. [LiveConversationContextUsage.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/LiveConversationContextUsage.java#L39-L64) `resolve(...)`（每次 `settleModel` 完成即随 `ACTIVITY` SSE 事件实时推送到前端！）；
  3. [ConversationCompactionService.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationCompactionService.java#L431-L468) `computePostCompactionUsage(...)`（压缩完成后保持会话累计缓存遥测不丢失）。
- **与 `TaskView.executionUsage` 语义隔离**：保持 `TaskMapper.TASK_SELECT` 对单任务完整账期语义不变，不破坏既有单测。

### 4.3 诚实计算与跨端展示规则

令 `cache = contextUsage?.promptCache`：

| 条件 | 是否展示 | 展示内容与视觉样式（Web & Flutter 严格一致） |
| --- | --- | --- |
| `cache == null \|\| cache.inputTokens <= 0`（新建对话、尚未结算或上游未报 usage） | **完全省略** | 不渲染「缓存命中率」区块与多余分割线，保持干净克制 |
| `cache.cachedTokens > 0` | **展示命中态** | 顶行：左 `缓存命中率`（`12px` `ink-2`）· 右等宽 `78%`（`>= 50%` 用克制语义绿 `#3F7D58` / 暗色 `#6EE7B7`，`1%–49%` 用中性 `ink`）<br>进度条：`3px` 细轨（`well` 底 + 柔绿/中性填充）<br>副行（`11px` `ink-2` 等宽数字，左对齐）：`本会话已命中 412k / 528k 输入`（若 `settledRequests > 1` 且 `latestInputTokens > 0`，悬停或紧凑括号补充 `最近 84%`，仅单行不折行） |
| `cache.cachedTokens == 0` 且 `cache.settledRequests >= 1` | **展示静默未命中态** | 顶行：左 `缓存命中率` · 右等宽 `0% · 未命中`（中性 `ink-2`，**绝不用红/警告色**）<br>无进度条填充<br>副行：`本会话已统计 12.4k 输入 · 尚无缓存命中` |

命中率计算公式统一为：`Math.round(Math.min(1, Math.max(0, cachedTokens / inputTokens)) * 100)`，token 格式化复用 `formatTokenCount` / `formatAgentTokens`。

---

## 5. 升级三：`/compact` 斜杠命令 + 瘦身版只读上下文遥测浮层

### 5.1 统一 `/` 斜杠命令体系（系统命令置顶 + 技能分组）

#### 触发与匹配规则（Web `composer-quick-menu.tsx` & Flutter `agent_quick_menu.dart`）

1. **触发范围扩展**：
   - 将 Web [use-composer-quick-menu-controller.ts](../../../apps/web/src/features/personal-agent/composer/use-composer-quick-menu-controller.ts#L57) 的 `skill: Boolean(skillsApi)` 升级为 `slash: Boolean(skillsApi || hasSystemCommands)`，确保即使账号尚未拉取技能或技能接口异常，`/` 菜单依然可靠展示系统命令。
   - **句首限定**：系统命令（`/compact`）**仅在 `/` 位于输入框首段**（`text.slice(0, trigger.start).trim().length === 0`）时出现在候选列表；若用户在句子中间输入 `帮我按 /technical-writing 润色`，则只匹配技能，不误弹系统命令。
   - **过滤匹配**：支持按命令名（`compact`）、中文别名（`压缩`、`上下文`）前缀或子串匹配。
   - **容错解耦**：若技能列表请求失败（`skillsError`），当存在匹配的系统命令时**照常渲染「命令」分组**，仅在「技能」分组内静默或轻量提示技能加载失败，绝不用错误文本覆盖掉 `/compact`。

#### 菜单分组结构与状态

菜单内采用与 `@` 菜单（`页面` / `收集卡片`）完全一致的 Native 分组样式：

1. **分组 1：`命令`（置顶，仅当有匹配系统命令时显示）**
   - 菜单项 `/compact`：
     - 左侧裸线条 `14px`/`15px` 图标（Web `Minimize2` / Flutter `LucideIcons.minimize2`），激活时 `kb-amber`、默认 `kb-ink-2`。
     - 主标题：`/compact`（等宽感清晰识别）+ 右侧轻量胶囊 `可选：保留重点`（当可用时）。
     - 副标题：可用时展示 `压缩较早对话上下文，释放窗口空间`；不可用时（`!canCompact`）整行置灰不可选，副标题直接展示服务端权威 `compactDisabledReason`（如 `当前有任务运行、排队或等待确认，完成后可压缩上下文` 或新建态 `开始对话后可压缩上下文`）。
2. **`0.5px` `hairline` 分割线**（当同时有匹配技能时）
3. **分组 2：`技能`**（沿用既有模糊排序与「已挂载」徽标）。
4. **底部快捷键提示**（仅桌面非触控）：选中项为命令时显示 `↑↓ 选择 · Enter / Tab 补全命令 · Esc 关闭`，选中技能时保持 `↑↓ 选择 · Enter 挂载 · Esc 关闭`。

#### 选择、解析、内联状态与提交拦截（严防泄露为聊天消息）

1. **菜单选中行为**：
   - 点击或按 `Enter` / `Tab` 选中可用的 `/compact` → 将当前 `/...` token 替换为 **`/compact `（含末尾单个空格）**，光标置于末尾，关闭下拉菜单并保持输入框焦点。用户可直接再次按 `Enter` 立即压缩，也可顺手继续输入保留重点（如 `/compact 保留接口与架构决策`）再按 `Enter`。
   - **快捷直通**：若用户在菜单打开时已手工完整输入 `/compact`（无后续空格）并按下 `Tab` → 补全为 `/compact `；若按下 `Enter` → 若当前可用直接进入执行，或补全后按提示二次确认（推荐：**选中菜单项统一补全 `/compact `**，与简报约定一致——零误触，且再按一次 `Enter` 仅 1 键即可执行！）。
2. **双端一致纯函数解析器（`parseAgentSlashCommand`）**：
   - 正则：`/^\/compact(?:\s+([\s\S]*))?$/i` 作用于 `rawText.trim()`（确保 `/compaction-skill` 等自定义技能名绝不误命中）。
   - 解析出 `{ kind: 'compact', instruction: string | null, instructionCodePoints: number }`：
     - `instruction`：参数 `.trim()`，为空则 `null`；
     - `instructionCodePoints`：按 Unicode 码点计数（Web `[...trimmed].length`、Flutter `trimmed.runes.length`），与后端 [ConversationCompactionService.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationCompactionService.java#L507) `codePointCount <= 500` 严格一致。
3. **输入框内联命令提示条**：
   - 当输入正文命中 `/compact` 时，在输入框 Chip 托盘上方展示一条极轻的 Native 命令提示条（`rounded-kb-ribbon`，`bg-kb-well/65`）：
     - 可用且未超长：`压缩上下文 · Enter 立即执行`（若已附带保留重点，右侧显示等宽字数如 `12 / 500`）；
     - 超过 500 码点：语义红 `保留重点最多 500 字（当前 518 / 500）`，禁用发送按钮；
     - 正在压缩：微型 Spinner + `正在压缩较早上下文…`；
     - `!canCompact`（含运行中或未建会话）：静默灰显示 `disabledReason`。
   - 当命中 `/compact` 时，**自动隐藏/禁用「补充到当前任务」（`canSupplement` / `onSupplement`）**，防止用户在任务运行中把 `/compact` 误发成 `steer` 指令。
4. **提交拦截优先级（硬护栏）**：
   - Web [agent-composer.tsx](../../../apps/web/src/features/personal-agent/composer/agent-composer.tsx#L299) `send()` 开头（IME 校验之后、创建 `operationId` 与 `onStage`/`onSend` 之前）与 Flutter [agent_composer_submission.dart](../../../apps/flutter_client/lib/features/agent/agent_composer_submission.dart#L113) `send()` 开头：
     - 只要 `parseAgentSlashCommand(text)` 命中 `/compact`：
       - 若 `compacting` → 忽略防连点；
       - 若 `!canCompact`（含 `conversationId == null`、任务运行中、无新轮次）→ 弹出轻提示（Web `notify` / Flutter `showKbToast`）展示精确原因并 `return`，**绝不调用 `POST /messages`**；
       - 若 `instructionCodePoints > 500` → 提示超长并 `return`；
       - 若可压缩 → 调用既有 **`POST /api/v1/agent/conversations/{id}/compactions`**（复用 `agent.compactConversation(instruction)` / `vm.compactConversation(instruction: instruction)`，自动携带幂等 `operationId`！）：
         - **成功**：清空输入框中的 `/compact ...` 文本（不动其他未发草稿附件或仅清空正文），弹成功 Toast `已压缩较早上下文（涵盖 N 轮）`，SSE/响应刷新上下文窗口计数；
         - **失败**：保留输入框中的 `/compact ...` 文本（不丢失用户辛苦写的保留重点），弹错误 Toast / 内联错误提示，允许用户直接重试。
5. **输入框占位文案同步**：
   - Web：`输入消息…（@ 引用，/ 命令与技能）`
   - Flutter：`向 Agent 提问…（@ 引用页面或收集，/ 命令与技能）`（窄屏保持 `向 Agent 提问…`）

### 5.2 瘦身版只读上下文窗口浮层（Web + Flutter + 实机 Bug 根治）

#### Flutter 实机截图（`media_1796483311211_b33a914c.png`）两处 Bug 精确根因与修复

1. **文本异常居中根因**：经查 `~/.pub-cache` 中 `shadcn_ui` 的 `lib/src/components/popover.dart:294-301`，`ShadPopover` 强制用 `DefaultTextStyle(textAlign: TextAlign.center, child: ...)` 包裹所有弹出层内容！因此 [agent_context_meter.dart](../../../apps/flutter_client/lib/features/agent/agent_context_meter.dart#L651-L850) 中所有未显式声明 `textAlign` 的 `Text(...)`（副标题、拆解左侧标签 `系统与工具`/`对话历史`/`工作集`、原 `保留重点` 标题与页脚）全部被继承为居中对齐。
   - **修复**：在 `_AgentContextMeterPanel`（以及统一模型与思考强度弹层 `AgentModelPicker`）最外层包裹 `DefaultTextStyle.merge(textAlign: TextAlign.start, child: ...)`，并给所有拆解行左侧标签显式加 `textAlign: TextAlign.start`、右侧数字显式加 `textAlign: TextAlign.end`。
2. **`上下文窗口 · 1%` Tooltip 压盖页脚根因**：[agent_context_meter.dart](../../../apps/flutter_client/lib/features/agent/agent_context_meter.dart#L296-L297) 的触发器 `Tooltip` 始终开启，且未监听 `_popover.isOpen`；点击打开浮层后鼠标仍停留在底部触发按钮附近，`Tooltip` 浮层以更高 Overlay 层级弹出，正巧盖住上方 `ShadPopover` 的底部页脚。
   - **修复**：用 `ListenableBuilder(listenable: _popover, ...)` 包装触发器，当 `_popover.isOpen` 为 `true` 时将 `Tooltip.message` 置空串 `''`（Flutter 原生静默禁用），并在 `onTap` 调用 `_popover.toggle()` 前显式执行 `Tooltip.dismissAllToolTips()`；同时将 `ShadAnchorAuto` 调整为 `followerAnchor: Alignment.bottomRight, targetAnchor: Alignment.topRight, offset: Offset(0, -8)`（与 Web `side="top" align="end"` 精确对齐，绝不越界或遮挡触发器）。

#### 全新只读遥测浮层视觉结构（Web `312px` + Flutter `312px`）

彻底删除表单、`Input`/`TextField` 与大号黄色 Glow「压缩上下文」按钮，整张浮层回归 [DESIGN.md](../../../DESIGN.md) 的安静只读液态玻璃遥测面板（`24px` 连续圆角、`0.5px` 亮边；Flutter 严格保持 `kb.readingSurfaceSolid` 零 `BackdropFilter` 遵守 WebView 安全护栏）：

```text
┌─────────────────────────────────────────────┐  ← 312px 宽，24px 圆角，0.5px rim
│ 上下文窗口  [实测]               142k / 1M  │  ← 13px semibold ink + 10.5px 胶囊 + 12px 等宽
│ ▓▓▓▓▓░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░  │  ← 4px–5px 进度条（>70% 警告 / >90% 危险）
│ 模型窗口 1M · 约 826k 自动压缩 · gemini-4-neon│  ← 11px ink-2，严格左对齐
│                                             │
│ 系统与工具                             2.8k │  ← 单列行：左对齐 12px ink-2，右对齐等宽 12px ink
│ 压缩摘要（>0 时展示）                  1.4k │
│ 对话历史 (8 轮)                      128.4k │
│ 工作集（>0 时展示）                   10.8k │
│ 当前任务（>0 时展示）                 12.1k │
│ ─────────────────── 0.5px ──────────────────│  ← 以下区块仅在 promptCache != null 时渲染
│ ● 缓存命中率                           78%  │  ← 绿点 + 左标签 + 右语义绿/中性等宽百分比
│ ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓░░░░░░░░░░░  │  ← 3px 细轨（cachedTokens > 0 时渲染）
│ 本会话已命中 412k / 528k 输入               │  ← 11px ink-2 等宽数字，左对齐
│                                             │
│ [可选] ⚠ 已有 N 轮超出原文窗口，建议 /compact│  ← 仅 historyOmitted > 0 时展示
│ [可选] 上次压缩：涵盖 6 轮 · 释放约 48k     │  ← 仅 lastCompaction != null 时展示
│ ─────────────────── 0.5px ──────────────────│
│ 模型 42 次 · 工具 14 次 · 5 分 42 秒        │  ← 11px ink-3 等宽紧凑页脚，左对齐
│ ─────────────────── 0.5px ──────────────────│
│ 输入 /compact 压缩较早上下文              › │  ← 极轻幽灵可点行（hover:well）；不可用时降级静默原因文本
└─────────────────────────────────────────────┘
```

- **底部静默快捷行交互（`onPrefillCompact`）**：
  - 当 `canCompact && !compacting`：整行为极轻幽灵按钮（无黄底、无边框），点击关闭浮层并预填 `/compact ` 至输入框且聚焦。
  - **非空草稿保护**：若用户当前输入框里已经写了一段非 `/compact` 的草稿文字，点击快捷行**绝不静默覆盖用户已写正文**，而是关闭浮层并轻提示 `输入框已有未发送草稿，清空后输入 /compact 即可压缩`。
  - 当 `compacting`：展示微型 Spinner + `正在压缩较早上下文…`。
  - 当 `!canCompact`：渲染不可点击的静默左对齐原因文案（`11px` `ink-3`）。
- **Web 拆解列宽优化**：将 [context-meter.tsx](../../../apps/web/src/features/personal-agent/cuelark/context-meter.tsx#L168) 的 `grid-cols-2` 改为单列垂直列表（`grid gap-1.5`），与 Flutter 端 100% 一致，彻底解决 `对话历史 (12 轮)` 在两列布局下被挤压截断的问题，同时在副标题补充 `modelName` 展示。

---

## 6. OpenAPI 公开契约与 `@dontskb/api-client` 同步清单

所有契约变更以 [openapi.yaml](../../../backend/backend-app/src/main/resources/static/openapi.yaml) 为唯一权威源，保持 `additionalProperties: false` 与向后兼容的可空字段风格：

### 6.1 新增端点

- **`PUT /api/v1/agent/conversations/{id}/reasoning-effort`**（`operationId: updateAgentConversationReasoningEffort`）
  - 请求体：`AgentUpdateReasoningEffortRequest`
    ```yaml
    AgentUpdateReasoningEffortRequest:
      type: object
      additionalProperties: false
      required: [reasoningEffort]
      properties:
        reasoningEffort:
          type: [string, 'null']
          enum: [none, minimal, low, medium, high, xhigh, max, null]
          description: 会话级思考强度覆盖；null 表示清除覆盖并跟随当前模型默认设置
    ```
  - 响应 `200`：`AgentConversationResponse`（`Cache-Control: no-store`）。

### 6.2 既有 Schema 增量扩展

| Schema 名称 | 新增 / 变更字段 | 类型与说明 |
| --- | --- | --- |
| `AgentModelProfile` | `effectiveSupportedEfforts`<br>`supportedEffortsSource` | `effectiveSupportedEfforts`: `type: array`, `items: {type: string}`（有序生效档位，供统一模型与思考强度选择器直接渲染）<br>`supportedEffortsSource`: `enum: [configured, inferred, none]` |
| `AgentModelProfileMutation` | 仅更新字段描述 | `supportedEfforts`: 空数组或 `null` 表示自动推断；非空表示显式自定义（现同时支持 `responses` 与 Gemini 思考模型）；`reasoningSummary` 与 `reasoningEffort` 同步说明支持 Gemini 思考模型 |
| `AgentConversation` | `reasoningEffort`（可选） | `type: [string, 'null']`, `enum: [none, minimal, low, medium, high, xhigh, max, null]`，缺省/null 表示跟随模型默认 |
| `AgentCreateConversation` | `initialReasoningEffort`（可选） | `type: [string, 'null']`, `enum: [none, minimal, low, medium, high, xhigh, max, null]`，新建对话首条消息原子提交的初始会话思考强度 |
| `AgentEvent.kind` | 追加枚举值 | `reasoning_effort_changed` |
| `AgentEventPayload` | `reasoningEffort`（可选） | `type: [string, 'null']`, `enum: [none, minimal, low, medium, high, xhigh, max, null]`（SSE 收到 `reasoning_effort_changed` 时缺失即视作 `null` 重置为跟随默认） |
| `AgentConversationPromptCacheUsage`（新增） | `inputTokens`, `cachedTokens`, `settledRequests`, `latestInputTokens`, `latestCachedTokens` | `inputTokens` / `cachedTokens`: `int64 >= 0`；`settledRequests`: `integer >= 1`；`latest*`: `[integer, 'null']` (`int64 >= 0`) |
| `AgentConversationContextUsage` | `promptCache`（可选） | `anyOf: [{ $ref: '#/components/schemas/AgentConversationPromptCacheUsage' }, { type: 'null' }]`；无已结算输入用量时为 `null` |

### 6.3 客户端生成物同步命令

改动 [openapi.yaml](../../../backend/backend-app/src/main/resources/static/openapi.yaml) 后必须执行（绝不手改 `packages/api-client` 生成物）：

```bash
corepack pnpm --filter @dontskb/api-client backend:generate \
  --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"
```

---

## 7. 全栈精准文件改动地图

### 7.1 Java 后端（`backend/agent` + `backend/backend-app`）

| 文件路径 | 操作 | 核心职责 |
| --- | --- | --- |
| `backend/backend-app/src/main/resources/db/migration/V30__agent_conversation_reasoning_effort.sql` | 新增 | `agent_conversations.{reasoning_effort, initial_reasoning_effort}`、`agent_events_kind_check` 加 `reasoning_effort_changed`、`agent_model_reservations` 覆盖部分索引 |
| `backend/agent/src/main/java/com/donts/backend/agent/application/model/ModelReasoningEffortPolicy.java` | 新增 | 3-tier 思考强度推断引擎、协议/模型白名单校验、Gemini 线模式（`THINKING_LEVEL`/`THINKING_BUDGET`/`UNSUPPORTED`）与预算表、统一 `compactionEffort` |
| [ModelProfileView.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/model/dto/ModelProfileView.java) | 修改 | 新增 `effectiveSupportedEfforts` 与 `supportedEffortsSource`（兼容历史 JSON 反序列化） |
| [ModelProfiles.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/model/ModelProfiles.java) + [ModelProfileMapper.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/model/ModelProfileMapper.java) | 修改 | 放开 Gemini 思考模型校验、按 `effectiveSupportedEfforts` 校验默认 `reasoningEffort`、读/写/重放均补齐派生字段 |
| [GeminiVisualFormatter.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/GeminiVisualFormatter.java) + [AgentModelFactory.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/AgentModelFactory.java) | 修改 | `GeminiVisualFormatter.applyOptions` 原生下发 `thinkingLevel` / `thinkingBudget` / `includeThoughts`（严格互斥）；`AgentModelFactory` 解除 Gemini 思考模型拦截 |
| [SelectedTaskModel.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/model/SelectedTaskModel.java) + [ContextCompactionMiddleware.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/context/ContextCompactionMiddleware.java) + [AgentConversationCompactionSummarizer.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/context/AgentConversationCompactionSummarizer.java) | 修改 | 3 处 `compactionReasoningEffort` 全部委派给 `ModelReasoningEffortPolicy.compactionEffort` |
| [ConversationView.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/dto/ConversationView.java) + [ConversationRow.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/conversation/ConversationRow.java) + [ConversationMapper.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/conversation/ConversationMapper.java) + [ConversationForkStatements.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/conversation/ConversationForkStatements.java) + [MybatisConversationStore.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/conversation/MybatisConversationStore.java) | 修改 | 读写 `reasoning_effort` / `initial_reasoning_effort`、分支继承、`updateReasoningEffort` 写库并推 `reasoning_effort_changed` 事件 |
| [ConversationEventKind.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/dto/ConversationEventKind.java) + [EventPayload.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/dto/EventPayload.java) | 修改 | 新增 `REASONING_EFFORT_CHANGED` 与 `EventPayload.reasoningEffort` |
| [TaskModelSelections.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/model/TaskModelSelections.java) | 修改 | `beginRequest` / `initialOptions` 合并会话覆盖档位；`change` 切模型时若旧档位不兼容则同事务自动重置并推事件 |
| [AgentController.java](../../../backend/agent/src/main/java/com/donts/backend/agent/interfaces/http/conversation/AgentController.java) + [AgentService.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/task/AgentService.java) + [CreateConversationRequest.java](../../../backend/agent/src/main/java/com/donts/backend/agent/interfaces/http/conversation/dto/CreateConversationRequest.java) + `UpdateReasoningEffortRequest.java` | 修改/新增 | 暴露 `PUT /api/v1/agent/conversations/{id}/reasoning-effort`、`create` 接收 `initialReasoningEffort`、`snapshot` 注入 `promptCache` |
| `ConversationPromptCacheUsage.java` + [ConversationContextUsage.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/dto/ConversationContextUsage.java) + [ConversationContextUsageCalculator.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationContextUsageCalculator.java) + [LiveConversationContextUsage.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/LiveConversationContextUsage.java) + [TaskBudgetMapper.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/task/TaskBudgetMapper.java) + [ConversationCompactionService.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/conversation/ConversationCompactionService.java) | 新增/修改 | 会话已结算 `promptCache` 聚合查询并接入快照、实时 `settleModel` SSE 推送及压缩后计算 |
| [openapi.yaml](../../../backend/backend-app/src/main/resources/static/openapi.yaml) + `packages/api-client/**` | 修改/生成 | 更新契约并运行 `backend:generate` 同步镜像与 TypeScript 类型 |

### 7.2 Web 前端（`apps/web`）

| 文件路径 | 操作 | 核心职责 |
| --- | --- | --- |
| `apps/web/src/features/personal-agent/composer/effort-options.ts` | 新增 | 共享思考强度规范档位短标（`无`/`极低`/`低`/`中`/`高`/`极高`/`极限`）、含义说明、排序、预设组与本地模型设置预览推断 |
| [model-selector.tsx](../../../apps/web/src/features/personal-agent/cuelark/model-selector.tsx) + [agent-model-control.tsx](../../../apps/web/src/features/personal-agent/composer/agent-model-control.tsx) | 修改 | 升级为统一模型与思考强度选择器：支持触发器 `· {shortEffort}` 后缀（偏离默认琥珀点缀、`< 380px` 截断模型名保后缀、`< 320px` 隐藏后缀）、`footer?: React.ReactNode` 固定底部 `Segmented`（`@dontskb/ui/kit/segmented`）与选模型/调强度保持弹层打开联动（不新建独立 `agent-effort-control.tsx`） |
| `apps/web/src/features/personal-agent/composer/slash-commands.ts` | 新增 | `parseAgentSlashCommand`（Unicode 码点 `<= 500` 校验）、系统命令目录与匹配评分 |
| [composer-quick-menu.tsx](../../../apps/web/src/features/personal-agent/composer/composer-quick-menu.tsx) + [use-composer-quick-menu-controller.ts](../../../apps/web/src/features/personal-agent/composer/use-composer-quick-menu-controller.ts) | 修改 | `/` 菜单拆分为置顶「命令」分组 + 「技能」分组；支持 `/compact` 禁用原因与补全 `/compact `；技能加载失败不阻断系统命令 |
| [agent-composer.tsx](../../../apps/web/src/features/personal-agent/composer/agent-composer.tsx) + [composer-toolbar.tsx](../../../apps/web/src/features/personal-agent/composer/composer-toolbar.tsx) | 修改 | 底栏零新增胶囊（复用既有 `AgentModelControl` 槽位）、增加内联 `/compact` 提示条、提交最前拦截 `/compact` 并禁用 `canSupplement`、连接 `onPrefillCompact` |
| [context-meter.tsx](../../../apps/web/src/features/personal-agent/cuelark/context-meter.tsx) + [conversation-compaction-popover.tsx](../../../apps/web/src/features/personal-agent/conversation/conversation-compaction-popover.tsx) | 修改 | 删除内联压缩表单与黄按钮、拆解改单列严格左对齐、接入 `promptCache` 命中率块、副标题展示 `modelName`、底部加静默 `输入 /compact 压缩较早上下文 ›` 入口 |
| [personal-agent-api.ts](../../../apps/web/src/features/personal-agent/personal-agent-api.ts) + [use-personal-agent.ts](../../../apps/web/src/features/personal-agent/runtime/use-personal-agent.ts) + [agent-conversation.tsx](../../../apps/web/src/features/personal-agent/conversation/agent-conversation.tsx) | 修改 | 接入 `updateReasoningEffort`、`initialReasoningEffort`、`reasoning_effort_changed` SSE 同步、模型切换联动并将思考强度状态整合注入 `modelChoice` |
| [model-profile-editor.tsx](../../../apps/web/src/features/settings/model-profile-editor.tsx) | 修改 | 复用 `effort-options.ts`，升级为自动推断展示 + 一键预设 Chips + 可点选档位 Chips + 默认档位下拉，解除 Gemini 思考模型隐藏限制 |

### 7.3 Flutter 原生客户端 macOS / Android（`apps/flutter_client`）

| 文件路径 | 操作 | 核心职责 |
| --- | --- | --- |
| `apps/flutter_client/lib/features/agent/agent_effort_options.dart` | 新增 | 共享思考强度规范档位短标/含义说明/预设组与本地模型设置预览推断（不新建独立 `agent_effort_picker.dart`） |
| [agent_composer_model.dart](../../../apps/flutter_client/lib/features/agent/agent_composer_model.dart) | 修改 | `AgentComposerModel` 维护建会话前 `_heroReasoningEffort` 与 `initialReasoningEffort`；`AgentModelPicker` 升级为统一模型与思考强度选择器（触发器 `{modelName} · {shortEffort}` + `< 380px`/`< 320px` 窄宽回退；桌面 `ShadPopover` + 零模糊 `KbGlassPanel.reading` + `DefaultTextStyle.merge(textAlign: TextAlign.start)` + 开层静默 `Tooltip`；移动 `showAgentAdaptiveSheet`；底部固定 `KbSegmentedControl` 与单次打开连续切换联动） |
| `apps/flutter_client/lib/features/agent/agent_slash_commands.dart` | 新增 | `parseAgentSlashCommand`（`runes.length <= 500`）、系统命令定义与匹配 |
| [agent_quick_menu.dart](../../../apps/flutter_client/lib/features/agent/agent_quick_menu.dart) + [agent_composer_quick_results.dart](../../../apps/flutter_client/lib/features/agent/agent_composer_quick_results.dart) | 修改 | `QuickItem` 扩展 `command` 类型、句首 `/` 置顶「命令」分组（含禁用态原因说明）、技能失败不阻塞命令 |
| [agent_composer_interaction.dart](../../../apps/flutter_client/lib/features/agent/agent_composer_interaction.dart) + [agent_composer_submission.dart](../../../apps/flutter_client/lib/features/agent/agent_composer_submission.dart) + [agent_composer_card.dart](../../../apps/flutter_client/lib/features/agent/agent_composer_card.dart) | 修改 | 底栏零新增槽位（继续由 `modelControl` 承载统一模型与思考强度选择器）、补全 `/compact `、内联命令条、提交最前拦截 `/compact` 并禁用 `onSupplement`、支持预填回调 `prefillCompactCommand()` |
| [agent_context_meter.dart](../../../apps/flutter_client/lib/features/agent/agent_context_meter.dart) | 修改 | 彻底移除内联表单与 `ShadButton`、修复 `DefaultTextStyle(textAlign: TextAlign.center)` 居中 Bug、修复 `Tooltip` 压盖页脚 Bug、接入 `promptCache` 命中率块与底部静默 `/compact ›` 行 |
| `agent_controller.dart` + `agent_protocol.dart` + [agent_screen.dart](../../../apps/flutter_client/lib/features/agent/agent_screen.dart) | 修改 | 会话级 `reasoningEffort` 状态、`setReasoningEffort`、`initialReasoningEffort`、`reasoning_effort_changed` SSE 同步、模型切换联动与 `/compact` 预填连接 |
| [agent_model_editor.dart](../../../apps/flutter_client/lib/features/agent/agent_model_editor.dart) | 修改 | 复用 `agent_effort_options.dart`，淘汰裸逗号文本框，升级为自动推断 + 一键预设 Chips + 可点选档位 Chips + 默认档位 `KbSelect`，解锁 Gemini 思考模型 |

---

## 8. 验证矩阵、存量单测更新与零回归护栏

### 8.1 必须同步更新的既有测试

- [GeminiModelTransportTest.java](../../../backend/agent/src/test/java/com/donts/backend/agent/infrastructure/engine/GeminiModelTransportTest.java#L108-L128)：更新 `rejectsUnknownProtocolAndUnsupportedReasoningOptions`——区分非推理 Gemini 模型（如 `gemini-2.0-flash` 仍拒绝）与推理模型（`gemini-3.1-pro` 下发 `thinkingConfig.thinkingLevel = "HIGH"`、`gemini-2.5-flash` 下发 `thinkingConfig.thinkingBudget = 24576`，且严禁同时发送两字段）。
- [ModelProfilesTest.java](../../../backend/agent/src/test/java/com/donts/backend/agent/ModelProfilesTest.java)：补充 Gemini 思考模型配置通过、非推理 Gemini 拒绝、`supportedEfforts=[]` + 默认 `reasoningEffort="high"` 自动推断校验通过、以及 `effectiveSupportedEfforts` / `supportedEffortsSource` 输出断言。
- [ConversationCompactionServiceTest.java](../../../backend/agent/src/test/java/com/donts/backend/agent/application/conversation/ConversationCompactionServiceTest.java#L479-L505)：覆盖 `xhigh`/`max` 降级与 `gpt-5.4-pro` 最低档位保底（`medium`）。

### 8.2 分层验证清单

| 层级 | 必跑验证与核心用例 |
| --- | --- |
| **Java 后端单测 & 集成** | `./mvnw -pl agent test` + 专用 Testcontainers PostgreSQL 集成测试：`V30` 迁移与 CHECK 约束；`ModelReasoningEffortPolicy` 全模型族矩阵（含非推理排除、未知模型返回 `[]`）；本地 `HttpServer` 抓包验证 Gemini 3/4 仅发 `thinkingLevel`、Gemini 2.5 仅发 `thinkingBudget`、绝不双发；切换不兼容模型自动清零会话 `reasoning_effort` 并推 `reasoning_effort_changed`；`promptCache` 聚合在存在未结算行（`settled=false`）时仍准确统计已结算请求并在无请求时返回 `null`。 |
| **契约与 SDK** | `corepack pnpm --filter @dontskb/api-client backend:generate --source "$PWD/backend/backend-app/src/main/resources/static/openapi.yaml"` + `corepack pnpm --filter @dontskb/api-client check`。 |
| **Web 单元测试 & Playwright** | `corepack pnpm --filter @dontskb/web test` + `check` + 多视口（`1440×900` / `1280×800` / `768×1024` / `393×852` 及陪伴态 `340px` 窄容器，明/暗双主题）真浏览器验收：① 底栏无额外独立强度按钮——推理模型触发器展示 `{modelName} · {shortEffort}`（会话显式偏离默认时后缀琥珀点缀），非推理模型仅展示 `{modelName}`，`< 380px` 截断模型名保后缀、`< 320px` 隐藏后缀无溢出；② 统一模型弹层底部固定 `Segmented`（`自动` + 可用档位），点击分段立即发 `PUT /reasoning-effort`（内联 pending 且保持弹层打开）与 SSE 同步，弹层内切换模型时动态刷新底部可用档位不关闭（切至非推理模型自动隐藏底栏），`Esc`/点外部关闭；③ `/` 菜单置顶 `/compact`、补全 `/compact `、拦截提交（含运行中/`!canCompact`/`>500` 码点/中文 IME 合成态均不发消息）；④ 上下文浮层无输入框与黄按钮、单列左对齐、3 态缓存命中率准确渲染、点击底部 `/compact ›` 保护非空草稿。 |
| **Flutter macOS & Android** | `flutter analyze` + `flutter test`：① `agent_context_meter_test.dart` 断言 `DefaultTextStyle.textAlign == TextAlign.start`、开层时触发器 `Tooltip` 静默、3 态 `promptCache` 展示与无内联表单/按钮；② `/compact` 菜单置顶、补全与拦截测试；③ 统一 `AgentModelPicker` 测试：底栏无额外按钮，推理模型触发器展示 `{modelName} · {shortEffort}` 及 `< 380px`/`< 320px` 窄宽回退、非推理模型仅示模型名，宽屏 `ShadPopover` 与窄屏 `showAgentAdaptiveSheet` 底栏均固定 `KbSegmentedControl`，单次打开内切模型与切强度均保持打开并实时刷新底栏与 pending 态；④ 零回归护栏：`#87` 上下文浮层与陪伴态 `AgentModelPicker` 弹层均使用零模糊 `KbGlassPanel.reading`（零 `BackdropFilter`）、`DefaultTextStyle.textAlign == TextAlign.start` 与开层静默 `Tooltip`、`#115` 触发器在 `340px`/`393px` 宽下不换行不溢出、`agent_model_editor` 预设 Chips 交互。 |
| **文档与格式** | `corepack pnpm check:docs` + `git diff --check`。 |
