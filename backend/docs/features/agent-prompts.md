# Agent 的提示词与工具选择

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明个人 Agent 系统提示词的模块化组装边界、工具指引归属及截断恢复约定。提示词模板资源位于 [agent-prompts/README.md](../../agent/src/main/resources/agent-prompts/README.md)，整体运行边界见 [Agent 运行边界](../agent-runtime.md)。

主助手处理知识问答、文章编辑与受控业务操作。单次模型调用的系统提示词与上下文按来源分层组装：

| 位置 | 回答的问题 | 实现 |
| --- | --- | --- |
| 公共角色 | 用户在咨询、举例还是要求执行？什么才算交付？ | 一份简短角色说明，约束目标、依据、权限、回执与用户沟通 |
| 工具目录与跨工具指引 | 本轮有哪些工具，不同修改应走哪条路径？ | `AgentTool.guidance` 声明跨工具配套指引；`AgentPromptComposer` 校验冻结目录后确定性去重；Harness 装配后再次核验实际注册的工具名 |
| 工具定义与参考资料 | 参数怎么填、特殊格式怎么写？ | 单工具语义放在各自描述与字段 schema 中；文档写作与受控可视化块（思维导图、图表、指标卡、时间线、标签页、draw.io/HTML）规范通过 `load_skill` 按需加载对应技能说明，不常驻系统前缀 |
| 动态上下文 | 已读取哪些原文、目标是什么版本、本轮诉求是什么？ | 历史、材料、用户输入与记忆按来源传入；材料目录说明读取位置；显式技能只传入名称，目录索引与按需激活由 `SkillToolHandler`（`load_skill`）提供并持久化至 `agent_tasks.activated_skills` |
| 当轮反馈 | 为什么需要调整当前策略？ | 输出语言由临时指令约束；结算只在存在明确交付缺口时追加反馈；输出截断通过当前运行的独立恢复状态复用已完成结果 |
| 专用角色 | 派生子任务、收集理解、文章整理、图稿复核等需要返回什么？ | 角色单独装配，指令与用户输入分离；整图替换由产品入口显式触发；视觉复核必须附带对应页面的原生图像 |

这种将简短公共角色与当前可用工具贡献的跨工具指引按目录拼装的分工，参考了 Pi 公开实现（[系统提示组装](https://github.com/earendil-works/pi/blob/5b9dd6c955b9b2d49e2884aa6cdebc44a42b16e2/packages/coding-agent/src/core/system-prompt.ts#L88-L161)、[edit](https://github.com/earendil-works/pi/blob/5b9dd6c955b9b2d49e2884aa6cdebc44a42b16e2/packages/coding-agent/src/core/tools/edit.ts)、[write](https://github.com/earendil-works/pi/blob/5b9dd6c955b9b2d49e2884aa6cdebc44a42b16e2/packages/coding-agent/src/core/tools/write.ts)）。审批、归属校验、预算计量与最终回执全部由 Java 后端产品控制面执行。

## 修改、交付与截断恢复

- 咨询类问题直接回答；仅在对象或授权含糊且确实需要写入时请求澄清。
- 文章新建/重写与局部编辑统一通过无状态 `write_doc` / `edit_doc`（`DocumentAuthoringService`）完成；图表与 HTML 在 E2B 可用时先经 `render_diagram` 离线渲染并视觉自检，再写入正文。
- 沙箱中已读取的可写文件用 `edit_file` 做局部替换；`write_file` 用于新建路径，完整重写可另存新文件；重复结构优先由脚本生成。
- 等待审批提案与正式回执已落库是独立状态（Default 模式下由 `ToolSuspendException("awaiting_approval")` 单跳挂起；Bypass 模式下原子落库并返回正式回执）。独立沙箱文件以 `publish_output` 发布到工作区产物栏为交付，文章与外部业务写入沿各自正式入口完成。
- 模型输出达到上限导致截断时，丢弃该次响应中的全部工具调用，并从首轮目标或最近成功回执检查点恢复，复用已有读取与文件产物：
  - 问答场景压缩重答，多项创作先完成并保存一个可预览单元；
  - 局部编辑先用有界只读查询定位，已有成功回执的稳定查询不整批重复；
  - 恢复后的写入一次推进一项，已保存文件继续局部编辑或复用；
  - 待审批或状态未知的操作先按原操作核实，不重复派发。

## 维护与验证

[提示词资源目录](../../agent/src/main/resources/agent-prompts/README.md) 随 JAR 打包。启动时 `AgentPromptConfiguration` 校验登记的全部模板并缓存纯文本；任务输入、凭据、回执与运行态均按请求动态组装。新增工具时同步维护工具描述与 schema，仅涉及多工具协同选择的规则才进入系统前缀。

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
python3 backend/scripts/test_agent.py --scenario rich-content
python3 backend/scripts/test_agent.py --scenario gemini-stream --skip-jdbc
python3 backend/scripts/test_agent.py --scenario history --skip-jdbc
```

真实模型评估需固定模型版本、工具集合、材料来源、任务预算与请求入口，分别记录静态字符数、工具数量、模型 token 计量、首次工具选择与最终回执。
