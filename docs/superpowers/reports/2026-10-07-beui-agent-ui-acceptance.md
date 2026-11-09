# BeUI Agent 重写验收

日期：2026-10-07。基线：架构整改已合并到本地 main 的 `970f75a0`。本轮位于 `codex/beui-agent-ui`，只交付工作树差异，没有提交、推送、合并或部署。

## 实现结果

通用组件见 [单独验收](2026-10-07-beui-common-components-acceptance.md)。AgentPanel 已成为 controller + shell 的组合入口，移除 assistant-ui 及其 Markdown 上下文、旧消息/输入/滚动和重复任务呈现。会话、草稿、上传、审批与运行仍使用原 session/hook、公开 API 和鉴权客户端。

| BeUI 来源 | 当前使用 | 必要适配与保留职责 |
| --- | --- | --- |
| Message / Message Bubble | 用户消息、助手稳定行 | 真实 Run 映射；临时回答与正式回答保持同一行 |
| Message Scroller | 唯一会话滚动区 | 历史前插锚点、底部跟随、每会话位置；controller 的位置 map 跨关闭重开保留 |
| Prompt Input | 唯一 composer | 原生 textarea/ref/IME、草稿、上下文、附件、真实模型、独立停止 |
| Streaming Response | 回答正文与正式复制 | 阶段来自服务器；不逐 token 播报，不模拟打字或显示隐藏推理 |
| Thinking Shimmer | 真实阶段标签 | 提取静态表面，不保留演示 shimmer/推理语句 |
| Agent Activity / Tool Result | 默认折叠的执行过程 | 既有 executionSteps 去重；真实工具状态；工程详情另行折叠 |
| Todo List | 任务计划 | Task 状态独立、blocked 不计完成、无模拟百分比、零步骤不伪造总数 |
| Citations | 来源列表 | 原引用版本、block ID 与同源导航保持权威；无远程 favicon |
| Approval Card | 提案卡和审阅确认 | 受控表面；原差异/预览、媒体就绪、完整草稿检查与决策身份保留 |
| Code Block / Agent Code | 围栏代码、工具纯文本 | 默认安全文本；Web 按需加载专用 lowlight renderer；公共 UI 无 Shiki |

来源、许可和逐组件 SHA-256 在 provenance（`packages/ui/src/beui/provenance.json`，旧目录已移除，历史内容见 Git）及 README（`packages/ui/src/beui/README.md`，旧目录已移除，历史内容见 Git）。15 个本日来源条目按各自 registry 响应校验；registry 的同名 transitive 文件可能有不同版本，不能用扁平覆盖目录冒充每个来源。Voice Orb、Image Generation、Tool Approval、演示问答/模型/导航状态没有计为接入。

界面采用标题、两行任务摘要、单一消息区和输入区。详细任务计划进入消息区域，来源和过程默认折叠。审阅初次呈现最终结果；“暂不应用”返回对话并保留提案，“拒绝建议”调用原拒绝动作。≥900px 容器可展开双区，窄容器单区返回。历史业务继续使用原搜索、分页、重命名、归档/恢复和删除保护。

## 真实流式协议

Pi 在模型结束之前发布正文增量。`text_delta` 追加，`text_replace` 恢复或替换候选，`response_phase` 表示 generating/checking/repairing。Pi 1.0.4 会把快速增量规范化为 block/message，并在 observer 积压超过 100 个 committed frames 时用最新 snapshot 替换未投递批次，适配器据此恢复 text blocks 和本请求的候选。

`onYield/checkResult` 及 Task 验收继续约束正式回答；只有核对后发布 `assistant_message`。停止/失败保留未完成文本，临时内容不会被当作已交付回答。snapshot 与分页投影包含 live/phase/sequence；Task.runId 是现有存储身份的公开可选字段，继续目标严格按它查找。

HTTP 结构快照使用结构水位；正文/阶段和 SSE 重连游标使用事件水位。传输期间已有更晚 token 的快照仍能引入 Run/Message 元数据，保留更新的正文和阶段。历史分页不改 SSE 游标、不覆盖当前运行，选择版本防止串会话。

## 验证证据

所有记录来自本轮直接执行，未把历史结果或缓存当重跑。单测/浏览器不复用日常数据库；认证浏览器 trace/HAR 关闭。

| 范围 | 当前结果 | 记录 |
| --- | --- | --- |
| API Pi / AgentService | 82 项通过，其中 Pi 22 项 | `/private/tmp/beui-api-final.log` |
| API Drizzle Store 单测 | 7 项通过 | `/private/tmp/beui-store-final.log` |
| PostgreSQL Agent Store 集成 | 16 项通过 | `/private/tmp/beui-db-validation.log` |
| Web 受影响批次 | 248 项通过，50 文件 | `/private/tmp/beui-web-final.log` |
| 复制/空值候选最终定向 | 6 项通过，其中复制失败 2 项；安全 Markdown 另 1 项通过 | `/private/tmp/beui-final-edges.log`、`beui-copy-final.log` |
| 组件/Agent/审阅/侧栏完整夹具矩阵 | 初轮 108 通过、2 个模型宽度断言失败；修正阈值后两种浏览器 4 项通过 | `/private/tmp/beui-browser-final.log`、`beui-browser-model-final.log` |
| 最终 Agent / 审阅定向复跑 | 40 项通过 | `/private/tmp/beui-agent-final-recheck.log` |
| 触屏模式短视口 | 2 项通过 | `/private/tmp/beui-touch-final.log` |
| Agent 真正主题/对比度/流式布局 | 12 项通过，检查实际 tokens 与消息标签 4.5:1 | `/private/tmp/beui-theme-final.log` |
| 共享控件最终复跑 | 14 项通过 | `/private/tmp/beui-common-delivery.log` |
| 真实后端长文/选区/保存 | Chromium 6、WebKit 6，通过 | `/private/tmp/beui-fullstack-tests.log` |
| 扩展 | 单测 33、产物 2，通过；当前构建通过 | `/private/tmp/beui-extension-*.log` |

112 个不同内存夹具场景已通过矩阵及修复后的定向复跑；另外 12 个全栈用例通过。不能把多个批次的重叠执行相加成不同场景数。320–1920px、200% 字体、暗色、reduced-motion、375×480 短视口、嵌套焦点、真实 SSE 替换/恢复、阅读锚点与触屏 Enter 换行均有断言。

Pi 受控 provider 在结束前暂停，证明真实生成片段已转发；慢 emit 用 105 个逐一观察到持久化的 partial 触发真实 observer overflow，恢复后取消仍保留完整文本，未发布正式回答。浏览器夹具导入真实 AgentPanel/session/auth transport，仅替换外部 API/SSE IO，不以静态组件样稿验收真实行为。

集成测试使用新建数据库 `dontskb_beui_agent_20261007_1941`，全栈使用新建 `dontskb_beui_fullstack_20261007_2010`、独立本地附件目录及本任务 API/Vite（3196/5197）。各次退出均只删除自己新建的数据库、目录及服务；最终全栈通过并清理。测试账号凭据和密钥只在进程内临时生成，没有写入 .env/报告或打印。单独内存夹具 Vite 5196 可供本轮审阅。

全栈检查暴露旧脚本的两个基线问题，均只修测试：空工作区出现两个创建入口时改定位持续导航；正文样本使用当前公开内容格式版本并包含规范 textAlign 属性。保留原选区、原生剪贴板、undo/redo、block ID、正文和服务器保存断言。

API/UI 类型检查、Web 类型与当前构建、扩展类型/构建、TypeScript 弃用扫描通过。构建仍报告既有大 chunk 提示；本轮未展开无关性能重构。围栏代码专用 renderer 是 lazy chunk，原编辑器的 lowlight 依赖仍存在；没有另加 Shiki。公共 UI 与业务/API 无反向依赖。

## 最终复核与限制

一次独立最终复核发现 5 项 Important 和 1 项 Minor，均在本轮修复：慢快照饥饿、Pi overflow 恢复、模型输入宽度、modal portal inert、关闭重开阅读位置、传入 id 的标签关联。对应回归已通过；收口又补充空字符串候选的 ARIA active descendant 与复制失败不能残留成功状态。没有另外启动反复复核循环。

- 已验证受控 provider 真实事件时序；没有调用外部付费模型。真实供应商首 token/结束时序、网络/计费行为未验收。
- 合成 composition、浏览器触屏/短视口已验证；物理中文 IME 和真实手机软键盘未验收。
- Chromium/WebKit 已验证；Tauri 实机未验收。
- 尚未提交、推送或部署；当前结论是本地实现与所列自动化证据，不是生产交付或人工全验收。
