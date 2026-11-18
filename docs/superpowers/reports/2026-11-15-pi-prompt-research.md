# Pi 提示链路调研与 DontsKb 现状核对

日期：2026-11-15。本文核对公开源码与本地实现，行为风险属于静态分析结论；没有将其当作真实模型失败复现。配套方案见[提示链路优化设计](../specs/2026-11-15-agent-prompt-design.md)。

## 结论

Pi 最值得借鉴的是把角色、能力规则、工具契约与上下文分开，并让规则跟随实际工具。DontsKb 已有严格的工具快照、业务审批、材料引用和结果恢复能力，应该补齐模型如何使用这些能力的指导。

推荐优先处理：目标明确时持续执行、必要时才澄清、按真实回执理解状态、恢复折叠结果、按工具能力选择流程。不能仅修改旧研究提示词，也不能预先许诺缩短提示词就会提高准确率或降低总成本。

## 调研版本与证据

- GitHub Releases API 在本次查询返回的最新正式版为 [v1.5.2](https://github.com/earendil-works/pi/releases/tag/v1.5.2)，发布时间为北京时间 2026-11-10 20:25:43。
- 正式版固定提交为 [`b4afdddf44e059c67ccf5097e5317d913521b470`](https://github.com/earendil-works/pi/commit/b4afdddf44e059c67ccf5097e5317d913521b470)。以下 Pi 实现分析均以此提交下载的源码为准。另查询到的 main 提交为 `4f95fbe2f117d288610e937889ad03575777841c`，不混入正式版结论。
- 本地 DontsKb HEAD 为 `68fcbfe940120c4017b1b6ac3f0c7f2a0d684bde`，工作区有产品合仓与博客迁移等既存修改。实现核对采用当前 `backend/agent`；原同级后端仍存在，未修改。
- 项目固定 AgentScope Java 版本为 2.0.5，依据 [backend/pom.xml](../../../backend/pom.xml)。同时检查本机 Maven 下载的官方 `agentscope-harness-2.0.5-sources.jar`，确认 SDK 自带技能目录和按需加载机制。

### Pi 官方来源

| 来源 | 核对内容 |
| --- | --- |
| [system-prompt.ts](https://github.com/earendil-works/pi/blob/b4afdddf44e059c67ccf5097e5317d913521b470/packages/coding-agent/src/core/system-prompt.ts) | `BuildSystemPromptOptions`、`buildRules`、`buildSystemPromptSections`、`diffSystemPromptSections` |
| [skills.ts](https://github.com/earendil-works/pi/blob/b4afdddf44e059c67ccf5097e5317d913521b470/packages/coding-agent/src/core/skills.ts) | `formatSkillsForPrompt` 与技能目录元数据 |
| [read.ts](https://github.com/earendil-works/pi/blob/b4afdddf44e059c67ccf5097e5317d913521b470/packages/coding-agent/src/core/tools/read.ts) | 工具摘要、用法指导、分页与截断恢复 |
| [edit.ts](https://github.com/earendil-works/pi/blob/b4afdddf44e059c67ccf5097e5317d913521b470/packages/coding-agent/src/core/tools/edit.ts) | 参数字段解释与精确编辑语义 |
| [工具贡献测试](https://github.com/earendil-works/pi/blob/b4afdddf44e059c67ccf5097e5317d913521b470/packages/coding-agent/test/tool-system-prompt-contributions.test.ts) | 工具定义与其提示贡献的一致性检查 |
| [compaction.ts](https://github.com/earendil-works/pi/blob/b4afdddf44e059c67ccf5097e5317d913521b470/packages/coding-agent/src/core/compaction/compaction.ts) | 保留目标、约束、进展、决定、下一步与关键上下文的摘要结构 |
| [Codemode](https://github.com/earendil-works/pi/blob/b4afdddf44e059c67ccf5097e5317d913521b470/packages/coding-agent/docs/codemode.md) | 工具编排、按需发现、结果筛选与失败语义 |
| [提示模板](https://github.com/earendil-works/pi/blob/b4afdddf44e059c67ccf5097e5317d913521b470/packages/coding-agent/docs/prompt-templates.md) | 用户命令的文本展开，区别于系统规则与技能 |
| [LICENSE](https://github.com/earendil-works/pi/blob/b4afdddf44e059c67ccf5097e5317d913521b470/LICENSE) | 仓库标注 MIT；本设计自行编写产品文案，没有复制其提示词正文 |

## Pi 的可借鉴机制

### 根据实际工具组合指导

`system-prompt.ts` 接收选中工具、隐藏工具、工具摘要和工具指导。构建时过滤隐藏的直接声明，按工具收集规则，对完全相同的规则去重，再拼入公共规则。角色、工具、规则、文档、项目上下文和技能各有独立段落。

这是提示装配方式；它没有证明“更短必然更好”。对 DontsKb 的直接启示是依据冻结能力快照选规则，不靠模型猜测权限，不按用户目标字符串推断工具可用性。Java 不需要复刻 Pi 的 TypeScript 接口、系统消息增量协议或扩展机制。

### 把三种信息各放在合适的位置

Pi 工具有短摘要、面向模型的用法指导，以及参数 schema/描述。以读取为例，工具描述解释分页与截断，结果还返回继续读取的提示。编辑参数描述则明确批量替换的匹配基准。

DontsKb 可以沿用这一分工：公共 prompt 说明怎样推进任务；能力模块说明跨工具流程；工具定义说明参数、状态和分页单位。无需在主 prompt 再复制完整 schema。

### 技能先给目录，再按需读取

`formatSkillsForPrompt` 先展示技能名称、描述和位置，任务匹配时再读取完整说明。它还会根据读取工具是否直接可见调整提示，不指示模型调用不可见的工具。

AgentScope 2.0.5 已有 `HarnessSkillMiddleware` 和 `SkillPromptBuilder`。因此“不引入新运行时，使用现有官方机制”是可行方向。但 DontsKb 的 `knowledge-research` 技能带有只读限制与旧计划工具要求，不能直接塞给统一助手。权限、审批和未知结果规则也不适合放进可被模型漏读的技能。

### 长任务保存继续工作所需的信息

Pi 压缩摘要保留目标、约束、完成/进行中/阻塞状态、关键决定、下一步与必要上下文。值得借鉴的是摘要的信息结构。它不能替代 DontsKb 的正式回执、当前文档修订或 owner 校验。

DontsKb 当前禁用 SDK 自动压缩，并自行折叠部分旧只读结果。本轮应先补齐如何恢复这些结果的指导，再评估是否需要语义压缩。未测量上下文分布前，不引入新的摘要模型调用。

### Codemode 的收益有实现前提

Pi Codemode 可以编排多个工具，只把筛选后的输出交给模型。官方文档明确，脚本失败不撤销之前发生的调用。它有独立的 QuickJS 执行边界，不能用一段“请并行调用”提示词替代。

本轮借鉴“少返回无关内容、按需了解工具”的原则；不把现有 E2B `execute` 改造成业务工具代理，也不让它接管审批或 MCP 写入。

## DontsKb 当前提示链路

| 环节 | 当前事实 | 证据位置 |
| --- | --- | --- |
| 新统一入口 | `.sysPrompt(PERSONAL_AGENT_V2)`；远端执行入口另拼 `SANDBOX` | [HarnessFactory.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/HarnessFactory.java)，118、235 行 |
| 主规则体积 | 主规则 1586 个 Unicode 码点、3640 UTF-8 字节；执行附加规则 534 个码点、1186 字节 | [personal-agent-v2.md](../../../backend/agent/src/main/resources/agent-prompts/personal-agent-v2.md)、[sandbox.md](../../../backend/agent/src/main/resources/agent-prompts/sandbox.md)；本次 Python 读取统计，未估算 tokens |
| 权限来源 | 任务能力快照冻结精确工具、ASK 工具、作品类型、连接和个人技能 | [CapabilitySnapshot.java](../../../backend/agent/src/main/java/com/donts/backend/agent/application/task/dto/CapabilitySnapshot.java)、[TaskToolCatalog.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/TaskToolCatalog.java) |
| 上下文 | 无检查点时加入历史与工作集；另按条件加入未完输出、选定材料、执行输入，最后为当前目标 | [AgentScopeEngine.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/AgentScopeEngine.java)，452–537 行 |
| 个人记忆 | 每次模型请求实时读取，临时注入，不存进旧检查点 | [PersonalMemoryContext.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/memory/PersonalMemoryContext.java) |
| 完成检查 | `requiresReview` 明确排除 `ANSWER` 和 `AGENT`；统一入口有候选、异步研究、代码作品结算 | [AgentScopeEngine.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/AgentScopeEngine.java)，321–399 行 |
| 结算纠正 | 主模型过早结束且存在未完成候选时，临时加入服务端收口提示 | [SettlementFeedback.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/SettlementFeedback.java) |
| 旧结果恢复 | 只折叠指定旧只读成功结果；保留引用，可按 UTF-8 字节恢复读取 | [ToolResultProjection.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/context/ToolResultProjection.java)、[ResultReadTool.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/context/ResultReadTool.java) |
| 研究技能 | `TrustedSkills` 接入旧 research 装配；统一执行入口使用冻结的个人代码技能仓库 | [TrustedSkills.java](https://github.com/CrxusDonts/DontsKb/blob/71897a57c508e505f00e4ffad18ab9fe99bbff9a/backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/research/TrustedSkills.java)、[SandboxExecution.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/sandbox/SandboxExecution.java) |
| 资源加载 | 启动加载类型化目录，UTF-8 校验，单次参数替换；缺件失败 | [AgentPrompts.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/prompt/AgentPrompts.java) |

### 已有优点

工具和授权来自服务端快照，不依赖模型自报；候选准备与应用分离，批准后以正式回执收口；主规则已经要求围绕用户结果交流；记忆不会被历史检查点复活；读取结果可恢复且不折叠审批或编辑基准。这些设计应保留。

### 需要改善的指导缺口

| 优先级 | 静态观察 | 可能影响与设计回应 |
| --- | --- | --- |
| P0 | 主规则只说“自行选择步骤”，缺少什么时候直接做、什么时候澄清、什么时候算覆盖全部目标 | 增加执行与完成原则；不宣称当前模型必然提前结束 |
| P0 | 文档主流程的准备、修正、检查、批准和恢复集中在长段落 | 按状态给下一步，明确批准后不重复提交，放弃候选不等于目标完成 |
| P0 | 主规则没有说明 `execution_result_ref` 和结果读取工具的关系 | 需要时恢复原结果，不把引用当原文，不把过期恢复当作可安全重跑查询 |
| P1 | 全任务固定主规则里混合文档、作品和可选联网能力 | 以快照选择能力模块，避免不适用流程和不存在的工具名 |
| P1 | `read_document` 是冻结研究材料，编辑另需当前修订 | 明确两条读取路径；不能拿冻结材料当最新编辑基准 |
| P1 | 收集、MCP、Tavily、代码作品指导分散在不同文件和工具描述中 | 明确每类工具的用途、外发约束、授权与正式结果；不统一成一套虚假的审批流程 |
| P1 | 研究引用有明确格式，但普通技术解释、创作与研究需要不同交付 | 按用户目标调整内容，事实有依据、推断有标识、创作不强制引用 |
| P2 | 资源 README 和专题仍提到已不在枚举中的 `personal-agent.md`/v1 路径 | 实施时同步文档，避免维护者修改无效入口 |

以上为优化假设。没有读取生产对话、没有访问用户密钥、没有调用真实模型，也没有成本或成功率 A/B 数据。

独立审查还核对了未知命令边界：[FencedSandbox.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/sandbox/FencedSandbox.java) 的 `execute` 在失去响应时记录 `UNKNOWN`、登记致命故障并上抛。MCP 则由 [MybatisExternalActionStore.java](../../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/persistence/mcp/MybatisExternalActionStore.java) 的 `reconcile` 沿原操作键安排产品核实。因此“核实未知操作”必须按能力区分：MCP 沿现有产品核实/恢复；未知沙箱命令终止当前执行，不能要求模型调用不存在的查询工具。

## 建议取舍

| 方案 | 改动与收益 | 限制 |
| --- | --- | --- |
| A 仅重写现有两个文件 | 最快改善表达，适合短期实验 | 工具条件、统一指导和恢复规则仍分散 |
| B 公共主规则加按能力组合模块，推荐 | 对应现有快照与 Markdown 资源；覆盖统一入口，便于验证 | 需要一个确定性的组合器和能力装配回归 |
| C 固定规划器、执行器、独立复核器 | 可分别约束规划与检查 | 增加模型调用和新状态，简单任务也可能付出额外延迟；现有证据不足以支持 |

用户授权整体调研与设计并由设计者排序。本文推荐 B，未将推荐写成已经批准的产品变更。具体文案、装配条件、状态表与评测方案见配套设计。

## 本次验证范围

本次查询了正式发布元数据，按固定提交读取 Pi 的系统提示、工具、技能、模板和压缩源码，核对了本地入口与官方 SDK 源码。交付为文档，未修改产品代码或提示资源、未执行部署、未运行产品测试。文档检查结果在配套设计的交付记录中列出。

## 外部审阅核对

2026-11-15 收到外部 Agent 对上述两份文档与当前源码的审阅。以下区分真实契约问题、设计补充和需要收窄的推断；均仅修订设计，尚未实施产品变化。

| 审阅项 | 核实结果与处理 |
| --- | --- |
| 恢复状态码 | 成立。`ResultReadTool` 的 `ErrorCode.NOT_FOUND` 对外映射为 `unavailable`，原设计的 `not_found` 写错，已改为真实四状态并补按需回读 |
| 无分支模板与条件裁剪 | 成立。当前收集读/写、候选放弃是必选；作品开启时作品放弃必选。保留一个收集模块并收紧为双工具条件，去掉虚构可选分支，不设计不合法的只读收集快照；实际可选的 HTML/图形与个人技能拆成独立片段，由 Java 决定是否追加 |
| HTML 与图形检查 | 成立。`CandidateToolsV2` 区分 structure_only 与 requires_fixed_renderer_image。HTML-only 不应等待内置渲染图，设计新增分类型附加规则 |
| 结算反馈放在首部 | 代码事实成立。`SettlementFeedback` 目前 addFirst；设计改为临时 SYSTEM 末置，并要求最终原生请求及检查点回归。效果属于待测假设 |
| 反馈中的 apply_* | 不能照抄。作品没有单独的 apply 工具，仍须绑定到正文候选并应用；未 ready 的候选先修正，不能为了收口盲目应用或放弃 |
| 稳定 prompt 保证缓存命中、首部插入必然 cachedTokens=0 | 结论过强。相同静态前缀有利于复用，但完整渲染输入还包括工具与相关设置；缓存条目是否可用也影响命中。已改成检查真实请求与 usage，不承诺百分比 |
| 模块膨胀 | 采纳维护约束。增加内置组合码点上限，区分 SDK 技能目录、工具 schema 与数据；上限本身不证明效果更好 |
| 研究读取与编辑读取重复 | 采纳路由指导。纯编辑直接读取当前 revision 和块；研究兼编辑允许两类读取，不加全局“双读取即失败”规则 |
| USER 数据边界与最后消息 | 采纳来源标注，拒绝绝对化最后 USER 规则。首次 goal 在末尾，但恢复/纠正/引导可有后续消息；设计使用 JSON 数据包络且保持原消息角色与顺序 |
| 多轮工作集与结算自愈评测 | 采纳，并补 HTML-only、无个人技能，共 28 场景。全量两版本各重复三次为 168 次；自动硬断言与固定 8 场景盲评分层 |
| UUID/内部字段零出现 | 仅适用于不需要这些字段的普通最终回答。诊断、代码、schema 及执行详情可能合理包含字段，按用户目标设置允许项，不用全局正则代替语义判断 |

SDK 传输核对依据本机官方 `agentscope-extensions-model-openai-official-2.0.5-sources.jar`：`ResponsesRequestMapper.java` 的 `map` 第 116 行使用顺序映射 input；`mapHistory` 第 363–368 行遍历消息，`mapSystemMessage` 第 380–388 行生成 SYSTEM input item。项目 `AgentModelFactory` 使用默认模型 builder，没有替代 formatter。末置 SYSTEM 的设计因此与当前直接映射相符，但仍须专用 stub HTTP 验证实际模型请求，不能仅由 Java 列表顺序宣称模型行为已经改善。

缓存事实依据 [OpenAI Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)：完整渲染前缀匹配、工具/设置变化和可用缓存条目共同影响复用。审阅中的“100%”“天然保证”不是本次源码检查可以证明的结论。
