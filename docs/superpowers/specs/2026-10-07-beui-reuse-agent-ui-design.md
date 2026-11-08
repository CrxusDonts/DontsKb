# BeUI 复用与 Agent 对话界面重写设计

日期：2026-10-07。状态：设计提案，待审阅；本轮仅交付设计文档与交互预览，未接入产品、修改依赖或提交代码。

## 1. 目标与现有约束

用户要求两件事：尽量复用 BeUI 现成组件；充分使用 BeUI Agent 组件，完整重写助手对话界面。沿用 BeUI，不引入 HeroUI、Pro 或 MCP。

“完整重写”覆盖消息布局、输入区、滚动、执行过程、任务、引用、修改审批与历史界面。继续消费已有 Agent API、会话 hook、Pi 运行、持久任务、引用校验、Tiptap 预览及修改确认协议。重写后应删除对应旧渲染与竞争样式，避免保留两套界面状态。

依据当前 [产品共识](../../product.md)、[公共组件规则](../../components.md)、[Agent 运行契约](../../agent-runtime.md)与源码：

- 文档是主空间；助手服务于阅读、整理和写作。保留浏览/编辑语义、阅读位置与未保存草稿保护。
- 内容优先、状态诚实。回复结束、运行停止、任务完成、修改待确认、正式应用各自有真实来源。
- 当前 `agent-panel.tsx` 约 1,169 行、对应 CSS 约 778 行，混合布局、消息、滚动、输入、任务和修改操作；界面职责需要拆开。
- 现有公共 UI 已有 BeUI 来源与适配，但 Tooltip 主要提供表面，Combobox 共享 Select 机制，Toast 生命周期由 Web 持有；不能把这些统称为“原版组件已完整接入”。
- 工作树有并行架构修改，包含 `use-agent-conversation.ts` 和 Agent 文档。本设计以当前契约为准；后续实现需重新核实这些变化并保留它们。

设计检索使用用户指定的 ui-ux-pro-max：`personal knowledge writing workspace AI assistant content first minimal calm accessible --design-system`，补充 `chat streaming scroll focus keyboard accessibility loading --domain ux`。采纳内容层级、可见焦点、键盘可达和 reduced-motion；保留项目 Pure 配色与系统中文字体。检索中的营销 CTA、紫粉配色、纸张纹理和模拟打字不适用于本产品。

## 2. 方案选择

| 方案 | 成本与效果 | 结论 |
| --- | --- | --- |
| 在原 Agent 面板上换外观 | 改动小，但混合职责、重复滚动和输入逻辑继续存在 | 不选 |
| 直接复制完整 Chat App 示例 | 起步快，但示例会话、模型、演示计时和布局不符合知识工作区 | 不选 |
| 使用 BeUI 组件源码，增加薄适配层，再组合业务视图 | 复用消息/输入/滚动/状态交互；正式知识操作继续使用项目契约 | 推荐 |

BeUI 的复用需要实际采用对应组件源码与行为，在公共包保留来源记录、MIT 许可和获取摘要。只参考样式再重写交互，不计入完成。

## 3. 通用组件复用

第一批顺序保持 **Tooltip → 普通 Toast → Combobox → 右键菜单**。公共入口稳定，业务生命周期留在 feature。

| 对象 | 上游组件 | 接入位置与复用内容 | 必须保留/补齐 |
| --- | --- | --- | --- |
| Tooltip | [Tooltip](https://beui.dev/components/motion/tooltip) | 公共 tooltip；页面树长标题、工具栏、助手图标入口。复用 hover/focus、延迟、关联描述和浮层 | 树行截断判定由业务提供；不能添加破坏树 DOM 的 wrapper；碰撞定位、Escape、disabled 入口策略 |
| 普通 Toast | [Animated Toast Stack](https://beui.dev/components/motion/animated-toast-stack) | `notifications.tsx` 使用受控栈，统一成功、信息和错误反馈 | topic 替换、错误持久化、显式关闭、读屏播报；撤销回执继续独立持有，不能被栈上限挤掉 |
| Combobox / PagePicker | [Combobox](https://beui.dev/components/motion/combobox) | 模型、代码语言、标签、搜索筛选、页面目标；复用搜索列表、键盘和选项呈现 | string value/原生表单值、disabled、异步候选、未知当前值、空状态、完整页面路径、IME、dialog 内 portal |
| 页面树右键菜单 | [Animated Context Menu](https://beui.dev/components/motion/context-menu) | 复用右键锚点、可用项导航、关闭与焦点行为，连接现有树命令 | Shift+F10/ContextMenu、触摸显式“更多”、边缘碰撞、编辑书签、草稿离开保护；不得截断 Headless Tree/dnd-kit 的事件协议 |

第一批后，按具体重复逻辑再迁移 Popover、Collapsible、InlineNotice。已有 Button、Input、Select、Checkbox、Switch 等继续使用公共入口，保留必要原生适配。编辑器 slash 命令、拖动、媒体画布与 Tiptap 文档差异属于专用协议，不能直接换成通用演示。

统一交互要求：Escape 只关闭最内层；关闭后返回持久入口；composition 期间不执行确认/导航命令；新增浮层不盖住输入光标；触摸入口至少 44px。Tooltip 不能作为唯一标签，危险操作不用仅图标表示。

## 4. Agent 信息架构

### 4.1 右侧对话

从上到下为：

1. **标题栏**：助手、当前对话标题；历史、新对话、展开、关闭。运行中切换/关闭沿用现有策略，不自动取消任务。
2. **任务摘要**：有持久任务时显示目标与真实状态；点击展开 Todo List。普通问答没有这块。
3. **唯一消息滚动区**：用户消息 → 执行摘要 → 回答 → 引用 → 待确认修改卡。回答不套多层卡片；用户消息用轻量气泡。
4. **输入区**：已选择的页面/选区/图片上下文、自动增高输入框、添加上下文、模型选择、发送/停止。保留草稿；上下文显式可移除。

面板默认目标宽度 420px，允许现有尺寸策略在 380–480px 间适配。文档区仍需足够阅读宽度；容纳不下时采用现有扩展/覆盖方式。任务摘要最多占两行，计划详情在消息区域展开，不能持续挤压输入区。参考来源和运行详情默认折叠，错误与待确认修改保持可见。

### 4.2 修改审阅

对话内 Approval Card 显示：目标页面、变更摘要、待确认/核验中/已应用状态、查看修改。正式应用入口放在展开后的审阅区，先看结果再确认。

展开视图以约 360px 对话区 + 可伸缩结果预览区组成；不额外常驻第二条历史侧栏。预览区顶部显示目标页面、基线版本与变更概述，中间使用已有 Tiptap 结果/变更视图，底部提供“暂不应用”“应用修改”。

窄屏改为单区审阅页，通过“返回对话”返回；焦点与草稿保持。文本多时操作栏独立可达，不用固定高度截断长文。存在未保存草稿、版本冲突、媒体未就绪等阻塞时，具体原因在操作旁显示，并遵循已有 application policy。

“正在核验结果”期间保留卡片，不能误报失败、再次提交或换一个 decision ID 绕过核验。正式应用只有服务器回执可证明。任务只有自身验收完成才显示“任务完成”。

沿用架构整改后的审批身份：已有 `decisionOperationId` 优先，未持久化时由原 hook 根据不可变提案/digest/动作稳定派生；公共 Approval Card 不创建操作身份。草稿阻塞涵盖所有受影响页面与独立编辑 session，不能只检查当前输入区。

### 4.3 历史和空态

历史从标题栏打开，使用现有对话搜索、分页、删除与恢复规则；窄面板内替换消息区域，顶部“返回对话”。选择历史后恢复该会话的任务与滚动位置，不把当前草稿送往另一会话。

空态只显示“想从哪里开始？”和两三个贴近当前工作的提示，例如“总结当前页面”“找出相关资料”。点击提示填入草稿，显式发送；不得悄悄附带当前页面。模型未配置时显示设置入口，输入草稿仍保留。

## 5. BeUI Agent 组件映射

以下均为拟接入，尚未计为产品中已使用。官方 [Agent 目录](https://beui.dev/components/agents)提供这些独立组件；选择匹配实际能力的组件，不按数量硬塞。

| BeUI 组件 | 新界面用途 | 适配边界 |
| --- | --- | --- |
| [Message](https://beui.dev/components/agents/message) + [Message Bubble](https://beui.dev/components/agents/message-bubble) | 用户/助手消息、元数据、轻气泡 | 使用真实消息 ID/turn ID；历史加载不重复入场；图标沿用 Phosphor |
| [Message Scroller](https://beui.dev/components/agents/message-scroller) | 阅读感知滚动、回到底部 | 唯一滚动控制者；补齐历史前插锚点、会话切换、展开返回、引用展开、长内容与 reduced-motion |
| [Prompt Input](https://beui.dev/components/agents/prompt-input) | 草稿、自动高度、模型、上下文动作、发送/停止 | 受控真实草稿；上游已有 `nativeEvent.isComposing`，仍需本项目 compositionRef、触屏 Enter 换行、DOM ref/原生事件、16000 字符与附件限制 |
| [Streaming Response](https://beui.dev/components/agents/streaming-response) | 回答区域、结束后的复制等动作 | 渲染真实增量；无增量时显示等待，不能补模拟打字；复制动作依据回答状态，而非任务写入状态 |
| [Citations](https://beui.dev/components/agents/citations) | 行内引用标记、折叠来源列表 | 内部页面/块跳转、版本核验、旧版本提示和 abort 生命周期使用现有逻辑 |
| [Agent Activity](https://beui.dev/components/agents/agent-activity) | 可展开的执行过程 | 仅展示 API 公开事件，如检索/读取/生成变更；不暴露隐藏思维链 |
| [Agent Loading States](https://beui.dev/components/agents/agent-loading-states) | 准备、发送、等待、正在回复 | 使用真实阶段文案；不使用轮播“思考过程”或伪进度 |
| [Todo List](https://beui.dev/components/agents/todo-list) | 持久任务计划与完成计数 | 补齐 blocked/waiting 状态；上游缺省进度不能当作业务百分比；零步骤不显示虚构分母 |
| [Tool Result](https://beui.dev/components/agents/tool-result) | 检索/读取/工具执行的结果摘要与详情 | running/success/error/cancelled 明确映射；重试仅在实际支持时出现；内部错误/凭据按现有脱敏规则 |
| [Approval Card](https://beui.dev/components/agents/approval-card) | 提案摘要、审阅与确认结果 | 受控决策，保留不可变 proposal、基线、decision operation 和回执；未支持的多选问答不加 |
| [Code Block](https://beui.dev/components/agents/code-block) | 回答中确实出现的代码 | 安全 Markdown、按需高亮与复制；普通中文回答不引入重型高亮包到默认路径 |

File Diff 的代码行语义不适合 Tiptap 块修改，保留现有文档差异算法，可复用折叠表面。Tool Approval 的“永久允许”缺少当前知识写入授权语义，不放进页面审批。Voice Orb、Image Generation 没有本次产品能力，不展示入口。AI Sidebar / Chat App 用作组合参考，历史继续使用项目会话数据，避免复制演示运行时。

## 6. 状态与行为

| 实际状态 | 用户看见 | 可以做什么 |
| --- | --- | --- |
| 空对话 | 工作提示、输入区 | 选择上下文、写草稿、发送 |
| preparing / sending | “正在准备”/“正在发送” | 按实际支持显示停止，避免重复提交 |
| waiting | “已发送，等待回复” | 保留输入内容与服务器事实；不显示伪 token |
| 真实输出增量 | 正文连续更新，标记“生成中”，尚未核对 | 停止；上翻后不抢滚动，显示“回到最新” |
| 最终回答核对 / 要求补齐 | “正在核对回答”/“正在补齐”；补齐轮替换临时正文 | 保留阅读位置，不把临时回答当最终交付 |
| 回复结束，任务仍 active | 回答可复制；任务仍显示处理中 | 继续对话或查看任务，不标整个任务完成 |
| waiting_input / blocked | “需要补充”/“需要处理”及原因 | 补充草稿或使用已支持的继续处理 |
| waiting_confirmation | “待确认 · 尚未修改文档” | 查看完整结果，按现有策略确认/拒绝 |
| 修改决策/结果核验中 | “正在核验修改结果” | 保留审阅内容，禁用重复决策 |
| applied receipt | “修改已应用”与目标入口 | 打开页面；是否任务完成另取 Task 状态 |
| cancelled / stopped | “已停止”，保留已返回内容 | 后续对话/允许的恢复，不自动重发 |
| 请求失败 / 连接恢复 | 具体阶段、可恢复说明 | 根据现有序列与 snapshot 恢复，不把断流等同任务失败 |

输入区保留当前行为：精确指针键盘 Enter 发送、Shift+Enter 换行；触屏 Enter 换行；IME composition 不发送。切换模型保留未知当前模型和草稿；图片入口由实际模型能力决定。发送后清空时机、附件上传与失败恢复使用原 hook 的真实确认边界。

2026-10-07 补充确认：真实流式输出属于本次实施范围。Pi 已有增量能力，需接通当前适配器到持久化事件、SSE、快照恢复与 BeUI 呈现的链路。生成中内容可提前展示；正式回答仍须通过现有最终检查，任务完成与提案应用仍各取权威结果。工具后的新生成、补齐和恢复不拼接旧候选正文；停止/失败保留可读部分并标记未完成。无实际增量时显示真实等待，不模拟打字。

收尾衔接：任务“继续”使用服务器 `Task.runId`，旧分页 Run 不改变当前目标；应用中断后由用户创建新 Run，不增加自动接管。正文和回答阶段一起按权威快照恢复，过期快照不得覆盖已收到的更新，历史部分正文只进入所属轮次。已移除的 checkpoint store 不重新引入；实现约束及受影响任务见[总计划衔接表](../plans/2026-10-07-beui-reuse-agent-ui.md#与架构整改收尾的衔接2026-10-07)。

返回最新按钮只在读者离开底部时出现。历史前插、引用与工具详情展开不得跳阅读位置。读屏仅播报阶段切换和最终结果，避免逐 token 宣读整个文本。所有仅图标按钮有中文可访问名称，引用与审批可完全用键盘操作。

## 7. 视觉与响应式

沿用 `packages/ui/src/tokens.css`：冷灰画布、白色内容、蓝灰强调、浅分隔；暗色使用已有语义变量。UI 13–14px，回答 14–16px，正文预览沿用文档字号/字体偏好。卡片 12px、输入区 16px 圆角；消息间距比卡片内间距大，形成清楚阅读顺序。普通对话无厚阴影，阴影仅用于浮层。

| 容器 | 布局 |
| --- | --- |
| 足够宽的文档工作区 | 文档 + 右侧助手；消息、来源与输入都在同一面板 |
| 展开助手且容器 ≥ 900px | 对话/审阅双区；非审阅时回答居中，历史临时打开 |
| 窄屏/手机 | 单列助手；审阅与历史临时替换主区域；输入不被键盘遮挡 |
| 200% 字体 / 短视口 | 标题、上下文和操作可换行；消息区滚动；输入和审批操作仍可达 |

保留现有外壳的开关与返回逻辑，不添加新路由。新消息仅小幅淡入/位移，140–200ms；历史消息、回答更新与审批结果不反复弹跳；reduced-motion 取消位移及平滑跟随。状态除颜色外均有文字或图标。高频常用控件不使用 magnetic、波纹、blur 或逐字动画。

## 8. 实现职责与删除边界

拟采用以下边界，命名可在实现计划细化：

- `packages/ui/src/beui/agents/`：经过审核的上游源码，依赖当前 Motion/React/语义 tokens；不依赖 Web feature、API 或数据库。
- `@dontskb/ui/agent-*`：消息、滚动、输入、活动、引用、任务、审批等公共导出与薄适配。保持现有 UI 子路径风格；公共入口不输出 DTO。
- `AgentChatShell`：右侧/展开/窄屏布局与焦点生命周期。
- `AgentConversation` / `AgentTurn`：真实 turn 到 BeUI 消息/回答/来源/活动的组合。
- `AgentComposer`：受控草稿、上下文动作、模型选择，调用原 hook。
- `AgentTaskSummary`：持久任务与 Todo List 的呈现适配。
- `AgentProposalCard` / `AgentProposalReview`：审批表面、现有预览与应用策略的组合。
- `AgentHistoryView`：原会话目录行为，用公共字段和菜单呈现。
- `agent-view-model`：从公开 snapshot/event 映射显示状态，不创建另一套服务端状态或模型循环。

当前 assistant-ui 的布局、输入和 Thread viewport 退出这些职责，不能与 BeUI 同时控制滚动/发送。安全 Markdown 可先经独立 `AgentMarkdown` 接口保留现有解析能力；实施前核实 assistant-ui Markdown 的上下文依赖，必要时在同一迁移中替换渲染器。运行时 provider 仅在仍有实际消费者时保留，不为保留旧依赖而保留第二套会话 store。

保留的业务模块：`use-agent-conversation`、stream 序列恢复、application policy、引用版本校验、inline diff、变更目标和 Tiptap 预览。现有大 panel 中的业务控制迁入明确 controller/feature hook，不能删除后在 UI 组件重建简化版本。

完成实现时删除已替换的 panel 渲染、手写 composer/滚动分支、重复消息/任务/工具表面与旧专用外观 CSS；保留必要的几何、文档预览和引擎 CSS。同步 `docs/components.md` 与来源记录中 assistant-ui 的例外描述，但本设计轮不修改这些并行文件。

## 9. 后续实施顺序与验收

设计确认后编写实施计划，以每步可运行、业务契约不降级为准：

1. 通用 Tooltip/普通 Toast/Combobox/右键菜单分别接入、验证后推进；撤销回执独立。
   Agent 界面接入前，完成 [Agent 子计划 T0](../plans/2026-10-07-beui-agent-ui.md) 的真实流式链路、核对/补齐语义和快照恢复。
2. 接入 Agent 公共组件和单滚动/输入契约，搭起真实消息与空态。
3. 接入活动、任务、引用、历史与流状态。
4. 接入审批、结果核验和 Tiptap 审阅，替换旧 UI 与样式。
5. 同步契约/来源文档，完成必要回归与真实浏览器证据。

验收必须包括：

- 当前未保存文档、上下文/附件、模型能力和 composition 行为不退化；物理中文输入法需单独实际验收，自动化不能代替。
- 嵌套 dialog 中 Combobox、页面树右键、键盘打开/关闭、焦点返回；tooltip 不破坏树事件。
- 执行结束前展示真实增量；核对/补齐替换不重复正文，未核对内容不计最终交付；停止、失败、断流/进程恢复、历史前插、会话切换、上翻后不跟随、返回最新。
- 任务 blocked/waiting/completed、零步骤、引用旧版本、审阅长文、版本冲突、未保存草稿阻塞、重复确认/结果核验、已应用回执。
- 320/375/768/1024/1440/1920px、暗色、reduced-motion、200% 字体、短视口；必要控件对比度、滚动区域和屏幕阅读标签。
- 普通通知、持久错误与撤销通知并存，undo 不因通知量丢失。
- 使用仓库 `corepack pnpm` 执行受影响 UI/Agent 单测、必要类型检查与对应隔离 E2E；无需数据库结构变更或生产操作。

本轮 HTML 只用于评审信息架构、状态和响应式布局，未执行 BeUI React 源码。预览中的状态切换和“应用”是明确标记的示例，不连接 API、不写知识库、不构成组件接入或中文输入法验收。

## 10. 本轮交付与验证

- [交互预览](http://127.0.0.1:43827/)：Agent / 通用组件两个范围；桌面、手机、浅深色；七种状态，包括“已应用但等待验收”与独立的“任务完成”。本地预览服务仅提供样稿目录。
- HTML 文件（历史本地路径：`/Users/donts/.codex/visualizations/2026/10/07/01a11560-2e1d-7a52-b864-bde1d140b39a/beui-agent-design/index.html`）及同目录截图可离线查看。
- 本轮 Chromium 样稿检查覆盖 320/375/768/1024/1440/1920px × 七种状态，无页面横向溢出，输入区在容器内；另验证审阅切换/核验禁用、历史搜索与焦点返回、候选键盘选择、右键菜单导航/焦点、普通通知替换与独立撤销。375px 根字号 200% 与 reduced-motion 检查仅针对样稿。
- 验证记录（历史本地路径：`/Users/donts/.codex/visualizations/2026/10/07/01a11560-2e1d-7a52-b864-bde1d140b39a/beui-agent-design/verification.json`）。未运行产品 BeUI 组件或业务测试，未进行物理中文输入法、WebKit 或实际模型流验收。

实施记录：已在架构整改合并 `970f75a0` 后开始，当前状态与限制见[Agent 验收](../reports/2026-10-07-beui-agent-ui-acceptance.md)。Pi 事件规范化、observer 拥塞恢复、结构/正文独立水位及 controller 持久阅读位置是执行时核实后的必要适配。
