# DontsApp CLI 与 Agent 工具契约审计

[首页](../../README.md) / [文档中心](../README.md) / Agent 设计

外部助手可以通过 [CLI](../cli.md) 调用 Java API。内置 Agent 的工具由服务端按本轮任务的权限和配置装配。两边都能查找和修改文章，但参数、审批路径和错误处理各自独立。

## 从三个实现取什么

| 来源 | 公开证据 | 在 DontsApp 的取舍 |
| --- | --- | --- |
| Pi | 作者解释早期版本为何只选少量可组合的操作。现行 read 实现限制单页行数和字节并给出续读位置，edit 要求旧文本可唯一定位，并返回变更细节。[作者文章](https://mariozechner.at/posts/2025-11-30-pi-coding-agent/) · [read 源码](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/src/core/tools/read.ts) · [edit 源码](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/src/core/tools/edit.ts) | 给分页指定单位，返回可直接传回的游标。整写、局部编辑以及面向人的差异预览有各自的输入成本与使用场景。 |
| Codex | 工程文章解释模型、工具执行和下一轮输入的循环。公开 patch 处理器解析调用并接入权限和执行结果；服务端协议另外向客户端报告进度和审批。[工程文章](https://openai.com/index/unrolling-the-codex-agent-loop/) · [处理器源码](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/handlers/apply_patch.rs) · [App Server](https://openai.com/index/unlocking-the-codex-harness/) | 模型只要足以决定下一步的结果。服务端保留归属、版本和操作记录，界面沿同一执行记录显示进度。 |
| Claude Code | 产品文档列出 Read、Edit、Write、Bash 等工具。官方仓库的 Bash 校验 hook 示例读取工具名和参数，拒绝时给出可执行的改法。Anthropic 的工程文章建议按任务评测工具、消除歧义并控制返回量。[工具文档](https://code.claude.com/docs/en/tools-reference) · [官方 hook 示例源码](https://github.com/anthropics/claude-code/blob/73c7bd6fae369805f1298a1c590d9ce16a330850/examples/hooks/bash_command_validator_example.py) · [工程文章](https://www.anthropic.com/engineering/writing-tools-for-agents) | 错误要能区分改参数、重新读取、查询结果和安全重试。对 Claude Code 的源码核对限于公开扩展代码；上述文章是 Anthropic 的通用工程经验。 |

## CLI 命令逐项决定

[命令定义](../../apps/cli/src/cli-arguments.ts)同时驱动参数解析和帮助，以下按 71 个入口列出用途。用 `dontskb --help` 找命令组，再用组或子命令的 `--help` 查参数。脚本从标准输出读取 JSON，从标准错误和退出码判断失败。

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
| `changes commit` | 用冻结的计划与预览核对生效修订、哈希和变化清单。无法核验的成功响应按结果未知处理，保留原操作号。 |
| `media prepare` | 媒体资源有专门的校验规则，生成同格式的编辑计划，复用已有提交入口。 |
| `schema edits` | 按需离线查看单项操作及引用组件。字段校验失败时，CLI 返回字段路径与对应的查询命令。 |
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

服务端的[工具枚举](../../backend/agent/src/main/java/com/donts/backend/agent/infrastructure/engine/AgentTool.java)定义当前 24 个工具，收集卡片通过 `capture(action=create)` 创建。每个任务通过 [CapabilityAdmission](../../backend/agent/src/main/java/com/donts/backend/agent/application/capability/CapabilityAdmission.java) 和 [TaskToolCatalog](../../backend/agent/src/main/java/com/donts/backend/agent/application/capability/TaskToolCatalog.java) 确定能使用下面哪些工具。改工具时要同时检查模型看到的参数、调用时的业务校验和恢复时的回执。

### 查询、写作和任务控制

| 工具 | 模型什么时候用 | 如何核实结果 |
| --- | --- | --- |
| `search` | 用关键词从文章、收集和会话引用里找候选对象 | 搜索命中只能帮忙定位，引用前还要读材料 |
| `read_ref` | 按短句柄、文章 ID 或卡片 ID 读材料 | 看材料来源与下一页偏移，沿用冻结的内容 |
| `read_doc` | 读 Markdown、大纲或指定块 | 编辑前取当前修订号和目标块 ID |
| `write_doc` | 生成一篇新文章 | 预览候选内容，按审批和保存回执确认是否新建 |
| `edit_doc` | 局部替换、插入、删除或修改表格 | 按 `baseRevision` 核对原文，示例见[一次改稿](../internal-agent.md#一次改稿经过哪些代码) |
| `tool_search` | [按需加载](../../backend/docs/features/agent-prompts.md#管理工具怎样按需加载)管理工具的参数定义，或查找已授权的外部工具 | 只验证工具已加载，实际操作另查回执 |
| `capture` | 查看、追记、整理卡片或转为文章 | 根据具体动作查卡片和文档回执 |
| `manage_doc` | 操作页面树、标签、历史、附件与回收站 | 区分元数据和正文版本，恢复前先查版本 |
| `manage_blog` | 管理博客发布和单篇分享 | 对外发布和创建分享在 Bypass 下也要人工确认 |
| `workspace` | 查询活动和导航，用 `references_list` 列出本会话最近引用，管理偏好与技能 | 核对具体动作的输入范围，凭据和审批模式不在此工具中 |
| `ask_user` | 需要用户选择方向或补充信息 | 等待回复后再从原调用继续 |
| `delegate_tasks` | 并行读几份资料 | 父任务检查各项状态、材料和截断标记，再汇总 |
| `manage_schedule` | 查看和维护原会话计划 | 核对时区、下次执行时间与设备会话。定时触发时不挂载此工具 |

### 按条件加入的能力

| 工具 | 依赖与返回值 |
| --- | --- |
| `render_diagram` | 需要 E2B 与资产上传能力，返回图表预览和私有资产标识 |
| `read_file`、`write_file`、`edit_file` | 读写沙箱文件。可用图片预览检查绘图结果，文本按页读取 |
| `execute`、`publish_output` | 在沙箱执行脚本并提交产物。检查退出码、产物 ID 和版本 |
| `web_search`、`web_fetch` | 需要 Tavily。先选来源，再提取网页正文并按材料句柄续读 |
| `load_skill` | 任务有可用技能时读取指定技能的 `SKILL.md` 和附带文件清单 |
| `memory` | 启用记忆后，以 `save`、`correct`、`forget`、`list` 或 `recall` 操作个人记忆或找回经历 |
| `mcp_call` | 按已授权范围查询、请求授权或发起操作。外部写入结果未知时先核实回执 |

具体权限、限额与挂起行为见[服务端运行实现](../../backend/docs/agent-runtime.md)。

## 如何验证这些取舍

- 从编译后的 CLI 启动独立进程，检查组和叶子帮助、一次组合 PATCH 的请求体、非法参数的零写入。模拟服务端收完请求即断开，检查追加追记与可幂等创建返回不同的恢复指令，并核对实际请求次数。
- 隔离 Agent 会话先读取文章、提出一次修改并拒绝。另行更新文章修订后发后续消息，让确定性模型通过真实工具搜到旧引用，再逐页打开，最后读当前修订。校验搜索返回的字段、正文连续性、已拒绝提案、最终答复和跨账号隔离。
- 与真实模型比较工具选择收益时，保持任务、模型、权限、预算相同，分别记录成功率、无效工具调用、重复写入和工具结果字节数。以上契约测试可验证参数与数据效果；模型自行选对工具的概率需要另外测量。


编译后的 CLI 进程回归使用 `corepack pnpm --filter @dontskb/cli test:process`。隔离会话、Java 数据层和 Chromium 验收使用 `python3 backend/scripts/test_agent.py --scenario conversation`，模型传输由本机模拟。
