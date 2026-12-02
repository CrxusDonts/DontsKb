# Agent 对话中的执行过程

用户打开一个做了 27 次工具调用的任务时，首先要知道任务走到哪里、有没有结果，以及是否轮到自己处理。文件名、命令和每次调用的输入输出，在需要追查时才有用。

## 会话内的执行过程

- 正在运行的任务展示当前步骤。已经完成的任务默认收起，展开即可逐步阅读当前页。相同工具的多次调用各自保留状态、顺序和详情。
- 普通步骤沿纵向轨道排列。连续工具调用使用 Cuelark 单行工具卡，依次显示类别图标、等宽工具名、已有耗时、状态图标和展开箭头。参数与结果只在展开后显示，失败调用默认展开。翻阅调用记录与重新执行、同意审批分别操作。
- 模型返回的公开思考摘要在独立区域流式展示，结束后收起，仍可重开。只有服务端提供相应数据时才显示摘要与耗时。
- 较早的执行记录使用游标分页。读取失败时保留已读步骤并提供重试。确认、回答和恢复入口仍在原会话。

Web 采用 Cuelark 的执行轨道、模型摘要与工具调用组件。Flutter 以原生控件实现这些交互。[Chain of Thought](https://ui.cuelark.com/components/chain-of-thought) · [Reasoning](https://ui.cuelark.com/components/reasoning) · [Tool](https://ui.cuelark.com/components/tool)

## 早期方案的参考

| 产品与证据 | 能确认的交互 | 取用于 DontsKb |
| --- | --- | --- |
| Codex 桌面。核对本机桌面发行包 26.1120.50957 的会话组件与本地化文案，并查阅 [OpenAI 的桌面应用介绍](https://openai.com/index/introducing-the-codex-app/)。 | 客户端有按用时汇总工作的标题，以及读文件、运行命令的集合文案和单独的审批状态。官方介绍展示在会话内审阅变更和按需进入编辑器。此次没有操作一条 Codex 任务来重现异常。 | 完成态用可信的任务状态和耗时，用户仍可以直达明细。 |
| Cursor。查阅 [Compact chats](https://cursor.com/changelog/3-4) 与 [IDE 发布说明](https://prod.cursor.com/docs/release-notes/ide)。 | 官方把简洁结果、关键中间步骤和接近完整的记录分为三档。折叠的子 Agent 卡也能露出待批准操作。发布说明确认长会话滚动经过优化，未说明具体锚定算法。 | 在同一任务里渐进展开，审批和恢复留在主对话。 |
| Google Antigravity。查阅 [桌面界面布局对照](https://antigravity.google/docs/settings) 和 [功能概览](https://antigravity.google/docs/features)。 | 知识工作布局在运行时显示一行进度，回答完成后让位给正文与产物。工程布局保留可展开的工具组和终端视图，两个布局的权限提示详细程度不同。 | 写作场景采用单行进度和独立的日志阅读区域；结束后保留便于回看的轻量入口。 |

早期设计稿展示了运行、审批、失败以及记录分页的状态。稿中「完成后按类别统计」的交互已由会话内逐次调用取代。[历史设计稿](https://stitch.google.com/projects/5249980001831019780?node-id=bae297aa66264d86a448b0e1500e7cc3)
