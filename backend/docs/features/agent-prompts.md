# Agent 的提示词与工具选择

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> [通用主提示词](../../agent/src/main/resources/agent-prompts/core.md)决定如何推进任务，[产品交互规则](../../agent/src/main/resources/agent-prompts/interaction.md)规定如何呈现结果。其他模板从[资源目录](../../agent/src/main/resources/agent-prompts/README.md)查找。

同一个 Agent 可以直接计算队列积压，也可以检索资料、执行工具并交付报告。主循环没有额外的任务分类请求。每次调用时，系统提示词与上下文按来源分层组装。

| 位置 | 回答的问题 | 实现 |
| --- | --- | --- |
| 通用原则 | 用户想达成什么结果？如何处理障碍？ | `core.md` 约束自主执行、权限、证据和核验，不包含产品名、工具清单或富块语法 |
| 产品交互 | 怎样让用户查看成果或追溯出处？ | `interaction.md` 区分已读来源与对象入口，要求基于正式回执表述结果。客户端仍按结构化交付记录展示可打开的对象 |
| 工具目录与跨工具指引 | 本轮有哪些工具，不同修改应走哪条路径？ | `AgentTool.guidance` 声明跨工具配套指引；`AgentPromptComposer` 校验冻结目录后确定性去重；Harness 装配后再次核验实际注册的工具名 |
| 工具定义与参考资料 | 参数怎么填、特殊格式怎么写？ | 单工具语义放在各自描述与字段 schema 中；文档写作与受控可视化块（思维导图、图表、指标卡、时间线、标签页、draw.io/HTML）规范通过 `load_skill` 按需加载对应技能说明，不常驻系统前缀 |
| 动态上下文 | 已读取哪些原文、目标是什么版本、本轮诉求是什么？ | 历史、材料、用户输入与记忆按来源传入；材料目录说明读取位置；显式技能只传入名称，目录索引与按需激活由 `SkillToolHandler`（`load_skill`）提供并持久化至 `agent_tasks.activated_skills` |
| 当轮反馈 | 为什么需要调整当前策略？ | 输出语言由临时指令约束；结算只在存在明确交付缺口时追加反馈；输出截断通过当前运行的独立恢复状态复用已完成结果 |
| 专用角色 | 派生子任务、收集理解、文章整理、图稿复核等需要返回什么？ | 角色单独装配，指令与用户输入分离；整图替换由产品入口显式触发；视觉复核必须附带对应页面的原生图像 |

这种将简短公共角色与当前可用工具贡献的跨工具指引按目录拼装的分工，参考了 Pi 公开实现（[系统提示组装](https://github.com/earendil-works/pi/blob/5b9dd6c955b9b2d49e2884aa6cdebc44a42b16e2/packages/coding-agent/src/core/system-prompt.ts#L88-L161)、[edit](https://github.com/earendil-works/pi/blob/5b9dd6c955b9b2d49e2884aa6cdebc44a42b16e2/packages/coding-agent/src/core/tools/edit.ts)、[write](https://github.com/earendil-works/pi/blob/5b9dd6c955b9b2d49e2884aa6cdebc44a42b16e2/packages/coding-agent/src/core/tools/write.ts)）。审批、归属校验、预算计量与最终回执全部由 Java 后端产品控制面执行。

### 以“调研 PiAgent”为例

用户问“帮我调研 PiAgent”，有联网能力时可以从公开源码开始。若要“对比我的笔记”，按 [knowledge.md](../../agent/src/main/resources/agent-prompts/capabilities/knowledge.md) 阅读指定资料。比如用户在 Web 文章侧栏问“这篇笔记里最多重试几次？”，用 `read_ref` 读取输入框附带的文章。需要当前修订或块结构时再用 `read_doc`。目标不清楚或需要其他来源时用 `search`。

用户要一篇草稿时可以直接在会话里交稿。要求存入知识库时，按 [document-writing.md](../../agent/src/main/resources/agent-prompts/capabilities/document-writing.md) 区分新建和局部编辑。该指引随 `write_doc` 加载，只读任务仍能获得阅读指引。用户只要下载报告时，由沙箱指引解释怎样发布文件。

上述选择由模型根据实际请求和已开放能力做出。权限、审批、版本校验与回执由运行时检查。技能目录只列名称和说明，加载后才能看到复杂格式和领域方法。新增技能无需在组装器中添加名称判断。

修改富块上限时，同步检查提示词、截断恢复、技能和[三端共用的边界样例](../../../contracts/agent/rich-blocks.json)。例如时间线允许 20 项，第 21 项应被拒绝。

## 从搜索结果读到一段正文

用户问「现在的 PiAgent 是怎么分层的。好像有很多层？」。假设知识库中同时有一篇总览和三篇专题笔记，可以这样读总览。

| 工具 | 参数示例 | 接下来判断什么 |
| --- | --- | --- |
| `search` | `{"query":"PiAgent","scope":"knowledge"}` | 从 `data` 中按标题和摘要选文章。假设这次返回的 `handle` 是 `d1`。 |
| `read_doc` | `{"documentId":"d1"}` | 短文或没有标题的文章直接返回 Markdown。有标题且纯文本超过 4 KiB 时，默认给出章节和每节开头最多 180 个字符。 |
| `read_doc` | `{"documentId":"d1","mode":"section","section":"s2"}` | 如果概览没有讲清层间关系，选择目录中对应的章节。内容包含子节，遇到同级或更高标题结束。 |
| `read_doc` | `{"documentId":"d1","mode":"matches","query":"agent-core"}` | 不知道位置时也可以直接找词。按字面量忽略大小写，默认返回 5 个匹配块，每块首处命中前后各取最多 100 个字符。 |

这些是按需选择的读法。概览已经解释清楚时可以直接作答。若只有本地笔记，说明结论依据，重复打开旁支笔记无法证明上游当前版本也一样。[行为评测](agent-behavior.md)用固定材料检查这条路径。

如果用户问“刚才引用过哪些资料”，无需编造关键词。先调用 `tool_search({"query":"workspace"})`，再调用 `workspace({"action":"references_list","refType":"material"})`。省略 `refType` 可列出所有类型的近期引用，默认 10 条，最多 20 条。知道关键词时可以直接调用 `search({"query":"PiAgent","scope":"references"})`。所有搜索范围都要求提供非空 `query`。

`read_ref` 的 `limit` 按 UTF-8 字节计，范围为 4 到 32,768。续读直接传回 `nextOffset`，它按 UTF-16 代码单元计。例如“版本😀”前 6 个字节是“版本”，下一页从偏移 2 开始，4 个字节可以完整读到 😀。只登记本页实际返回的内容。

短句柄绑定账号、会话和对象版本。假设搜索返回的 `d1` 指向第 3 版，阅读前文章更新到了第 4 版。

- 要对比两个版本，用 `read_ref({"handle":"d1"})` 读取第 3 版，再搜索并打开第 4 版的句柄。两版都读到正文后，同一回答可以分别引用它们。历史版本已不可访问时，不能拿最新版顶替。
- 要编辑当前正文，用旧句柄调用 `read_doc` 会返回 `revision_conflict`。重新搜索并按新版目录选章节。搜索结果、纯目录、空大纲、空页和未命中结果都不能作为正文证据。
- 卡片可用 `read_ref({"handle":"c1"})` 打开。若当前修订与句柄不符，重新查找卡片。

## 修改、交付与截断恢复

同一个短句柄可以从搜索用到编辑。假设用户要求给刚读过的文章改名，`read_doc` 返回 `handle=d1`、`revision=3`。调用 `edit_doc` 时可以直接传入下列参数。

```json
{"documentId":"d1","baseRevision":3,"title":"PiAgent 运行机制","operations":[]}
```

读写共用 [DocumentLocator](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/contentedit/DocumentLocator.java)。其他会话的引用不可跨会话使用，非文档句柄和当前会话无法解析的句柄返回 `not_found`。句柄绑定的版本与 `baseRevision` 不符时返回 `revision_conflict`。即使二者一致，落库前仍要检查文章归属和当前修订，按任务要求审批。

- 咨询类问题直接回答；仅在对象或授权含糊且确实需要写入时请求澄清。
- 文章新建/重写与局部编辑统一通过无状态 `write_doc` / `edit_doc`（`DocumentAuthoringService`）完成；图表与 HTML 在 E2B 可用时先经 `render_diagram` 离线渲染并视觉自检，再写入正文。
- `read_doc` 按视图校验输入。默认 `overview`，只看目录用 `toc`，全文用 `markdown` 分页。结果截断时使用返回的 `nextOffset` 续读。`outline` 可以带父块和分页大小，`block` 必须指定目标块。参数不合法时不会读取文章。指定块不存在时不登记已读版本或引用。
- `edit_doc` 的六种操作按类型各发布一份字段表。共用必填项列在 `required`，其他合法组合由 `DocumentOperationSchema` 根据服务端校验规则生成参数签名。替换文字必须同时给出 `oldText` 和 `newText`，后者显式传空字符串才代表删除。只改标题时提供 `title` 和空操作列表。追加到文末要明确给出 `appendToEnd: true`。
- 只读任务加载 `capabilities/read-only.md`。限制跟随任务，补充和继续沿用，同一会话的新任务独立决定权限。冻结工具目录、混合动作的参数枚举和派发校验都受 `ReadOnlyPolicy` 限制。提示词负责解释边界，违规调用由服务端拒绝。
- 指定清单时，`context/delivery-targets.md` 同时传入目标 `targets` 和已核验的结果 `completed`。恢复时可据此跳过已经完成的写入。服务端独立校验提案、回执和正式发布记录。
- 普通对话按实际操作展示成果。运行时不解析用户原话来创建交付要求。自由文本里的遗漏和不实陈述由行为评测对照真实数据检查。
- 沙箱中已读取的可写文件用 `edit_file` 做局部替换；`write_file` 用于新建路径，完整重写可另存新文件；重复结构优先由脚本生成。
- 等待审批提案与正式回执已落库是独立状态（Default 模式下由 `ToolSuspendException("awaiting_approval")` 单跳挂起；Bypass 模式下原子落库并返回正式回执）。独立沙箱文件以 `publish_output` 发布到工作区产物栏为交付，文章与外部业务写入沿各自正式入口完成。
- 模型输出达到上限导致截断时，丢弃该次响应中的全部工具调用，并从首轮目标或最近成功回执检查点恢复，复用已有读取与文件产物：
  - 问答场景压缩重答，多项创作先完成并保存一个可预览单元；
  - 局部编辑先用有界只读查询定位，已有成功回执的稳定查询不整批重复；
  - 恢复后的写入一次推进一项，已保存文件继续局部编辑或复用；
  - 待审批或状态未知的操作先按原操作核实，不重复派发。

## 怎么知道编辑有没有改对

假设用户要删除《发布检查》中间的“旧流程已下线。”，保留首尾两段。模型看到的 `edit_doc` 成功结果里，`edit` 字段如下。

```json
{
  "title": "发布检查",
  "titleChanged": false,
  "unchangedPrefixBlocks": 1,
  "unchangedSuffixBlocks": 1,
  "before": {
    "blockCount": 1,
    "blocks": [
      { "type": "paragraph", "text": "旧流程已下线。", "truncated": false }
    ],
    "truncated": false
  },
  "after": { "blockCount": 0, "blocks": [], "truncated": false }
}
```

这里能核对三件事。标题没变，首尾的两个原生块都没变，中间整段已经删除。若只是清空段落，`after.blockCount` 仍会是 1。

[DocumentEditSummary](../../agent/src/main/java/com/donts/backend/agent/application/content/dto/DocumentEditSummary.java) 核对操作、文档、修订号与保存结果哈希后，比较冻结的前后两棵原生内容树。免审批写入直接使用本次候选。审批恢复时只取对应提案，读取不到已验证的原文时保留正式回执，省略摘要。摘要描述本次提交的版本，用户后来修改的内容要重新读取。

- 开头和末尾只计入完全相等的顶层块，包含块标识、样式和子节点。仅修改标题时，正文全部计入开头，两个变化区间都是空的。
- 中间区间可能含有未修改的块。每侧展示前 3 个块，每块展示前 160 个 Unicode 码点。区间的 `truncated` 表示还有块，单块的 `truncated` 表示还有文字。表格以制表符分列、换行分行。
- 摘录只包含纯文本。需要验证单元格样式、图片、嵌入源码或未显示的部分时，再用 `read_doc` 针对性读取。Markdown 视图始终返回 `truncated`，仅有后续页时才给出 `nextOffset`。

## 工具参数怎样写得短且准确

以 `memory` 为例。模型看见 `forget(id,revision)`，便知道撤回要指定哪条记忆及其版本。它也能看到 `assertion` 字段，因为保存和修正需要正文。若撤回时一并传入 `assertion`，分派器会拒绝这次调用，原记忆保持不变。

[ToolActionSchema](../../agent/src/main/java/com/donts/backend/agent/application/execution/tool/ToolActionSchema.java) 从同一张参数表生成动作签名和执行前校验，供记忆、收集箱、文档管理、博客和工作区工具使用。

| 信息 | 放在哪里 | 例子 |
| --- | --- | --- |
| 工具的用途和重要副作用 | 工具描述 | 记忆写入立即生效 |
| 每个动作接受哪些字段 | 动作签名，`?` 表示可选 | `list(query?,offset?,limit?)` |
| 类型、枚举、长度和取值范围 | 字段 schema | `limit` 是 1 到 100 的整数 |
| 省略的含义、单位、互斥关系等 | 字段说明及对应的解码或业务校验 | 省略 `limit` 默认取 50，`recall` 至少需要一个搜索条件 |

查询和写入分组方便模型读懂签名。权限由 `ReadOnlyPolicy` 独立决定。例如 `memory.list` 属于查询，但只读任务看不到整个 `memory` 工具。混合工具只发布允许的动作及其相关字段。

## 管理工具怎样按需加载

查询外部工具时，[目录实现](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/mcp/McpToolDirectory.java)一次读取当前授权，按连接核验目录版本，再从可见工具中匹配。发现和执行之间可能撤权，实际调用还会重新校验。外部工具定义不进入向量检索。

> 工作区有几篇文章、几张未归档且不在回收站的卡片？只看目录和收集箱统计，不要打开正文。

问“PiAgent 的工具循环在哪里结束”，可以直接搜索、阅读和作答。盘点需要另外两种能力。[工具定义](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/AgentTool.java)把文章管理和收集箱标成按需加载。模型起初只看到它们的名称和用途，可以一次查找两项。

| 模型请求 | 工具和参数 | 此时有哪些证据 |
| --- | --- | --- |
| 第一次 | `tool_search({"query":"文章目录和收集箱统计"})` | 返回 `loaded`，包含 `manage_doc` 和 `capture`。还不知道数量 |
| 第二次 | `manage_doc({"action":"tree"})` 和 `capture({"action":"stats"})` | 取得目录和统计，可以核对两项数量 |
| 第三次 | 直接回答 | [隔离样例](agent-behavior.md#只查目录和收集箱统计)中有 3 篇文章、2 张卡片 |

[ToolSearch](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/ToolSearch.java) 先看本轮允许哪些工具。只读盘点只会找到允许查询的管理工具，无法加载记忆、定时计划或外部连接。技能仍用 `load_skill` 读取。

| 输入 | 如何查找 | 成功后能做什么 |
| --- | --- | --- |
| `{"query":"capture"}` | 内置工具名直接匹配，跳过向量服务。多个名称可用空格或逗号分隔，如 `manage_doc capture`，下划线保留在名称里 | 下一轮可以按收集箱的参数定义发起操作 |
| `{"query":"暂存的灵感"}` | 中文按相邻两字、其他语言按词匹配。配置了语义检索时，向量也参与排序 | 有词项命中时最多展开三项。仅语义匹配时，只展开余弦相似度达到 0.55 的第一项。找不到时 `loaded` 为空 |
| `{"query":"list_issues","kind":"read"}` | 指定 `kind` 或 `connectionId` 时只查 MCP。按当前授权核验后，优先返回同名工具 | 从 `tools` 取得最多五份原生参数定义，仍由 `mcp_call` 调用 |

[向量检索](../../agent/src/main/java/com/donts/backend/agent/infrastructure/execution/embedding/ToolVectorRanking.java)复用账号启用的 Embedding 服务。按用途查找时，会把查询文本和允许的内置工具摘要发给该服务。外部目录、参数定义和调用记录不参与向量化。内置摘要向量按账号、实际向量空间和摘要内容缓存 30 分钟，最多 128 组。现有 pgvector 在一次查询内计算余弦相似度，无需建表或后台索引。关闭语义检索、上游不可用或数据库查询失败时，名称和词项匹配仍能工作。

[ModelToolCatalog](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/ModelToolCatalog.java) 只采信本任务工具消息中 `tool_search` 成功回执的结构化标记。用户正文提到工具名不会触发加载。恢复时可从检查点中的回执重建可见集合，压缩移除回执后可以再加载。每次都只从当前工具中选取，执行动作仍需通过派发校验和原有审批。

## 在同一轮任务中使用工具和代码

继续上面的盘点。只需要数量时，读完目录和收集箱统计就能作答。若用户还附了一份访问日志，要求分析慢请求并交付 CSV，且本轮允许使用沙箱，Agent 可以在同一个执行循环中接着处理文件。

| 步骤 | 怎么做 | 容易误判的地方 |
| --- | --- | --- |
| 定位日志 | 用 `read_file` 查看 `inputs/manifest.json`，按条目的 `path` 找到附件 | 目录和收集箱的查询结果不会自动变成文件。清单里没有的路径不能靠猜 |
| 分析数据 | 用 `write_file` 写脚本，调用 `execute` 运行并检查输出 | `execute` 接受命令、可选工作目录和超时。业务查询由 Agent 单独调用，沙箱没有设备登录凭据 |
| 交付 CSV | 核对行数和内容，再用 `publish_output` 发布 | 命令成功只能说明脚本运行完成。下载入口以发布回执为准 |

选择“本次只读”后，Agent 可以查询目录和统计，不能启动沙箱。可用输入和产物的边界见[沙箱工作流](agent-sandbox.md#工作流与产物桥接)。

## 同一个任务，为什么工具定义要保持稳定

以“把 PiAgent 笔记的标题改成 PiAgent 运行机制”为例。模型先用 `read_doc` 获取当前版本，接着用 `edit_doc` 提交改名，审批后再根据回执回答。三次请求都携带同一份工具定义。只有对话内容在增长。这样也避免了先隐藏编辑工具、读完文章后又改变请求前缀。

[ModelToolCatalog](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/ModelToolCatalog.java) 在发送请求前按名称排列已准入的工具，递归整理参数与输出定义里的对象键。数组保留声明顺序，例如操作分支和枚举选项。发现管理工具后，模型输入会多出对应的定义。任务权限仍然决定可用范围。若用户在等待审批时收紧为只读，下一次请求必须使用收紧后的目录。

验证时分两步。先在相同配置下重启进程，对比同一加载状态的工具指纹，确认哈希表遍历顺序没有改变请求。再用同一模型跑多轮任务，分开观察首次运行和后续运行的未缓存输入。前缀稳定只提供复用条件，能否命中由供应商决定。

## 维护与验证

[提示词资源目录](../../agent/src/main/resources/agent-prompts/README.md) 随 JAR 打包。启动时 `AgentPromptConfiguration` 校验登记的全部模板并缓存纯文本；任务输入、凭据、回执与运行态均按请求动态组装。新增工具时同步维护工具描述与 schema，仅涉及多工具协同选择的规则才进入系统前缀。

优化输入开销时，先看[交付验收](../testing.md)的 `toolDefinitionBytes.normal.byName` 和 `messageContentBytes`，定位重复说明。核对首轮和加载后的工具集合、调用签名及服务端校验，再用同一模型、题库和资料比较实际输入 token、额外请求、工具失败和真实写入结果。算术题能反映固定开销，还要用涉及改动的工具完成任务。

确定性回归走真实 Harness、传输与产品入口，覆盖以下场景：

| 场景 | 核对内容 |
| --- | --- |
| 普通问答与不同能力组合 | 请求仅包含已准入工具及对应指引；相同目录重排后前缀保持确定性一致 |
| 修改文章、沙箱文件或新建 | 对象、版本、编辑协议与工具一致；未开放的沙箱参数同时从说明与 schema 隐藏 |
| 审批、修订冲突与恢复 | 精确候选呈现在审批卡，旧修订冲突保留历史，确认后可核对正式回执 |
| 多源码回执后发生截断 | 残缺调用无副作用，已完成读取可复用，重复查询与再次截断有界停止 |
| 外部材料、偏好与专用角色 | 控制指令与外部数据隔离，写入与外发校验权限，视觉复核附带真实图像证据 |

在仓库根目录执行以下命令进行隔离回归（自建专用 PostgreSQL、Redis、对象存储与确定性模型传输）：

```sh
python3 backend/scripts/test_agent.py --scenario behavior
python3 backend/scripts/test_agent.py --scenario delivery --skip-jdbc
python3 backend/scripts/test_agent.py --scenario memory --skip-jdbc
python3 backend/scripts/test_agent.py --scenario gemini-stream --skip-jdbc
python3 backend/scripts/test_agent.py --scenario conversation --skip-jdbc
```

默认模式使用合成模型。要评估模型是否选对工具、写对内容或增加了请求，按[行为评测指南](agent-behavior.md)运行真实模型并对比同模式基线。
