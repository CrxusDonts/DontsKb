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

## 修改、交付与截断恢复

- 咨询类问题直接回答；仅在对象或授权含糊且确实需要写入时请求澄清。
- 文章新建/重写与局部编辑统一通过无状态 `write_doc` / `edit_doc`（`DocumentAuthoringService`）完成；图表与 HTML 在 E2B 可用时先经 `render_diagram` 离线渲染并视觉自检，再写入正文。
- `read_doc` 按视图校验输入。默认读取 Markdown，`outline` 可以带父块和分页大小，`block` 必须指定目标块。参数不合法时不会读取文章。指定块不存在时不登记已读版本或引用。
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

## 同一个任务，为什么工具定义要保持稳定

以“把 PiAgent 笔记的标题改成 PiAgent 运行机制”为例。模型先用 `read_doc` 获取当前版本，接着用 `edit_doc` 提交改名，审批后再根据回执回答。三次请求都携带同一份工具定义。只有对话内容在增长。这样也避免了先隐藏编辑工具、读完文章后又改变请求前缀。

[ModelToolCatalog](../../agent/src/main/java/com/donts/backend/agent/infrastructure/engine/ModelToolCatalog.java) 在发送请求前按名称排列已准入的工具，递归整理参数与输出定义里的对象键。数组保留声明顺序，例如操作分支和枚举选项。模型能否看到或执行某个工具，仍由任务权限决定。若用户在等待审批时收紧为只读，下一次请求必须使用收紧后的目录。

验证时分两步。先在相同配置下重启进程，对比工具指纹，确认哈希表遍历顺序没有改变请求。再用同一模型跑多轮任务，分开观察首次运行和后续运行的未缓存输入。前缀稳定只提供复用条件，能否命中由供应商决定。

## 维护与验证

[提示词资源目录](../../agent/src/main/resources/agent-prompts/README.md) 随 JAR 打包。启动时 `AgentPromptConfiguration` 校验登记的全部模板并缓存纯文本；任务输入、凭据、回执与运行态均按请求动态组装。新增工具时同步维护工具描述与 schema，仅涉及多工具协同选择的规则才进入系统前缀。

优化输入开销时，先看[交付验收](../testing.md)的 `toolDefinitionBytes.normal.byName` 和 `messageContentBytes`，定位重复说明。保留工具集合、调用签名和服务端校验，再用同一模型、题库和资料比较实际输入 token、额外请求、工具失败和真实写入结果。算术题能反映固定开销，还要用涉及改动的工具完成任务。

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
python3 backend/scripts/test_agent.py --scenario history --skip-jdbc
```

默认模式使用合成模型。要评估模型是否选对工具、写对内容或增加了请求，按[行为评测指南](agent-behavior.md)运行真实模型并对比同模式基线。
