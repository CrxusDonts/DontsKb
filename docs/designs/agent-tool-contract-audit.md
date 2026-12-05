# DontsKb CLI 与 Agent 工具契约审计

[首页](../../README.md) / [文档中心](../README.md) / Agent 设计

审计对象是外部 CLI 的可执行命令和内置助手可注册给模型的工具。逐项与命令解析器、分派分支、AgentScope 注册目录及底层操作核对。表中列出各项契约决定，也记录保留原设计的理由。运行时仍按能力快照筛选工具，第三方 MCP 的动态工具定义由连接端提供。

## 从三个实现取什么

| 来源 | 公开证据 | 在 DontsKb 的取舍 |
| --- | --- | --- |
| Pi | 作者解释早期版本为何只选少量可组合的操作。现行 read 实现限制单页行数和字节并给出续读位置，edit 要求旧文本可唯一定位，并返回变更细节。[作者文章](https://mariozechner.at/posts/2025-11-30-pi-coding-agent/) · [read 源码](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/src/core/tools/read.ts) · [edit 源码](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/src/core/tools/edit.ts) | 给分页指定单位，返回可直接传回的游标。整写、局部编辑以及面向人的差异预览有各自的输入成本与使用场景。 |
| Codex | 工程文章解释模型、工具执行和下一轮输入的循环。公开 patch 处理器解析调用并接入权限和执行结果；服务端协议另外向客户端报告进度和审批。[工程文章](https://openai.com/index/unrolling-the-codex-agent-loop/) · [处理器源码](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/handlers/apply_patch.rs) · [App Server](https://openai.com/index/unlocking-the-codex-harness/) | 模型只要足以决定下一步的结果。服务端保留归属、版本和操作记录，界面沿同一执行记录显示进度。 |
| Claude Code | 产品文档列出 Read、Edit、Write、Bash 等工具。官方仓库的 Bash 校验 hook 示例读取工具名和参数，拒绝时给出可执行的改法。Anthropic 的工程文章建议按任务评测工具、消除歧义并控制返回量。[工具文档](https://code.claude.com/docs/en/tools-reference) · [官方 hook 示例源码](https://github.com/anthropics/claude-code/blob/73c7bd6fae369805f1298a1c590d9ce16a330850/examples/hooks/bash_command_validator_example.py) · [工程文章](https://www.anthropic.com/engineering/writing-tools-for-agents) | 错误要能区分改参数、重新读取、查询结果和安全重试。对 Claude Code 的源码核对限于公开扩展代码；上述文章是 Anthropic 的通用工程经验。 |

## CLI 命令逐项决定

下表覆盖当前的 71 个入口（含 `0.6.0` 新增的 `update` 与 `skills` 命令）。根帮助按组发现命令，组帮助显示各操作，叶子帮助只展示该操作。位置参数、必需选项和选项白名单与帮助共用同一份命令定义。成功从 stdout 读取 JSON；错误从 stderr 读取，进程退出码可用于分支处理。参数错误在发送相关写请求前返回。

| 命令 | 参数、结果与决策 |
| --- | --- |
| `update` | 检查并自更新 CLI 与随包 Skills；`--check` 只读查询当前版本、最新稳定版与发布页，不写入安装目录；实际升级校验 SHA-256、版本号与随包 Skills 后再原子切换。 |
| `skills list` | 离线列出随 CLI 交付的 5 项内置 Skills 名称、用途与路径。 |
| `skills show` | 离线输出指定 Skill 的完整 `SKILL.md` 说明，供外部 Agent 或用户核对。 |
| `skills install` | 通过目录符号链接在 `--agent codex\|claude\|pi` 或 `--dir <path>`（二选一）启用随包 Skills；遇到用户已有同名文件或目录时返回冲突（退出码 6）并保留原内容。 |
| `auth login` | 保留设备授权；无人值守调用可关闭自动打开浏览器。登录结果只含身份和服务地址。 |
| `auth status` | 保留本地已存身份检查，未登录也是有效状态。 |
| `auth logout` | 保留单独的会话撤销动作。 |
| `config use` | 配置名和服务地址共同决定凭据绑定，非法地址在本地拒绝。 |
| `config list` | 只读配置目录，适用于选择已有配置。 |
| `docs list` | 返回文章概览。 |
| `docs tree` | 返回层级，移动前用它确定父级和顺序。 |
| `docs get` | 获取完整原生结构和修订，供需要无损内容的调用者使用。 |
| `docs read` | 有界的正文、提纲或 Markdown 阅读。返回下一页游标；修订变化后重新读取。 |
| `blocks get` | 读取一个已知原生块及编辑依据，避免为局部修改取整篇。 |
| `changes prepare` | 输入操作或计划文件，得到绑定修订的预览与摘要。 |
| `changes preview` | 可在提交前单独核对已准备文件，保持只读。 |
| `changes commit` | 消费原 prepared 文件；未知结果返回原操作号，同一份文件可重试。 |
| `media prepare` | 媒体资源有专门的校验规则，生成同格式的编辑计划，复用已有提交入口。 |
| `schema edits` | 本地读取服务端导出的操作 schema，便于构造合法结构。 |
| `docs save` | 全文替换必须携带基础修订。冲突后重新读取；断线后先核对修订。 |
| `docs create` | 原生输入与 Markdown 文件互斥。创建结果未知时保留原操作号及输入。 |
| `docs move` | 位置与父级是树操作，成功后可由树读取验证。 |
| `docs trash` | 把指定修订移入回收站。与恢复分开，便于表达操作意图。 |
| `docs restore` | 从回收站按修订恢复。 |
| `docs versions` | 分页发现历史修订，游标供下一页使用。 |
| `docs version` | 读取一个确定的历史修订。 |
| `docs restore-version` | 同时需要历史版本与当前基础修订；冲突时重新确认。 |
| `docs checkpoint` | 为当前修订建检查点，结果不明时读取版本列表核对。 |
| `docs attachments` | 列出现有关联，供后续按资源 ID 操作。 |
| `docs attach` | 关联已有资源，与上传字节的生命周期分开。 |
| `docs detach` | 解除指定关联，结果不明可查附件列表。 |
| `docs backlinks` | 返回引用本文的来源。 |
| `docs outbound-links` | 返回本文引用的目标，保留方向明确的名字。 |
| `docs tags` | 读取当前标签集合。 |
| `docs set-tags` | 替换集合用可重复的 tag-id。清空改为显式 clear，省略两者或同时提供均报错。 |
| `docs export` | 导出单篇 Markdown 到新文件，目标已存在时保留原文件。 |
| `docs preview-markdown` | 检查交换文本如何转为原生结构，独立于写入。 |
| `tags list` | 列出文章标签 ID 与名称。 |
| `tags create` | 创建标签，结果不明时先查已有标签。 |
| `tags rename` | 用 ID 定位后改名，名称通过命名参数提供。 |
| `tags delete` | 按精确 ID 删除，单独暴露破坏性操作。 |
| `search` | 查询跨文章与卡片，支持范围、过滤及游标；搜索结果供按对象类型精读。 |
| `captures create` | 支持文字、链接、附件组合，首条追记有明确输入方式。回执丢失可用原内容和同一操作号重试。 |
| `captures list` | 视图、种类和筛选只影响列表，默认有界，续页用返回游标。 |
| `captures get` | 查一张卡片的正文、快照、追记和理解状态，也是写后核对入口。 |
| `captures patch` | 合并原 pin、unpin、archive、unarchive。用显式布尔值设置目标状态；可与标题和基础修订一起在一个 PATCH 中生效。 |
| `captures tag add` | 一次添加一个标签。卡片和标签均用位置参数，取消同义的 name 选项。 |
| `captures tag remove` | 用相同位置参数移除标签。 |
| `captures entry add` | 追加一条追记，正文或正文文件二选一。丢失响应先查卡片，自动重发可能追加两次。 |
| `captures entry update` | 输入具体追记 ID 与正文，保留与追加不同的定位要求。 |
| `captures entry delete` | 按卡片和追记两级身份删除。 |
| `captures trash` | 可恢复地移入回收站，与永久删除分开。 |
| `captures restore` | 恢复已移入回收站的卡片。 |
| `captures delete` | 永久删除需要服务端验证回收站前置状态。 |
| `captures refresh-snapshot` | 发起原始网页重新抓取，接收后可查卡片状态。 |
| `captures re-enrich` | 重新排队理解任务。与重新抓取的数据来源和成本不同。 |
| `captures promote` | 创建正式文章的独立操作。即使调用者省略操作号，也在发送前生成，断线返回该号。 |
| `captures tags` | 查询收集箱标签分布，用于筛选卡片。 |
| `captures stats` | 直接返回视图计数，省去全量翻页。 |
| `assets upload` | 先申请短时票据再上传字节。初次申请若丢失响应，客户端尚未发送文件；取得资源 ID 后可恢复同次上传。 |
| `assets get` | 查询资源元数据与状态，适合上传后核对。 |
| `assets download` | 下载到新文件，以本地路径和字节数交付。 |
| `navigation get` | 读取导航状态。 |
| `navigation favorite` | 显式 true/false 设置目标状态，一个命令覆盖两种值。 |
| `navigation visit` | 记录实际访问事件，与读取导航分离。 |
| `settings get` | 获取当前偏好。 |
| `settings patch` | 只发送指定字段。空更新或不受支持的主题、字体、宽度在本地报错，帮助列举可选值。 |
| `exchange preview` | 对导入文件预检，得到随后确认所需的 digest。 |
| `exchange confirm` | 原文件、digest 和操作号共同标识一次导入。 |
| `exchange operation` | 丢失确认响应时按原操作号查结果。 |
| `exchange export` | 多篇及子树以归档交付；与单篇 Markdown 导出的输入和产物不同。 |

## 内置 Agent 工具逐项决定

以下是 43 个固定名称与 5 个 Tavily 操作。原生文件工具继续由 AgentScope 实现。打开引用仍走原有工作集服务和权限检查；搜索回执只投影用于选择对象和下一步调用的字段。

| 工具 | 职责、边界和处理决定 |
| --- | --- |
| `read_file` | 按路径读沙箱文件，用于查看整写或局部编辑的依据。 |
| `write_file` | 完整内容适合新文件或整写；模型必须给出完整调用参数。 |
| `edit_file` | 针对已有片段修改，减少重发其余内容的成本。 |
| `grep_files` | 以文本模式查内容，可由命中定位文件。 |
| `glob_files` | 已知文件名模式时找路径，不消耗正文上下文。 |
| `list_files` | 目录探索；调用者无需预先提供匹配模式。 |
| `execute` | 执行脚本或命令。timeout 明示为整数秒，省略用 60，上限 180；非法值先回参数错误，执行和写入追踪均未开始。 |
| `load_skill_through_path` | 按已授予路径加载技能说明，按需引入长上下文。 |
| `publish_workspace_output` | 将已生成文件交付，保持与创建私有工作文件分离。 |
| `sync_materials_to_sandbox` | 将已有冻结材料同步到沙箱，让脚本用本地输入生成结果。 |
| `inspect_sandbox_image` | 视觉检查已有图片，调用者可在交付前核实渲染结果。 |
| `search_knowledge` | 搜索活动文章，返回候选摘要；schema 明示关键词长度 1–200。 |
| `read_document` | 冻结文章修订并分页读材料；offset 默认为零，下一次传回 nextOffset。 |
| `read_capture` | 同一分页约定读收集材料，首次也可省略 offset；无效偏移返回可更正的参数错误。 |
| `create_capture_note` | 新建文字卡片，沿现有授权或审批生效，与读取卡片分开。 |
| `search_references` | 从原 open_reference 拆出。按标题、类型筛选当前会话，limit 以条计，返回短句柄、类型、标题及可用的版本和状态；无匹配是成功的空列表。 |
| `open_reference` | 只接受会话句柄与可选分页位置。limit 为 2–12000 个 UTF-16 单元，确保一页能容纳一个完整字符。hasMore 和 nextOffset 指向下一页。无权限、无效句柄、不可用修订有明确结果。 |
| `read_execution_result` | 根据已有执行记录回读结果，用于恢复任务、核对已完成动作。 |
| `list_connection_tools` | 按查询意图发现获准的 MCP 只读工具，仅带回少量匹配 schema。 |
| `query_connection` | 调用已发现的只读操作，保留连接端原生 args 对象。 |
| `list_connection_actions` | 发现可提请执行的外部写入，目录随写权限单独授予。 |
| `prepare_connection_action` | 准备确切的外部操作供确认，结果未知时按已有回执恢复。 |
| `request_mcp_access` | 单独请求授权；批准后的可用范围决定原任务如何继续。 |
| `delegate_tasks` | 提交受父任务权限和预算约束的独立子任务，回收结果；不在父任务复制一套工具。 |
| `manage_schedule` | 在原会话创建、列出或修改单次与五段 cron 定时计划，绑定创建时的设备会话与 IANA 时区；自动触发的任务不能再次创建计划。 |
| `get_document_capabilities` | 按需取得编辑能力契约，使普通阅读免于加载所有结构定义。 |
| `read_document_blocks` | 读取修订、结构与块 ID，为精确的编辑请求提供依据。 |
| `read_block_source` | 回读特定块的可编辑源，有别于整篇的阅读视图。 |
| `prepare_document_create` | 准备新文章，输入新内容或沙箱文件，产生可审查的草稿。 |
| `prepare_document_edit` | 修改已读文章须有修订和操作，两类准备工具共享后续候选处理。 |
| `inspect_document_candidate` | 按候选引用核对详细变更；摘要已足够时可省略。 |
| `revise_document_candidate` | 指定已有候选作完整修正，正式文章保持原修订直到提交。 |
| `discard_document_candidate` | 明确放弃某个候选，与提交的副作用分开。 |
| `apply_document_candidate` | 提交精确候选进入既有审批流程；服务端校验版本和回执。 |
| `prepare_document_artifact` | 准备图表等可嵌入作品，类型、源和渲染校验与文章草稿不同。 |
| `inspect_document_artifact` | 按作品引用检查内容或渲染，适合需要实际查看的任务。 |
| `revise_document_artifact` | 修正指定作品，保留作品版本约束。 |
| `discard_document_artifact` | 放弃具体作品草稿，避免误操作文章候选。 |
| `ask_user` | 将具体业务取舍呈现给用户，按原调用恢复；不负责授权外部写入。 |
| `memory_save` | 从当前用户原话提取有依据的稳定偏好。 |
| `memory_correct` | 带现有偏好身份与修订，根据本轮证据更正。 |
| `memory_forget` | 根据明确要求撤回指定版本，与新建的输入与权限语义分开。 |
| `recall_episodes` | 有界查询以往任务，返回历史证据。工作集引用搜索限定在当前会话内。 |
| `tavily_search` | 用主题查公开来源，输出搜索结果。 |
| `tavily_extract` | 已知 URL 时提取指定页面，输入边界更窄。 |
| `tavily_crawl` | 对站点进行有范围的爬取，成本和返回规模单独控制。 |
| `tavily_research` | 发起长时研究并获得任务标识。 |
| `tavily_research_result` | 用已有标识查研究结果，等待期间无需再次发起研究。 |

## 如何验证这些取舍

- 从编译后的 CLI 启动独立进程，检查组和叶子帮助、一次组合 PATCH 的请求体、非法参数的零写入。模拟服务端收完请求即断开，检查追加追记与可幂等创建返回不同的恢复指令，并核对实际请求次数。
- 隔离 Agent 会话先读取文章、提出一次修改并拒绝。另行更新文章修订后发后续消息，让确定性模型通过真实工具搜到旧引用，再逐页打开，最后读当前修订。校验搜索返回的字段、正文连续性、已拒绝提案、最终答复和跨账号隔离。
- 与真实模型比较工具选择收益时，保持任务、模型、权限、预算相同，分别记录成功率、无效工具调用、重复写入和工具结果字节数。以上契约测试可验证参数与数据效果；模型自行选对工具的概率需要另外测量。


编译后的 CLI 进程回归使用 `corepack pnpm --filter @dontskb/cli test:process`。隔离会话、Java 数据层和 Chromium 验收使用 `python3 backend/scripts/test_agent.py --scenario history`，模型传输由本机模拟。
