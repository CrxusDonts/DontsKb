# Agent 记忆混合检索（pgvector + Embedding）设计

日期：2026-12-06
状态：已确认，实施中
适用范围：DontsKb 后端（`agent`、`backend-app`）、OpenAPI / `@dontskb/api-client`、Web 设置页、Flutter 设置页

## 1. 背景与目标

当前 Agent 记忆系统的三条读取路径中，热层语义偏好已改为全量直注（最新最多 100 条 / 12,000 字符），但冷层读取仍依赖纯关键词/二元组子串匹配：

- 跨会话情景记忆 `memory(action="recall")`：通过 `EpisodeMemorySearch`（去硬编码停用词 + 中文 2-gram）与 `EpisodeMemoryMapper`（PostgreSQL `pg_trgm` `LIKE '%term%'`）检索历史任务，同义转述（如「MySQL 死锁」vs「数据库锁表」）、跨语言查询会完全漏召回，且缺少时间衰减与按时间窗口翻近况能力。
- 超额个人记忆 `memory(action="list", query=...)`：仅做空白分词全词子串匹配，当个人记忆超过 100 条热层预算后，检索长尾记忆缺少语义召回能力。

### 目标

1. 为账号提供简洁的**两层模型服务架构**与可选 **Embedding 语义检索配置**：
   - 在「设置 → 模型服务」顶部合并为 **「默认模型」**（能力分配层），包含 **对话模型** 与 **向量模型（语义检索）** 两项；
   - 底部保持统一的 **「服务商」**（唯一连接与凭据层，如 OpenRouter、Gemini 或任意自定义 OpenAI 兼容服务商）；
   - 向量模型直接引用下方某个服务商（仅需选服务商、填模型名与可选维度），**不重复维护第二套 API Key / Base URL / 代理表单**；若要接入独立向量服务（如硅基流动、百炼），直接在「服务商」新增一条记录即可复用。
   - 同步将「设置 → Agent」从单页长滚动重构为 **3 个真实切换标签页**（**长期记忆** / **技能** / **执行与安全**），并在长期记忆页展示只读的「语义检索状态条（可一键跳转模型服务）」与面向 500 条容量的即时搜索栏。
2. 利用生产 PostgreSQL 16.15 已自带的 `pgvector 0.8.2`，为个人长期记忆（`agent_memories`）与历史情景任务（`agent_tasks`）建立解耦的向量索引表、部分 `halfvec` HNSW 索引与后台异步回填 Worker。
3. 将 `memory(action="recall")` 与 `memory(action="list", query=...)` 升级为 **`pg_trgm` 稀疏路 + `pgvector` 语义路 + RRF（倒数排名融合）+ 时间衰减** 混合检索，并为 `recall` 补齐多组近义 `queries[]` 与时间窗口浏览（`recentDays`），同时移除 `EpisodeMemorySearch` 中的硬编码中英文停用词表。
4. 未配置 Embedding、关闭开关或上游接口超时/异常时，全部检索路径自动无缝降级回 `pg_trgm` + 时间衰减，绝不阻塞聊天或令工具报错。

### 非目标（本期不做）

- 本期不改造知识文档与收集箱的全局搜索（但 `EmbeddingClient` 与 `EmbeddingSettings` 按独立领域边界抽象，后续可直接复用）。
- 本期不引入独立的第三方 Reranker 模型调用。
- 本期不改变热层前 100 条 / 12,000 字个人偏好的全量直注机制（避免 RAG 漏掉全局风格规范）。

### 反目标（底线约束）

- **绝不混查不同模型或不同维度的向量空间**：所有向量记录携带 `embedding_fingerprint` 与 `embedding_dim`，查询严格按当前指纹与维度过滤。
- **绝不暴露明文 API Key**：API 响应、日志、Langfuse 追踪与报错中严禁出现密钥；复用模型服务商时全程仅引用 `providerId`，不复制密文或明文。
- **绝不阻塞前台聊天响应**：新记忆/任务入库后由后台 Worker 异步向量化；查询期 Embedding 请求严格限时（5 秒）并自动降级。
- **绝不因旧客户端或扩展缺失破坏存量功能**：不修改已应用的 `V1`–`V3` 迁移，不破坏现有 `GET/PUT /api/v1/agent/memory-settings` 与 `memory` 工具的向后兼容。

---

## 2. 信息架构与方案比选（Approaches）

| 方案 | 做法 | 优点 | 代价与取舍 | 结论 |
| --- | --- | --- | --- | --- |
| **两层模型服务 + 3-Tab Agent（选定）** | 在「设置 → 模型服务」顶部「默认模型」并列配置「对话模型」与「向量模型（语义检索）」，二者共同引用下方唯一「服务商」凭据层；「设置 → Agent」改为「长期记忆 / 技能 / 执行与安全」三标签页，长期记忆只放只读语义状态条与跳转入口 | 职责完全正交（模型服务管连接与模型分配，Agent 管记忆/技能/安全）；零重复 Key/URL/代理表单；复用既有加密与代理；不破坏「服务商」的单一数据源地位 | 需微调「模型服务」页首卡及「Agent」页标签结构，归档服务商时需拦截正被向量检索启用的服务商 | **选定** |
| **旧方案 A1（在长期记忆里内嵌独立自定义表单）** | 把 Embedding 放在「设置 → Agent → 长期记忆」，同时支持复用服务商与自定义独立 URL/Key | 离记忆开关较近 | 「服务商」与「向量」平级却耦合，且引入第二套凭据管理与代理表单，心智割裂 | 淘汰 |
| **方案 A2** | 放进「设置 → 连接与授权」与 Tavily / E2B 并列 | 结构与现有外部服务一致 | 已有 OpenRouter / Gemini 密钥的用户要重复维护两份 Key | 淘汰 |
| **方案 B** | 服务端 `backend.env` 全局统一配置一套 Embedding | 零前端表单、全局维度固定 | 违背全站 AI 费用由各账号自持的架构原则，且无法按账号切换模型 | 淘汰 |

---

## 3. 生产环境约束与前置条件

经实测生产数据库 `dontskb`（PostgreSQL 16.15）：

- 服务器已预装 `vector 0.8.2` 与 `vectorscale 0.9.0`；`pg_trgm 1.6` 已启用。
- `vector` 扩展元数据为 `superuser = t, trusted = f`；应用运行账号 `dontskb` 为非 superuser（`rolsuper = f`，库 owner 为 `admin`）。
- **上线前置动作**：在部署包含 `V4` 迁移的新后端镜像前，需由 `admin`（或云数据库控制台）在 `dontskb` 库执行一次：
  ```sql
  CREATE EXTENSION IF NOT EXISTS vector;
  ```
- **迁移脚本兼容性**：`V4__memory_hybrid_embeddings.sql` 采用条件创建语句：
  ```sql
  DO $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
      CREATE EXTENSION vector;
    END IF;
  END $$;
  ```
  在本地隔离集成测试容器（`pgvector/pgvector:0.8.2-pg17`，测试角色为 superuser）中自动创建扩展；在生产库已由 `admin` 预开启后自动跳过，不会触发非 superuser 权限错误。
- **备份与空目标恢复兼容（工程决策）**：
  - 生产库 `dontskb` 非 superuser 且 `vector` 非 `trusted`；若恢复前由 `admin` 在空目标库预装 `vector` 扩展，现有 `MaintenanceDatabase.inspect(..., empty = true)` 会因 `public` 下出现扩展自带的 `pg_type`/`pg_proc` 报错 `TARGET_DATABASE_NOT_EMPTY`，且 `pg_restore` 会因 `COMMENT ON EXTENSION vector` 失败。
  - **落地处理**：修改 `MaintenanceDatabase` 的空库检查 SQL，排除隶属于 `vector`/`pg_trgm` 扩展的对象（`NOT EXISTS (SELECT 1 FROM pg_depend d JOIN pg_extension e ON e.oid = d.refobjid WHERE d.objid = ... AND d.deptype = 'e' AND e.extname IN ('vector', 'pg_trgm'))`），同时在 `backend/scripts/ops/maintenance.py` 的 `pg_restore` 增加 `--no-comments`，并在 `MaintenanceIT` 补充非 superuser 预装 `vector` 扩展后的恢复验收测试。
- **本地开发库与测试容器迁移策略（工程决策）**：
  - 全部 15 处临时/隔离测试 Postgres 入口（8 个 Testcontainers 集成测试基类/用例与 7 个 Python 验收脚本，均从空库启动）统一升级为官方镜像 `pgvector/pgvector:0.8.2-pg17`（与生产 `vector 0.8.2` 精确对齐）。
  - `backend/compose.dev.yaml` 挂载了已有 Alpine（musl）持久化卷 `postgres-data`，不得直接换为 Debian（glibc）镜像以免触发排序规则/索引损坏；改为通过轻量的 `backend/docker/postgres-pgvector.Dockerfile`（基于 `postgres:17.6-alpine` 安装 `pgvector 0.8.2`）构建本地开发库镜像，平滑兼容现有开发卷且不清理任何本地数据。

---

## 4. 数据库设计（`V4__memory_hybrid_embeddings.sql`）

不修改 `V1`–`V3`，新增 4 张表，向量列使用 PostgreSQL 原生文本字面量 `CAST(#{vector} AS vector)` 读写，不新增额外 Java 向量依赖包。

### 4.1 `agent_embedding_settings`（每账号语义检索配置）

仅引用「模型服务 → 服务商」中的既有服务商，不重复存储协议、URL、密钥或代理字段：

| 字段 | 类型与约束 | 说明 |
| --- | --- | --- |
| `owner_id` | `varchar(36) PK FK -> identity_accounts(id)` | 所属账号 |
| `enabled` | `boolean NOT NULL DEFAULT false` | 是否启用语义检索与后台向量化 |
| `provider_id` | `varchar(36) NULL FK -> agent_model_providers(id) ON DELETE SET NULL` | 引用的模型服务商 ID（须属于当前账号且未归档） |
| `model_name` | `varchar(200) NULL` | Embedding 模型名（如 `gemini-embedding-001`、`openai/text-embedding-3-small`） |
| `dimensions` | `integer NULL` (`CHECK (dimensions IS NULL OR (dimensions >= 64 AND dimensions <= 4000))`) | 可选 Matryoshka 请求维度（留空表示使用模型原生维度） |
| `revision` | `bigint NOT NULL DEFAULT 1 CHECK (revision > 0)` | 乐观锁修订号 |
| `updated_at` | `timestamptz NOT NULL DEFAULT clock_timestamp()` | 最近更新时间 |

**服务商归档保护**：当 `ModelProviders` 归档一个服务商时，若当前账号的 `agent_embedding_settings` 处于 `enabled = true` 且 `provider_id = providerId`，拒绝归档并提示先在「默认模型 → 向量模型」切换或关闭语义检索（与现有「需先删除服务商下模型再归档」规则保持一致）。

### 4.2 `agent_embedding_operations`（配置保存幂等表）

- `PK(owner_id, operation_id)`，`fingerprint varchar(64) NOT NULL`，`receipt jsonb NOT NULL`，`created_at timestamptz NOT NULL DEFAULT clock_timestamp()`。
- 与 `agent_memory_operations` / `agent_tool_service_operations` 保持一致的幂等重放与冲突检测（`OPERATION_CONFLICT` / `REVISION_CONFLICT`）。

### 4.3 `agent_memory_embeddings`（个人记忆向量索引）

- `memory_id varchar(36) PK FK -> agent_memories(id) ON DELETE CASCADE`
- `owner_id varchar(36) NOT NULL`
- `content_hash varchar(64) NOT NULL`（SHA-256 of `topic + "\n" + scope + "\n" + content`）
- `embedding_fingerprint varchar(64) NOT NULL`（SHA-256 of `apiStyle + "|" + normalizedBaseUrl + "|" + modelName + "|" + actualDim`）
- `embedding_dim integer NOT NULL CHECK (embedding_dim >= 64 AND embedding_dim <= 4000)`
- `embedding vector NOT NULL`（未限定全局固定维度，允许不同账号使用不同模型维度）
- `updated_at timestamptz NOT NULL DEFAULT clock_timestamp()`
- 索引：
  - B-Tree：`(owner_id, embedding_fingerprint, embedding_dim)`
  - 4 个部分 `halfvec` HNSW 表达式索引（覆盖 99% 主流模型维度：`768`、`1024`、`1536`、`3072`，`halfvec` 在 `pgvector 0.8.2` 中支持最高 4,000 维且内存减半）：
    ```sql
    CREATE INDEX agent_memory_embeddings_hnsw_1536_idx
      ON public.agent_memory_embeddings
      USING hnsw ((embedding::halfvec(1536)) halfvec_cosine_ops)
      WHERE embedding_dim = 1536;
    ```
    （`768` / `1024` / `3072` 同理；若某模型返回非这 4 档维度，例如 512 或 2048，自动走 `(owner_id, embedding_fingerprint, embedding_dim)` B-Tree 筛选后的精确余弦扫描，500 条以内耗时 < 2ms。）

### 4.4 `agent_episode_embeddings`（历史任务情景向量索引）

- `task_id varchar(36) PK FK -> agent_tasks(id) ON DELETE CASCADE`
- `owner_id varchar(36) NOT NULL`
- `conversation_id varchar(36) NOT NULL`
- `content_hash varchar(64) NOT NULL`（SHA-256 of 拼接后的情景摘要文本）
- `embedding_fingerprint varchar(64) NOT NULL`
- `embedding_dim integer NOT NULL CHECK (embedding_dim >= 64 AND embedding_dim <= 4000)`
- `embedding vector NOT NULL`
- `task_updated_at timestamptz NOT NULL`（同步自 `agent_tasks.updated_at`，用于时间窗口筛选与时间衰减）
- `updated_at timestamptz NOT NULL DEFAULT clock_timestamp()`
- 索引：
  - B-Tree：`(owner_id, embedding_fingerprint, embedding_dim, task_updated_at DESC)`
  - 同上 4 档（`768`、`1024`、`1536`、`3072`）部分 `halfvec` HNSW 表达式索引。

---

## 5. Embedding 配置解析与 HTTP 客户端

### 5.1 有效配置解析（`EmbeddingConfigResolver`）

给定可信 `ownerId`：

1. 读取 `agent_embedding_settings`；若不存在、`enabled = false`、`provider_id` 为空或 `model_name` 为空，返回 `Optional.empty()`。
2. 查询 `ModelProfileStore.provider(ownerId, providerId)`；若服务商不存在或已归档（`archived = true`），返回 `Optional.empty()`（并在状态视图中暴露 `provider_unavailable`）。
3. 协议映射：模型服务商 `apiStyle = "responses"` 映射为 Embedding 协议 `openai`；`apiStyle = "gemini"` 映射为 `gemini`。直接沿用服务商的 `baseUrl`、`useProxy` 与 `ModelCredentials.decrypt(ownerId, provider.credentialBinding(), provider.credential())`。
4. **安全与 SSRF 校验（工程决策）**：
   - 由于 `POST /api/v1/agent/embedding-settings/test` 会按用户选中的服务商立即发起服务端出站 HTTP 请求，而 `ModelProviders.validateUri()` 仅检查 HTTPS 语法不拦截内网 IP，因此 `EmbeddingConfigResolver` 与 `HttpEmbeddingClient` 必须统一执行严格 SSRF 防护。
   - 解析出的直连目标 URL 统一通过 `common` 模块的 `OutboundTargetPolicy.validateEndpointWithoutDns(url, allowLoopbackHttp)`（限制 `<= 2048` 字符、拒绝私网/环回/保留 IP 与 `.local`/`.internal`/`.localhost`）并在 OkHttp 直连时使用 `OutboundTargetPolicy.resolveEndpointAddresses` 执行 DNS 钉扎防 DNS Rebinding；仅当显式配置测试开关（默认 `false`）时放行本机回环 HTTP。
   - 当 `gemini` 且 `useProxy = true` 时，经账号出站代理转发（复用 `OutboundProxyResolver` 与 `AgentModelFactory` 代理逻辑）。
5. **配置指纹（`configFingerprint`）与向量指纹（`embeddingFingerprint`）**：
   - `embeddingFingerprint = sha256(apiStyle + "|" + normalizedBaseUrl + "|" + modelName + "|" + actualDim)`。
   - **重要**：当用户在「设置 → 模型服务」修改了被复用服务商的 `baseUrl` 或 `apiStyle` 时，解析出的 `embeddingFingerprint` 自动变化，查询自动过滤掉不兼容旧向量，后台 Worker 自动重算，无需额外同步触发器。

### 5.2 Embedding HTTP 客户端（`HttpEmbeddingClient`）

使用现有 `OkHttpClient`（不跟随重定向、显式连接/读超时，连接池复用）：

- **OpenAI 兼容协议（`openai`）**：
  - `POST {baseUrl}/embeddings`（自动处理 `baseUrl` 末尾斜杠；支持 OpenRouter `https://openrouter.ai/api/v1`、OpenAI `https://api.openai.com/v1`、硅基流动、百炼等）。
  - 请求体：`{"model": modelName, "input": texts, "encoding_format": "float"}`；仅当用户配置了 `dimensions != null` 时附带 `"dimensions": dimensions`。
  - 鉴权头：`Authorization: Bearer <apiKey>`。
  - 响应按 `data[].index` 排序读取浮点数组。
- **Gemini 原生协议（`gemini`）**：
  - 单条（查询或 1 条文本）：`POST {baseUrl}/v1beta/models/{model}:embedContent`。
  - 批量（2–16 条文档）：`POST {baseUrl}/v1beta/models/{model}:batchEmbedContents`。
  - 鉴权头：`x-goog-api-key: <apiKey>`。
  - 传入 `taskType`：建索引传 `RETRIEVAL_DOCUMENT`，搜索查询传 `RETRIEVAL_QUERY`；当 `dimensions != null` 时附带 `outputDimensionality`。
  - 若 `useProxy = true`，经账号出站代理转发（同 `AgentModelFactory`）。
- **向量校验与规范化**：
  - 检查返回向量数量与输入一致、维度在 `[64, 4000]`、无 `NaN`/`Infinity`。
  - 执行 L2 归一化（避免非单位向量影响余弦距离稳定性）。
- **超时与缓存**：
  - 查询期单次请求超时 **5 秒**（失败或超时记录安全分类日志后返回空，触发 `pg_trgm` 降级）。
  - 后台建索引超时 **20 秒**，单批最多 **16 条**。
  - 查询期增加有界 Guava `Cache`（最多 512 项、TTL 10 分钟，键为 `ownerId + configKey + query`），避免同会话短时间重复向量化相同查询词。

---

## 6. 后台异步向量化与回填（`MemoryEmbeddingWorker`）

沿用 `MemoryReviewWorker` 的虚拟线程 `SmartLifecycle` 架构（受 `backend.agent.worker-enabled` 控制，单元测试中不自动启动）：

1. **轮询节奏**：空闲每 5 秒检查一次；发现待向量化数据时连续分批消费（每批最多 16 条），每批之间短暂让出线程，不长期持有 DB 事务或账号锁。
2. **待处理筛选（每个 `enabled = true` 的账号）**：
   - **个人记忆**：查询 `agent_memories` 中 `revoked_at IS NULL` 且满足以下任一条件的记录（按 `updated_at DESC` 最多取 16 条）：
     - `agent_memory_embeddings` 缺失；
     - `content_hash` 与当前文本哈希不一致（内容被修改）；
     - `embedding_fingerprint` 与该账号当前已确认的活跃指纹不一致（切换了模型/地址/维度）。
     - 待向量化文本格式：`"主题：" + topic + (scope != null ? "\n场景：" + scope : "") + "\n内容：" + content`（上限 2,000 字）。
   - **历史情景任务**：查询 `agent_tasks` 中 `status IN ('completed','blocked','cancelled')`（按 `updated_at DESC` 覆盖最近最多 **2,000** 条任务），缺失、`task_updated_at < t.updated_at` 或指纹不匹配的记录，每批最多 16 条。
     - 待向量化文本格式：`conversation.title + "\n目标：" + left(goal, 500) + "\n交付：" + joinedDeliveryLabels + "\n结论：" + left(answer, 1500)`（上限 3,000 字）。
   - **垃圾清理**：每分钟维护时删除对应 `agent_memories.revoked_at IS NOT NULL` 的旧向量行。
3. **探测当前活跃指纹（`activeFingerprint`）**：
   - 因为 `dimensions` 可留空（使用模型原生维度），账号首次启用或切换配置后，Worker / 查询在拿到第一批响应的 `actualDim` 时计算出精确 `embeddingFingerprint` 并缓存（内存缓存 + 可从最新向量行恢复），从而保证不同维度的历史向量不会被误查。
4. **失败退避与可观测**：
   - 按 `ownerId` 维护进程内失败状态（安全错误码如 `auth_failed`、`endpoint_unreachable`、`rate_limited`、`invalid_response`）与指数退避（30s → 2m → 10m）；用户保存新配置或点击「测试连接」成功时立即清零退避。

---

## 7. 混合检索算法与 `memory` 工具升级

### 7.1 `memory` 工具契约升级（[MemoryToolHandler.java](file:///Users/donts/Desktop/DontsKb/backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/memory/MemoryToolHandler.java)）

- **`action="recall"`**（跨会话情景召回）：
  - `query`：单组检索词（字符串，1–256 字，可选）。
  - `queries`：多组近义/多角度检索词数组（1–4 条，每条 1–256 字，可选）；与 `query` 合并去重后最多 4 组，批量一次调用 `EmbeddingClient` 获取查询向量，同时提取稀疏检索词。
  - `recentDays`：时间窗口（整数 `1..365`，可选）：
    - 若同时给出 `query`/`queries`：限定只检索最近 `recentDays` 天内结束的历史任务；
    - 若仅给出 `recentDays` 而未给任何查询词：直接按 `updated_at DESC` 返回最近 `recentDays` 天内其他会话的最多 **8** 条已完成/受阻/取消任务（对齐 Claude `recent_chats`，彻底解决「上周那件事但记不清关键词」的问题）。
  - 校验：`query`、`queries`、`recentDays` 至少提供其一。
  - 返回上限：由 5 条提升为最多 **8** 条（每条仍附带 `taskId`、`conversationId`、`conversationTitle`、`status`、`goal`、`answerExcerpt`、最多 4 项 `deliveries`、`endedAt`）。
- **`action="list"`**（超额个人语义记忆查阅）：
  - 省略 `query` 时：按 `updated_at DESC` 分页列出（不变）。
  - 提供 `query` 时：若账号已启用 Embedding 且查到有效向量，走 **`pg_trgm`/子串稀疏路 + `pgvector` 语义路 + RRF** 返回最相关排序结果；否则自动回退为现有空白分词子串筛选。

### 7.2 稀疏路清理（移除硬编码停用词 + 纯结构短词保护，工程决策）

- 删除 `EpisodeMemorySearch` 中的硬编码中英文 `STOP_WORDS` 集合。
- 保留纯结构分词（Unicode 汉字连续段 + 字母数字词 + 汉字 2-gram，去重上限 40 词项），并按纯字符长度区分匹配策略以避免全表误命中：
  - **丢弃 1 字符 ASCII/拉丁字母数字词**（如英文句中的 `a`、`i`），防止 `LIKE '%a%'` 绕过 `pg_trgm` GIN 索引并在降级模式造成全量误匹配；
  - **2 字符 ASCII/拉丁字母数字词**（如 `Go`、`AI`、`UI`、`PR`、`V4`）：在 SQL 中使用词边界正则 `~ ('\m' || q.term || '\M')`，精准命中短技术专名而不误匹配长单词子串；
  - **≥3 字符字母数字词与 ≥2 字符汉字词项**：继续使用 `LIKE '%' || q.term || '%'`，稳定命中既有 `pg_trgm` GIN 索引。

### 7.3 混合检索融合公式（RRF + 时间衰减）

在单次 PostgreSQL 只读查询事务中执行：

1. **HNSW 迭代扫描保护**：当走部分 `halfvec(N)` HNSW 索引（`N ∈ {768, 1024, 1536, 3072}`）时，事务内先执行 `SET LOCAL hnsw.iterative_scan = 'relaxed_order';`，防止共享 HNSW 索引按 `owner_id` 过滤后出现候选不足。
2. **双路候选池**：
   - **稀疏路（Sparse）**：按原有字段加权得分取 Top 30，给出 `sparse_rank`（1..30）。
   - **稠密路（Dense）**：对 `queries` 的 1–4 个查询向量分别按余弦距离 `embedding::halfvec(N) <=> CAST(#{vec} AS halfvec(N))`（非标准维度则 `embedding <=> CAST(#{vec} AS vector)`）在 `owner_id = #{owner} AND embedding_fingerprint = #{fp} AND embedding_dim = #{dim}` 内取 Top 30，每个文档取其跨 `queries` 的最佳 `dense_rank`（1..30），且过滤掉余弦距离过远（如 `> 0.78`，即相似度 `< 0.22`）的纯噪音结果。
3. **RRF 融合与时间衰减**：
   - `rrf_score = (sparse_rank IS NOT NULL ? 1.0 / (60.0 + sparse_rank) : 0.0) + (dense_rank IS NOT NULL ? 1.0 / (60.0 + dense_rank) : 0.0)`
   - **情景记忆叠加时间衰减**：`final_score = rrf_score * (0.75 + 0.25 * exp(-greatest(0, age_days) / 30.0))`（近 30 天内平滑加权最高 +25%，避免陈旧长文本压过近期任务，又不埋没高相关旧任务）。
   - **个人记忆 `list(query)` 不做强时间衰减**（旧的长期习惯同样重要，仅在同分时按 `updated_at DESC` 排序）。
   - 若降级（无向量）：稀疏路排名同样叠加上述时间衰减后取 Top 8。

---

## 8. HTTP API、OpenAPI 与多端 UI 设计

### 8.1 后端接口（`/api/v1/agent/embedding-settings`）

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/v1/agent/embedding-settings` | 读取当前账号 Embedding 配置、可用状态与后台索引进度（`Cache-Control: no-store`） |
| `PUT /api/v1/agent/embedding-settings` | 幂等乐观锁更新配置（`operationId` + `baseRevision`）；校验通过后保存并唤醒后台 Worker |
| `POST /api/v1/agent/embedding-settings/test` | 使用传入草稿或已保存配置发起一次 `"ping"` 向量化测试，返回 `{ok, dimensions, latencyMs, errorCode}`，不落库、不泄密 |

- 同步更新 `backend/backend-app/src/main/resources/static/openapi.yaml` 并运行 `corepack pnpm --filter @dontskb/api-client backend:generate` 生成最新 TypeScript 类型。
- 不修改既有 `/api/v1/agent/memory-settings` 与 `/api/v1/agent/memories` 契约。

### 8.2 Web 设置页（`apps/web`）

1. **「设置 → 模型服务」两层结构（`model-profiles.tsx` + 新增 `model-embedding-row.tsx`）**：
   - 顶部 **「默认模型」** 卡片升级为能力分配层，包含两行：
     - **对话模型**：保留现有默认对话模型展示与切换入口；
     - **向量模型（语义检索）**：新增 `ModelEmbeddingRow`（独立文件保持 <= 600 行），包含启用开关、服务商下拉（复用同页已加载的非归档服务商列表）、向量模型名输入框（随选中服务商协议动态提示 `gemini-embedding-001` 或 `openai/text-embedding-3-small`）、可选维度输入框、`测试连接` 与 `保存` 按钮，以及实时连通状态与索引进度（`记忆 X/Y · 历史任务 A/B`）。无重复 API Key / Base URL / 代理表单；当尚无服务商时提供直接引导提示点击下方「+ 添加服务商」。
   - 下方 **「服务商」** 区域保持唯一连接与凭据层；对当前正被向量检索启用的服务商展示轻量标签「向量检索使用中」。
2. **「设置 → Agent」三标签页重构与记忆搜索（`agent-settings-page.tsx` + `memory-settings.tsx`）**：
   - 将原垂直堆叠页改为 **3 个真实切换标签页**：`长期记忆`、`技能`、`执行与安全`（切换标签仅渲染当前标签内容，保持页面安静简洁）。
   - 在 `长期记忆` 标签页中：
     - 顶部控制卡包含「启用长期记忆」开关 + 只读的「语义检索状态条」（展示 `已启用 · Gemini · gemini-embedding-001 · 已索引 X/Y` 或 `未启用`，右侧提供「前往模型服务 →」按钮直接跳转 `settings/models`）；
     - 记忆列表上方新增**即时本地搜索输入框**与数量统计（`X / 500 条`），方便在 500 条容量下快速过滤查看或编辑/删除单条记忆。

### 8.3 Flutter 设置页（`apps/flutter_client`）

- 在「设置 → 模型」页面（`agent_model_settings.dart`）顶部新增 `AgentModelEmbeddingSection`（独立文件 `agent_model_embedding_section.dart`，严控 <= 600 行），展示与 Web 对等的向量模型配置（启用开关、服务商选择、模型名、可选维度、测试连接、保存与索引进度）。
- 在「设置 → 长期记忆」（`agent_memory_settings.dart`）顶部展示只读的语义检索状态条（可跳转模型设置）并为记忆列表新增本地搜索过滤框。

---

## 9. 测试与上线验证策略

1. **后端单元测试**：
   - `EmbeddingConfigResolverTest`：服务商复用（OpenRouter `responses -> openai`、Gemini 继承 `useProxy`、归档服务商拦截）、SSRF 内网 IP/保留主机阻断、服务商改地址后指纹变化检测。
   - `HttpEmbeddingClientTest`（本地 `HttpServer`）：OpenAI `/embeddings` 批量请求与 `dimensions`、Gemini `embedContent`/`batchEmbedContents` 与 `taskType` + 出站代理转发、L2 归一化、超时与异常安全分类（不泄露 Key）。
   - `EmbeddingSettingsServiceTest` & 服务商归档保护测试：启用中服务商禁止归档、关闭或切换后可归档。
   - `MemoryToolHandlerTest`：`recall` 单查询 / `queries[]` 多查询 / 纯 `recentDays` 时间浏览 / 校验报错，`list` 透传查询。
   - `MemoryEmbeddingIndexerTest`：新增、内容变更、切换模型重算、失败指数退避。
2. **隔离数据库集成测试（`pgvector/pgvector:0.8.2-pg17` + `redis:7.4.2-alpine`）**：
   - 真实执行 `V1`–`V4` Flyway 迁移与 `MigrationBaselineContractTest`，以及非 superuser 预装 `vector` 后的 `MaintenanceIT` 恢复校验。
   - 验证 `agent_memory_embeddings` 与 `agent_episode_embeddings` 写入、4 档部分 `halfvec` HNSW 索引命中与 `hnsw.iterative_scan = 'relaxed_order'`。
   - 验证跨会话 `recall` 的语义召回（纯关键词 0 重合时靠向量命中）、RRF 融合排名、时间衰减、纯 `recentDays` 浏览、多账号严格隔离、切换指纹后旧向量不被混查、Embedding 不可用时无缝降级 `pg_trgm`。
   - 验证超额个人记忆 `list(query)` 的语义召回与降级回退。
3. **前端与跨端检查**：
   - OpenAPI 契约测试 + `@dontskb/api-client` 重新生成 + `apps/web` TypeScript 类型检查与设置页单测 + `apps/flutter_client` 静态分析与组件测试 + `corepack pnpm check:file-length`。
4. **生产发布顺序**：
   1. `admin` 在生产库 `dontskb` 执行 `CREATE EXTENSION IF NOT EXISTS vector;` 并确认 `pg_extension` 中 `vector 0.8.2` 已就绪。
   2. 合并推送 `main`，触发后端与 Web 自动部署。
   3. 核验后端容器 SHA、`V4` 迁移成功日志、公网 readiness 及 Web 镜像版本。
   4. 若用户授权，帮助其账号绑定现有 OpenRouter / Gemini 服务商并测试连通性与后台回填进度。

---

## 10. 留给实施计划（Builder）自主决定的细节

- `MemoryEmbeddingWorker` 的具体内部类拆分与批处理 SQL 写法（需满足 Checkstyle `FileLength <= 600`、`CyclomaticComplexity <= 20` 及 `ArchitectureTest` 规范）。
- OpenAI 兼容端点拼接 `/embeddings` 时对 `/v1`、`/v1/`、`/embeddings` 结尾的容错规范化实现。
- 稀疏路与稠密路在 MyBatis Mapper 中是拆为两个方法在 Java 做 RRF 融合，还是单 SQL CTE 完成（要求两者在语义上等价，且在有向量时必须于只读事务内设置 `SET LOCAL hnsw.iterative_scan = 'relaxed_order'`）。
