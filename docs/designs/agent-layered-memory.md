# Agent 分层记忆

[首页](../../README.md) / [文档中心](../README.md) / Agent 设计

新账号第一次聊天就能记住偏好。用户可以在聊天里保存、更正或忘记，也可以在「设置 → Agent」查看、更正、撤销、清空或关闭长期记忆。关闭后停止个性化读写和跨会话经历检索，当前会话仍能接着聊，已保存的技能仍由技能目录管理。

| 层次 | 什么时候写入 | 什么时候召回 |
| --- | --- | --- |
| 工作记忆 · 当前会话 | 用户消息、任务状态、回答、交付和工作对象各自进入原有持久记录。新任务冻结近期完整问答、较早任务摘要和带版本的工作对象引用。 | 首轮装入最近最多 12 轮完整问答，总计最多 24,000 字符。再往前最多 10 个任务只提供目标摘录、状态、受阻原因、交付和任务引用。需要原文时按引用打开。任务恢复读取同一目标版本的检查点。 |
| 情景记忆 · 以前的任务 | 任务完成、受阻或取消后，目标、回答和已登记的交付就成为可检索的经历。来源仍是原任务。 | 模型在用户提及往事时调用 `memory(action="recall")`。PostgreSQL 在本人其他会话中按目标、回答、交付名称和会话标题匹配关键词，返回最多 5 个任务，附来源会话、任务 ID、摘录和至多 4 项交付。 |
| 语义记忆 · 长期偏好与稳定事实 | 前台对话中模型可直接调用 `memory(action="save" | "correct" | "forget")`（无需回传逐字 `quote`，也不经过自然语言关键词正则拦截）；后台在对话停顿后做纯结构清理（剥离 Markdown 引用块、代码块、HTML 与含凭据行），再交由模型纯语义判断是否 `SAVE`/`OBSERVE`/`CONFIRM`/`CORRECT`/`FORGET`。 | 每次模型请求前按账号实时读取最近更新的生效记忆，**不做硬编码范围词过滤**，默认自动注入最多 **100 条 / 12,000 字符**（附带 `(scope)` 标签供模型按语义判断适用性）；当生效条数超过首屏注入预算时，在末尾提示总数并由模型按需调用 `memory(action="list", query=...)` 检索或分页查阅其余条目。 |
| 程序性记忆 · 可复用的做法 | 用户可以让 Agent 把流程交付为 `SKILL.md`。Web、macOS 和 Android 的作品卡提供「保存为技能」，预览并确认后将选定版本的字节导入个人技能库。 | 新任务冻结可用技能版本。AgentScope 的 `HarnessSkillMiddleware` 提供目录，模型用 `load_skill_through_path` 按需读步骤。执行仍受本次任务的工具权限和审批约束。 |

## 确定性边界 vs LLM 语义职责

为了避免自然语言正则词表陷入无穷无尽的补丁循环，系统将语义判断与安全/一致性底线严格分离：

- **Java 服务端只守确定性非 NLP 底线**：
  1. **开关与来源归属**：校验 `agent_memory_settings.enabled` 与 `source.userAuthored()`（定时任务、系统合成任务禁止写记忆）。
  2. **敏感凭据与长度拦截**：`PersonalMemoryPolicy` 拒绝密码、口令、验证码、API Key、Bearer Token、私钥块与签名链接；单条规则正文上限 1,000 字符（数据库列上限 1,024）。
  3. **容量配额**：单账号最多 **500 条生效记忆**、**500 条待印证观察**（90 天自动过期清理）。
  4. **并发、时序与版本控制**：账号咨询锁（`agent.memory`）、`id + revision` 乐观锁 CAS、清空/修改水位线（防止早于清空或更新的旧任务回写复活）、幂等与撤销脱敏。
  5. **后台纯结构清洗**：`PreferenceTextSanitizer.forReview` 仅剥离 Markdown `>` 引用块、围栏/缩进代码块、HTML 块与含凭据行，并在超长时保留首尾 8,192 字符，不维护任何中英文意图词表。
- **LLM 负责全部自然语言语义判断**：
  - 前台 Agent 持有完整多轮上下文，用户以任何自然说法要求记住/修改/忘掉规范（包括指代上下文的“把刚才总结的记下来”），直接将完整清晰的规则正文写入 `assertion` 并立即生效；
  - 后台静默回顾模型结合单条清洗后消息与既有 `active`/`pending` 列表，语义区分明确长期规则（`SAVE`）、日常隐式偏好（`OBSERVE`，记入 `agent_preference_observations` 持久化提炼后的 `assertion`，跨另一独立任务 `CONFIRM` 后晋升）、重复重申（`DUPLICATE`）、明确更正（`CORRECT`）与明确撤回（`FORGET`）。

## 后台归并机制

用户发出独立任务或手动引导时，后端在保存消息的事务里登记消息 ID。聊天可以立即继续。默认每 5 秒领取一次，同一账号等 30 秒安静窗口；持续输入时，最老的一条等到 4 个窗口即可处理。每条消息至多尝试 3 次，后台调用使用来源任务已持久绑定且目前仍匹配的本人模型配置（无工具、最多 45 秒、2,048 个输出 token），并按 120,000 字符总预算打包最近更新的 `active` 与 `pending` 投影。

- 后台输出仅接受封闭 JSON 建议（最多 4 项），目标 `memoryId`/`revision` 必须严格来自本次投影且通过安全校验。
- 后台等待模型时不占用账号锁；提交前重新核对消息、设置、领取令牌和记忆快照。
- 若前台工具已在同一消息上完成相同 `correct`/`forget`，后台自动跳过，避免重复递增修订号。
- 待确认项 90 天后失效，由后台分批清理；每分钟维护同时清理同范围同正文的重复历史条目，保留用户修订过的版本。

### 参考实现与取舍

- ChatGPT 公开了用户可随时查看、纠正、删除记忆的方式，DontsKb 沿用透明可控的设置页管理。[ChatGPT 记忆说明](https://help.openai.com/en/articles/8590148-memory-in-chatgpt)
- Letta 与 LangMem 采用后台延迟归并思路；DontsKb 将后台语义整理与 PostgreSQL 事务性版本/水位守卫结合，兼顾零词表摩擦与强一致性。[Letta 的后台记忆计算](https://www.letta.com/blog/sleep-time-compute/) · [LangMem 延迟处理示例](https://langchain-ai.github.io/langmem/guides/delayed_processing/)

## AgentScope 的职责

项目使用 AgentScope Java 2.0.5。读路径通过原生 `MemoryGetTool` 读取当前请求的只读 `MEMORY.md` 投影（不打开宿主文件或 SQLite，每次请求临时注入且不写入检查点）；写路径与检索由统一 `memory` 工具映射到带安全、配额与版本校验的 PostgreSQL 事务。

## 验证

在仓库根目录运行 `python3 backend/scripts/test_agent.py --scenario memory --skip-browser` 与 `python3 backend/scripts/test_agent.py --scenario memory-consolidation --skip-browser`，或运行隔离库集成测试 `AgentPersistenceAcceptanceIT`、`AgentMemoryReviewQueueAcceptanceIT`。客户端与发布检查见[测试说明](../testing-and-environments.md)。
