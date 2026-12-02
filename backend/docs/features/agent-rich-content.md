# Agent 原生语义与作品准备

数据库编号说明：本文旧 Vxx 是历史切片编号，现已并入 [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql)。当前 V1 只用于全新空库，后续从 V2 起增量追加；历史编号和验收引用不表示当前基线已重跑。

[Agent 运行](../agent-runtime.md) · [内容变更](content-operations.md)

模型只能准备候选；正式文章修改继续经过不可变提案、用户确认、baseRevision、知识模块事务和正式回执。框架自然语言结束不等于保存成功。生产 Agent 开关仍关闭。

## 普通块语义

`get_document_capabilities(family)`按需返回实际节点属性、28类节点、8类marks、有效示例和语义动作。family为summary/all/text/list/table/layout/media；示例资源身份不是可直接使用的本人资源。

| 操作 | 用途与边界 |
| --- | --- |
| format_text | 精确匹配文本及次数，添加/移除指定marks，保留其他样式，不跨硬换行/内部链接，不混入code样式冲突 |
| convert_block | 段落/标题转换，保留原块身份 |
| wrap_blocks / unwrap_block | 包装连续块或解除包装；折叠标题转为段落保留，不丢弃原内容 |
| edit_list | 列表类型、编号起点、勾选、插入/删除、缩进/提升；任务列表去除勾选状态会告警 |
| edit_columns | 比例与完整内容重排；减列必须声明全部内容去向 |
| edit_table | 跨合并格的行列增删、矩形合并/拆分、表头、宽度、对齐及单元格内容；合并拼接原生子块，不把代码、列表、marks或资源降为文本 |

语义操作按数组顺序编译为既有七类`ContentEditOperation`，再由正式编译器预览并冻结。确认不重新执行模型语义。索引从0开始，单计划最多100条展开操作，失败整体不写正文。原有原生操作继续可用。

## 特殊作品工具

- `read_block_source(documentId,blockId,expectedRevision,cursor?)`：按本人实际文章/块读取Mermaid、draw.io、HTML或允许的文本附件；游标绑定修订和源摘要，返回complete/truncated与冻结sourceMaterialId。材料仍受既有任务材料数量/总字节预算约束，大源不塞入SSE。
- 读回执带有 `editableArtifactKind` 时，可调用 `prepare_document_artifact(kind, sourceMaterialId, edits)`。每批 1 至 32 项，每项包含 `oldText` 和 `newText`。所有片段均在同一份原件上唯一匹配，空替换表示删除。任一片段缺失、重复、歧义或重叠就返回该项的诊断，整批不产生作品。新建仍可传完整源码或工作区路径。普通附件按其实际类型处理。
- 继续修正同一作品可调用 `revise_document_artifact(artifactRef, edits)`，引用须指向确切版本。净结果等于原文时返回 `no_change`。多批修改须逐版串联，最终只替换原块一次；在同一候选中独立替换同一块两次会被拒绝。编辑后的完整源仍受原有编码、大小、格式和渲染规则约束。HTML 省略 `externalResources` 时继承原件设置。
- `inspect_document_artifact(artifactRef,view?,cursor?)` 可读取已保存的校验报告和完整源的各页。

准备好的作品在 native 候选中使用 `{type:"artifact",artifactRef:"...",attrs:{...排版}}`。原块替换使用 `{type:"replace_artifact",blockId:"已读块",artifactRef:"..."}`，保留原块身份、标题和显示属性。从冻结源码产生的候选同时绑定原文章、块和内容指纹。若用户已改同块，即使模型取到新的文章修订号也须重读重做；只有其他块变更时可在最新修订上继续。显式插入副本可选其他位置。正式审批仍检查文章修订和候选摘要。模型不能填写资产身份绕过当前任务的 READY 校验。

Mermaid做真实parse和render，再保存原始源码与实际PNG，正文仍是原生Mermaid代码块。draw.io做有界XML/压缩页解析、引用和资源检查，固定Graph/mxCodec实际导入并导出每一页PNG；完整原始XML原样保存，正文使用第一页预览，审批列出全部页。未知图形、缺字体/外部依赖或超预算不能静默替换为矩形或丢页。

HTML最多5MiB，服务端只核实完整html/body结构和声明，不执行脚本、不声称运行正确。外部资源默认关闭；显式开启必须在确认前显示。Web继续复用原生隔离HTML预览，审批时默认暂停，用户主动运行。

## 账本与恢复

V38保存作品版本、调用摘要、别名重放、累计材料预算和提案绑定。先在fenced事务落PREPARING，再在事务外校验/渲染/幂等上传，复核当前设备会话及租约后才能READY。源码和每页预览各有稳定上传操作键；上传结果未知保留原版本、稳定键及保守预留；后续环境失败也不释放可能已上传的预算。环境故障只重试原源，STOPPED不得再修正。相同调用异输入冲突，修正使用版本CAS；同错误重复或次数耗尽停止，不冒充未知正式业务结果。

正式确认把作品BOUND、文章CAS、当前/历史资源引用、操作回执和任务事件放进同一数据库事务。旧修订冲突先返回冲突，不绑定作品或改写baseRevision。已绑定作品不可原地改源；下一次整图修改准备新作品。

`AgentProposalDetail.artifacts`只包含作品身份/版本、私有源码assetId/hash、全部PNG及限制，不包含源字节或执行身份。私有字节仍走统一鉴权资产客户端，Bearer不进入URL。Web展示全部页、按需完整源码与校验记录；预览加载失败时禁止确认并允许重试。

## 渲染后的模型视觉检查

已核对AgentScope Java正式2.0.4发布包的ImageBlock/Base64Source、ToolResultBlock与ResponsesRequestMapper。prepare返回校验报告和实际渲染PNG；inspect的view=preview支持page起始页码（从1开始），每次最多4页、合计8MiB。summary只返回报告，source仍按有界源码分页。

图片来自当前任务作品页，通过AssetApi按可信owner先查元数据再取字节，复核PNG类型、长度、签名及执行租约。模型收到原生图片块，不收到S3地址、签名URL或应用Bearer；执行时间线只保留非文本标记，不记录Base64。超过页数/字节预算须分批检查，读取失败不能被当成视觉检查通过。ready只表示机械渲染成功，模型应据图片检查文字、留白、背景及连线，发现问题使用原作品版本修正；不保证模型的视觉判断总是正确。

Web的原生正文已有Mermaid图时，不再重复展示低清作品缩略图、像素尺寸和成功校验文案；内部附件可用性检查及失败重试仍保留。draw.io完整多页入口不删。放大查看器使用工作区surface token，透明图随浅/深色主题显示；不再强制黑底。

## 通用沙箱执行模板

图表渲染就是通用沙箱中的预置程序。`E2bArtifactRenderer` 将源码编码为数据，调用 `SandboxExecutionTemplate`，再校验诊断/页数/PNG；不再有独立渲染 SDK 工厂、会话、控制面或配置。`E2bRuntime` / `E2bExecutionSession` 统一正式 AgentScope **2.0.4** 的创建/连接/执行/取消与回收，`E2bFiles` 统一有界字节通道。普通代码的工作区围栏与正式回执由原产品适配负责。

一份 E2B 私有环境同时提供 Python 科学计算、Node Playwright **1.62.0**、Chromium headless-shell **1234**、Mermaid **11.17.2**、draw.io **26.2.2** 和中文字体。Java业务服务器不运行浏览器、Node或用户代码；jsoup **1.24.1** 继续只做 HTML 结构检查。图表程序和 vendor 在远端只读 `/opt/dontskb-render/`，`scripts/e2b-renderer/` 只是程序资源目录，不是第二套运行环境。

```sh
python3 -m venv .local/e2b-build-tools
.local/e2b-build-tools/bin/pip install -r scripts/e2b-renderer/requirements.txt
.local/e2b-build-tools/bin/python scripts/build_e2b_sandbox.py --env-file agent-model.env --activate-local
```

构建在 E2B 发生，Python SDK **2.63.0** 仅供本地构建工具。上下文只复制固定公开脚本/vendor，不包含环境文件、仓库内容、用户材料或 Key。报告在 `.local/e2b-sandbox-builds/{build}/report.json`，包含模板、程序/vendor 摘要和 Python 依赖。`--activate-local` 只首次新建 `.local/e2b-sandbox.json`，已有选择会拒绝覆盖；轮换环境须先保留旧元数据，再切换。旧 E2B 模板不删除。

统一业务配置位于「设置 → 连接与授权 → E2B」：Key、固定模板ID与启用状态按账号保存，任务冻结版本；不读旧环境变量或本地模板文件。构建器单独使用显式私有 `TEST_E2B_API_KEY`，输出模板ID供填写页面，不作为业务运行默认。Key不进入模型、沙箱内脚本或工作区。任意代码仍需S3及独立状态主密钥，详见[工具服务设置](tool-service-settings.md)。

公共创建策略强制禁网、secure访问、随机 operation metadata，禁代理/跳转/隐式重试；恢复连接不允许重新创建或延长原期限。统一控制面按原ID或operation核实，DELETE后必须GET404。进程I/O先取消，释放时清除并恢复调用线程中断标记；清理不确定不能伪造 READY 或覆盖原异常。公共 HTTP 响应硬上限32MiB，文件另受调用方预算；SDK stdout 的512KiB截断不会影响文件结果。

图表模板固定30秒命令/90秒实例、30MiB文件协议；每JVM最多2份图表准备。错误仍返回原业务诊断，外部资源/语法/页数/PNG预算不会由通用执行绕过。代码任务的600秒期限、只读 inputs/skills、检查点、不可变作品与个人技能见[代码沙箱](agent-sandbox.md)。新任务共用统一环境，历史已发布代码版本仍保留其冻结的 templateId，不改写历史环境绑定。

渲染预算：Mermaid源50000字符/500边；draw.io源2MiB、展开XML8MiB、10页/5000cell。单PNG4096×4096且16M像素/10MiB内，全预览20MiB；单任务生成材料50MiB，最多10次作品准备。模型内联参数64KiB限制独立生效；核实后的多作品引用展开按8MiB正文准备预算再次校验，不错误套用模型内联上限。冻结输入仍取任务既有1MiB/20份材料预算的更小值。

## 验证入口

在 `backend/` 下运行 `python3 scripts/test_agent.py --client-root .. --scenario rich-content` 可在隔离服务中验证局部编辑、原文不匹配、修订冲突、Web 审批与幂等回执，并核对段落和表格的原生结构。模型返回使用固定样例。

```sh
python3 scripts/test_rich_content.py
# 通过私有Java测试环境提供E2B Key与固定模板ID，不在命令行填Key
python3 scripts/test_agent.py --client-root /absolute/path/to/DontsKb --scenario artifacts
```

第二项要求显式E2B Key与统一模板，自建本次PG/Redis/S3，真实E2B、Java/JDBC/HTTP/SSE与客户端浏览器，不拦截业务API；仅模型传输是明确合成。开发机上的Web浏览器验收与业务服务器渲染进程是独立边界。真实模型、外部MCP、真机/原生壳、物理输入法和屏幕阅读器须另验，截图不替代这些证据。
