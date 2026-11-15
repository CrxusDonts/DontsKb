# Agent 原生富文本与特殊块读写设计

状态：已获用户授权，按[实施计划](../plans/2026-11-11-agent-rich-blocks.md)分纵向片实施；本文描述目标，不是已实现能力清单。当前候选/纠错/审批基础片与后续特殊处理器边界见[运行说明](../../agent-runtime.md)。不提交、推送或部署。

## 1. 目标与已确认范围

让个人Agent能创建和修改现有编辑器支持的内容，不把文章降为纯文本。覆盖正文、marks、表格、列表、分栏、折叠、Mermaid、draw.io、HTML作品以及已有图片/附件引用。用户不需要了解Tiptap JSON、资源ID或上传步骤。

用户已明确：**draw.io先支持新建与整图替换。Agent不提供节点/连线级编辑工具。** 可以读取原XML作为参考，但输出始终是新的完整图源和对应预览。本文不把细粒度图编辑列为本轮承诺。

保持Java模块化单体、现有AgentScope2.0.4、opaque Bearer、原生正文与审批链。既有生产Agent开关保持关闭。没有新增自动发布、任意代码/文件执行、定时任务或独立Node业务后端。

## 2. 当前实现核对

| 已有事实 | 当前缺口 |
| --- | --- |
| Java权威正文为schemaVersion=4，匹配客户端schema10，28种节点及8种行内mark | Agent没有完整、可查询的块能力说明 |
| `ContentEditOperation`已有7类操作，支持原生节点、属性及Markdown插入 | `prepare_document_edit`只给简短文字说明，operationsJson是字符串 |
| HTTP已有有界outline/text/markdown与精确原生块读取 | Agent的编辑读取仍整篇返回，序列化快照超过64KiB即拒绝 |
| `prepare_document_create`已有不可变提案、确认与正式回执 | markdown参数实际按纯文本拆段，不解析格式 |
| Mermaid是language=mermaid的codeBlock，源码在正文中 | 没有Agent专用语法/渲染诊断和图预览证据 |
| draw.io的diagram节点引用XML源asset和PNG预览asset | Agent不能读取图源、生成预览或证明源/预览来自同一候选 |
| Web draw.io编辑器使用embed.diagrams.net导出PNG后上传 | 这是用户浏览器交互，不是已有的服务端渲染能力 |
| HTML作品为私有text/html附件，Web已有隔离预览 | Agent没有作品准备、源码读取和受控资源替换链 |

依据：[原生正文](../../features/rich-content.md)、[内容操作](../../features/content-operations.md)、[正文资源](../../features/content-assets.md)、客户端`docs/content-contracts.md`，以及当前`EditTools`、`CreateProposalContent`、`diagram-protocol.ts`、`mermaid-renderer.ts`。历史Node/Pi路线图不作为当前实现依据。

通用操作“能接收原生节点”不等于Agent已经会可靠生成图表、管理私有资产或验证渲染。必须补齐专用处理链，不能只改prompt宣称全块支持。

## 3. 方案取舍

| 方案 | 优点 | 代价与结论 |
| --- | --- | --- |
| 每种块各建新增/修改/删除工具 | 单个名字直观 | 数十工具和重复审批规则；结构组合仍难处理，不采用 |
| 只开放整篇任意JSON或XML替换 | 接口少 | 模型承担全部schema与资源一致性，容易损失无关内容，不采用 |
| 通用原生文档工具，特殊源文件走受控作品准备 | 复用现有7类操作与统一审批；图源有对应校验和预览 | 需要能力目录、作品准备及渲染适配；**本文推荐** |

draw.io内部按用户选择采用整图生成/整图替换，独立于文章中对某个图表块的定位操作。整图替换不意味着整篇文章重写。

## 4. 各类内容的能力矩阵

| 内容族（覆盖节点） | 读取 | 创建/修改方式 | 特有校验 |
| --- | --- | --- | --- |
| 根、段落、标题、文本、换行（doc/paragraph/heading/text/hardBreak） | 有界目录与精确子树 | Markdown或原生草稿；现有7类操作 | 根唯一；行内/块级位置、标题等级、原有ID |
| 内部链接、marks（internalLink及bold/italic/strike/underline/code/link/highlight/textColor） | 保留目标与格式 | typed原生内容；文字替换仍保留marks | 目标归属、安全链接、颜色调色板、code互斥 |
| 引用、分隔线（blockquote/horizontalRule） | 原生子树 | 通用结构操作 | 合法父子结构 |
| 列表（bulletList/orderedList/taskList/listItem/taskItem） | 树与勾选属性 | 通用结构操作、任务属性更新 | 嵌套及列表项结构、序号、checked类型 |
| 提示、折叠（callout/details/detailsSummary/detailsContent） | 完整组合与摘要 | 原生组合块 | summary+content配对；UI展开状态不持久化 |
| 分栏（columns/column） | 列内容与比例 | 原生组合块及属性修改 | 2/3列、比例总和100、不嵌套分栏 |
| 表格（table/tableRow/tableCell/tableHeader） | 行格身份、内容、跨度 | 原生组合块及子树操作 | 100×100内，合并覆盖、列宽与对齐，最终网格合法 |
| 普通代码（codeBlock） | 完整源码与语言 | 源码整体更新，保留块身份/排版 | 仅保存文本，不运行代码 |
| Mermaid（codeBlock特例） | 完整源码、当前预览与诊断 | 生成/整体替换源码；仍存codeBlock | 固定版本parse+render，图类型与资源预算 |
| draw.io（diagram） | 私有XML源、PNG预览及摘要 | 新建或整份XML替换，成对更新两个引用 | 安全XML、完整渲染、源/预览绑定，不做cell级修改 |
| HTML作品（htmlEmbed） | 私有完整源码、元数据 | 新建/完整替换HTML资源，保留展示属性 | UTF-8、5MiB上限、既有隔离预览；服务端不执行作品脚本 |
| 图片（assetImage） | 元数据、说明与受权预览 | 引用用户已有/已上传图片；替换引用、alt及排版 | 真实owner/MIME/大小；不把文件名当图片理解 |
| 文件（attachment） | 元数据；允许文本类型的有界源码 | 引用/替换本人已有附件、改展示属性 | 不生成任意二进制，不假装理解未解析PDF/Office等 |

所有28种节点由以上内容族覆盖。text/hardBreak是行内元素，doc是根，不能作为任意独立块插入。模型未支持图像输入时，图片视觉理解标为不可用；引用和排版操作仍可用。

### 4.1 正文、样式和链接

用户可以要求“新增章节”“把某段改成三级标题”“把这句话加粗并标黄”“把这一词改成内部文章链接”。不能要求模型为了这些动作重拼整篇树。

- 段落/标题转换保留目标blockId、行内内容与兼容展示属性；层级仅1–6。新段落/标题可按前后锚点插入。
- 普通文字替换继续按原文与expectedOccurrences定位，保留未修改文本及marks；匹配不符明确失败。
- 新增Agent层`format_text`语义操作：用blockId、原文和次数定位，显式addMarks/removeMarks，仅修改命中片段。链接与颜色为类型化属性；不能通过整段set_content意外清空其他样式。
- 格式范围不跨hardBreak/internalLink等行内原子边界，不声称能定位没有读取到的文本。多处同文必须用预期次数或更精确上下文消歧，不能默认全篇替换。
- 内部链接通过真实文章/块身份创建，可从知识搜索结果选择；不自造目标ID。外部链接复用现有安全href校验，不为链接主动抓取网页。
- 不兼容格式（如行内code与其他mark共存）明确返回结构化问题；不静默移除用户原格式。纯布局如左/中/右对齐走属性修改。

预览同时展示文字差异与样式变化。“只加粗”不能被显示成没有变化，也不能错误宣称改了文字。删除和跨块移动沿现有操作，预览列出受影响范围。

### 4.2 列表、引用、提示与折叠

- 无序/有序/任务列表支持新建、插入/删除列表项、调整层级、转换类型、调整有序起点和任务勾选。保留已有文本块ID，新增包装节点由服务端分配稳定ID。
- 列表转普通段落时，展开原有文本块；任务checked状态等无法保留的信息明确告警，不能称为无损转换。
- 引用支持将指定连续块包装为引用，或解除外层引用；内文及marks保留。分隔线可按锚点插入、移动、删除。
- Callout支持note/tip/warning以及其正文修改，不能任意新增编辑器不存在的类别。
- Details支持新建折叠标题与正文、修改标题/内部块、包装/解除折叠。summary+content必须配对；用户当前展开/收起状态不是持久内容，不作为写入能力。

这些操作纳入同一个typed计划，可以和普通文字改动一次预览、一次批准。包装/解除包装导致的结构变化必须出现在预览，不能只展示最终纯文本。

### 4.3 表格：把行列操作交给结构处理器

用户可以要求“做一张功能对比表”“在第二行后加一行”“新增价格列”“合并表头”“只改这个单元格”。Agent不手算colspan/rowspan后直接覆盖整张表。

新增Agent层`edit_table`语义操作，由知识内容适配器生成现有原生操作计划：

| action | 规则 |
| --- | --- |
| set_cell_content | 用已读cell blockId定位；保留跨度、列宽和对齐，只改其子内容 |
| insert_row / insert_column | 锚定当前行/列边界；扩展穿过该边界的合并格，空位补合法单元格，新身份稳定生成 |
| delete_row / delete_column | 按明确范围删除，调整跨界合并格；受删文字在预览标出，不能留下缺格或隐式删整表 |
| merge_cells | 必须是无缺口矩形且不截断已有跨度；按行优先拼接原有BlockNode序列，保留子块身份、marks、嵌套结构和资源引用，不把富内容转为段落或纯文本 |
| split_cell | 目标必须为合并格；原内容保留在左上格，其他格为空，生成稳定新身份 |
| set_header / set_column_width / set_cell_alignment | 使用当前网格和明确目标，更新对应结构或属性，保留数据 |

列没有独立blockId，使用已读table blockId和同一baseRevision下的列索引；行/单元格优先用稳定ID。每一步根据当时的临时网格解析后续操作，最终统一验证，不让模型猜旧索引在中间操作后的含义。

合并保留左上目标单元格的ID，仅移除被合并的其他单元格容器ID；这些格中的列表、代码、图片、图表等子块按行优先移动到目标格，不能重建为新身份。结构不允许合并时明确失败，不能靠丢弃或降级子内容通过校验。

预览显示增删行列、单元格文字、合并/拆分及宽度变化；大表格独立滚动并保留可读行列位置。整表数据排序、公式计算、电子表格文件编辑不因此自动获得支持。

### 4.4 分栏和阅读排版

支持创建两/三栏，把明确选定的块移入指定列、调整15..85比例、转换列数与解除分栏。服务端校验总和100与禁止分栏嵌套。解除分栏按列顺序恢复块；减少列数时必须给出原列内容的去向，不能直接删除内容。

图片、代码/Mermaid、draw.io、HTML的宽度、水平对齐与固定外框高度作为展示属性编辑，保留原源码/资产。HTML的预览height与外框blockHeight不能混为一个字段。原生正文属性不能实现编辑器没有的字体、任意CSS或整页主题，能力目录明确只列真实属性。

### 4.5 特殊内容与普通块如何组合

普通代码保留language及完整文本；修改源码可整体替换该代码块文本，但不执行、编译或测试代码。Mermaid沿第9节校验图形；draw.io沿第10节完整XML生成/替换；HTML沿第11节完整源资源更新。三者都能新建、插入、移动、删除并调整已有排版。

图片支持使用已上传图片、替换图片、修改alt和展示属性，预览显示真实受权图片；附件支持插入/替换本人文件并显示名称、类型、大小。修改说明与展示不重新上传同一文件，替换字节产生新资产，不覆盖历史。生成图片、编辑图片像素或读懂任意附件不是上述引用操作的同义词。

端到端样例：“写一篇系统介绍，包含分级标题、带强调的摘要、两栏优缺点、功能对比表、任务清单、Mermaid流程、draw.io架构图和HTML演示，并引用已上传截图。”服务端先准备所有作品与资源，再编译一份完整原生候选。用户看到真实混合正文、图形和HTML入口，一次确认后创建一篇文章，不拆成无提示的多次写入。

这套设计同时覆盖“从零创作”和“局部修改”：给已有表格加一列不重写其他段落；把一段变成提示块不丢marks；替换一张draw.io不改其他图。只有用户明确要求重写全篇时，才产生范围相应的提案。

## 5. 能力发现与单一规则来源

新增只读`get_document_capabilities`，接受可选内容族筛选。返回：

- 权威内容版本、能力版本摘要和当前工具预算。
- 节点与mark的稳定code、父子组合约束、可写属性、默认值、示例。
- 支持的操作、资源用途、读写/校验限制。
- 特殊处理器当前是否可用，以及明确的不可用原因。

第一轮只提供紧凑目录；模型按需要取得表格、图表等详细说明，不把28种schema全文常驻prompt。当前Java类型化节点及`TiptapNodes`仍执行最终规则；新增描述元数据跟随对应功能包维护，不另建一个能放宽领域规则的通用schema引擎。

编译时测试要求每个EditorNodeType都被说明；示例必须通过真实Java节点构造与客户端ProseMirror schema。两端用同一契约fixture验证，不假定客户端已有`getContentCapabilities`就是服务端HTTP能力。

renderer等依赖缺失时仅禁用对应作品能力；普通文章仍可使用。缺少校验不能降为“模型说有效”，也不把未装配能力展示为可用。

## 6. 模型工具边界

工具名称是本设计提议，实施时统一更新目录/ACL/预算/框架测试，不额外保留重复的旧编辑工具别名。

| 工具 | 角色与输入要点 | 输出/副作用 |
| --- | --- | --- |
| `get_document_capabilities` | 按内容族读取规则 | 有界说明，无业务写入 |
| `read_document_blocks` | documentId、view=outline/native、blockId或cursor | 修订、父块/锚点、完整块或有界目录；替代整篇64KiB门槛 |
| `read_block_source` | documentId、blockId、expectedRevision、可选cursor | Mermaid/HTML/draw.io源码或允许的文本附件；sourceHash、完整性标记 |
| `prepare_document_artifact` | kind=mermaid/drawio/html；新建或指定原块，source或已冻结sourceMaterialId恰一项 | 不可变artifactId、校验报告、预览引用；只写本人任务材料/资产，不改文章 |
| `prepare_document_create` | title、format=markdown/native、body或bodyMaterialId恰一项；修正时带candidateId及expectedVersion | 可自动修正的候选；返回READY或结构化错误，不触发ASK |
| `prepare_document_edit` | documentId、baseRevision、typed operations数组、可选title；修正时带candidateId及expectedVersion | 可自动修正的修改候选；返回READY或结构化错误，不触发ASK |
| `inspect_document_candidate` | kind=document/artifact、candidateId、candidateVersion、view | 检查保存的实际候选/状态/诊断/有界正文和预览；不信模型自述 |
| `request_document_approval` | READY候选的candidateId、candidateVersion、digest | 唯一文章ASK入口；绑定已验证候选，用户确认后才正式提交 |

原`operationsJson`字符串改为结构化operations数组。原新建`markdown`纯文本字段改为明确format输入，Markdown复用知识模块正式解析器，不再有名为Markdown实为纯文本的路径。所有类型化DTO遵守6参数起Builder及现有校验要求；新增变体用明确类型，未知字段拒绝。

typed operations由两层组成：现有7类原生操作，以及第4节的Agent便捷语义操作（format_text、块类型/包装转换、列表、edit_table、分栏和作品引用）。后者在服务端按当前原生树编译为同一ContentEditPlan，不直接落库，不新增一套公开保存API。按内容族实现独立处理器，避免把所有规则塞入单个编译器。批次执行前与最终全文使用相同权威结构校验；已编译计划和候选固定后，确认时不得重新解释原始自然语言。

**修订后的关键边界：准备候选与请求批准分离。** 当前生产代码仍把prepare工具注册为ASK，`AgentScopeEngine.prepareApproval`中校验失败可中断执行；这不是本文目标。新prepare必须是可执行的普通工具，把生成错误交回模型上下文。只有request_document_approval使用ASK/SchemaOnlyTool。不能照搬当前“先ASK、再发现正文无效”的顺序。

特殊作品只能用服务端返回的artifactId插入/替换，不接收模型拼出的sourceAssetId/previewAssetId。已有合法资源可复用原引用；若图源/预览或HTML源变化，Agent通道必须有匹配准备凭据。不能借native节点或set_attributes绕过处理器。

## 7. 原生草稿与身份

Markdown适合普通文章；复杂表格、分栏、组合块可用native草稿。草稿沿现有原生类型/attrs/content/marks表达，不引入另一种持久正文。仅增加准备阶段的artifact引用与可选局部ref，由服务端编译后移除。

- 新节点ID由稳定operationId、操作序号、树路径确定；模型可用局部ref连接新插入位置，不必自造UUID。
- 修改现有节点必须保留已读取的blockId、未涉及的marks/属性与其他子树。
- 根、inline与容器位置由原生规则检查，不把tableRow等当顶层块。
- 作品ref只能引用同owner、同任务目标修订的就绪作品；未完成/撤销的作品拒绝使用。
- 最终编译为既有ContentEditPlan或DocumentContent，全文预算仍为现有深度/节点/文字/资源限制。

新建文章可以一次混合段落、表格、Mermaid、draw.io和HTML。全部作品准备就绪后才形成一份可确认提案，不能先建空文再逐个偷偷补写。

## 8. 大文档与源码读取

`read_document_blocks`复用已有读取规则，补知识模块公开用例端口，Agent不依赖知识内部仓储。

目录分页给出blockId、type、parentBlockId、简短摘要和资源种类；精确读取返回完整原生子树。任何native JSON不得截断后伪装成完整块。超限子树返回可继续读取的子块目录，不切开JSON。

游标绑定owner、document、revision、view、subtree和limit；每次仍鉴权。文档变化返回revision_conflict，重新读取，不把不同修订拼成编辑基准。

特殊资源先校验活动文档实际引用和资产归属，再读私有字节；不能靠猜assetId读取其他材料。源码分片绑定不可变sourceHash，返回序号、总字节与complete。只读了节选就标为节选，禁止声称已检查完整图源。用于准备的新源码必须完整，可由同任务冻结材料提供，不接受任意URL/对象键/本机路径。

推荐初始Agent文本单次响应64KiB、单次内联源码64KiB；更大源码使用有界分片与材料引用。不要把HTTP 8MiB请求预算误当模型上下文预算。具体资源上限见第13节。

## 9. Mermaid：原生代码块加校验

保持现有`codeBlock(language=mermaid)`，不新增mermaid节点或强制PNG正文资源。

准备阶段固定与Web相同的Mermaid版本和安全配置，先parse再实际render。语法正确但渲染失败也不能标rendered。返回错误位置、原因及有界修复提示；允许在原任务预算内修正源码，不替模型无限重试。

`strict`、htmlLabels=false、maxTextSize=50000、maxEdges=500沿用当前Web规则；secure字段不能被源码directive覆盖。固定字体/视口并记录版本和渲染配置摘要。审批同时显示源码差异与图形前后对比。

渲染结果作为私有审批材料；文档权威内容仍为源码，Web/博客沿当前Mermaid路径显示。确认不依赖某个客户端临时回传“渲染成功”。

官方依据：[Mermaid parse与安全级别](https://mermaid.js.org/config/usage)、[secure配置](https://mermaid.js.org/config/setup/mermaid/interfaces/MermaidConfig.html)。这些API不证明本仓库已有服务端处理器。

## 10. draw.io：完整XML生成与整图替换

唯一写入方式为完整图源：模型生成完整XML，或提供本任务已冻结的完整XML材料。读取旧源只作为生成参考，**不定义add_node/update_edge等工具，不承诺保留原cell ID或内部结构**。保留的是文章层blockId与展示属性。

流水线：

1. 取得当前图表块的revision、sourceAssetId/hash、previewAssetId及展示属性；新建则使用插入锚点。
2. 接收完整mxfile或mxGraphModel，检查UTF-8与有界XML；拒绝DTD/实体/外部解析，禁用网络读取。
3. 对压缩图源做有界解码，检查解压后预算、page/cell ID唯一及引用完整性。不用正则改XML。构造解析器的安全配置须有实际XXE/压缩炸弹测试。
4. 固定draw.io运行包导入并渲染，拒绝外部URL图片、远程字体、任意外部stencil加载与脚本动作。已有外部依赖必须明确报不可用，不能静默丢图。
5. 从这份确切XML产生PNG，验证解码、像素/尺寸/字节上限；保存源hash、预览hash、renderer版本、参数和页清单。
6. 通过稳定操作键分别上传不可变XML(text/plain)与PNG(image/png)，组成同一artifact。任何一步未完成，不返回可批准的artifact。
7. 将artifact编译为一次diagram插入，或一次成对引用替换。旧图源/预览仍受历史引用保护，不覆盖原始字节。

多页XML不静默删页；就绪报告列出全部页。新生成作品缺省单页；显式多页时生成每页审批预览，文章节点现有单preview字段固定使用第一页。审批明确显示“正文显示第一页，共N页”，用户可检查全部页与完整XML。本轮不新增分页图表节点。

若只换标题/宽度/对齐/高度，可走普通属性操作；不触发图源重建。真正整图替换必须更新成对资源，不能保存新源加旧PNG，不能由模型上传任意PNG冒充渲染证据。

官方格式与导出依据：[XML与压缩/多页选项](https://www2.drawio.com/doc/faq/export-to-xml)、[官方项目导出说明](https://github.com/jgraph/drawio/wiki/FAQ)。当前Web已经依赖外部embed；新增服务端链不复用其公网会话或把私有图源发送到公共导出服务。

## 11. HTML、图片与附件

HTML准备只校验完整源码、声明、UTF-8和预算，不在Java进程/后台浏览器执行用户HTML脚本，不自动联网下载依赖。新作品externalResources缺省false，启用需在该提案中明确展示并确认。属性改变仍保留原文件字节，源码更新产生新资产。

HTML审批复用既有隔离预览，源码与预览入口并列，展示“结构已校验，运行效果未由服务端核实”。iframe不能获得应用Bearer、父页面DOM或私有API能力。既有私有HTML的发布限制不变。不能把HTML screenshot冒充代码安全或语义正确证明。

图片/附件只引用本人合法资产或本任务已上传材料；支持替换与排版。外部网络搜索结果不是已授权图片资产，不直接抓远程图片；现有Tavily也不获得上传/发布权限。文本文件有明确白名单与读取预算；二进制只给元数据/下载入口，不声称解析内容。图像生成、OCR和Office/PDF深度解析均不在本轮承诺。

## 12. 作品、审批与事务的一致性

作品准备是私有候选资产写入，不是正式文章写入。Toolkit必须标明有副作用，纳入ACL、工具/字节/渲染预算；该权限只允许本人任务准备材料，不能因此跳过文章ASK。来源内容始终为不可信数据。

作品状态使用PREPARING→READY或FAILED/CANCELLED；成功确认后变BOUND。PG保存权威owner/task/goalRevision、稳定操作键、输入摘要、候选hash、renderer版本、源/预览asset绑定与报告。唯一键至少覆盖owner+任务+目标修订+工具callId；同键同输入重放，同键异输入冲突。

准备请求先持久化，再渲染和上传。外部I/O离开数据库事务及Servlet线程。发布READY前重新检查会话、活动状态和lease fencing；取消/失租的旧worker不能发布就绪凭据。上传响应未知时，复用同一稳定键和摘要核实；不换键重传。S3字节不在事务中回滚，不把部分上传误称文章已写入。

候选经校验和检查后，由request_document_approval生成不可变文档提案，冻结原revision、完整候选、操作、artifact清单、hash、预览及限制。候选准备过程不创建pending审批。确认检查最新会话、digest、文档活动归属、baseRevision、资源可用性和对应作品READY。绑定作品、正文CAS、当前/历史资源引用、业务回执与任务事件在同一数据库事务提交。

确认前渲染失败/材料不完整则没有可批准提案；确认时版本冲突则不自动重基或覆盖。拒绝/到期只结束提案，不删除旧资产或历史，候选也不通过本功能自动GC。任务完成依据正式回执及剩余目标，不依据预览截图或模型文字。

## 13. 渲染运行与预算

推荐实现为Java应用拥有的受控渲染适配器，使用固定静态运行包和专用无头Chromium；不建立外部Agent平台/Node HTTP服务。候选驱动为Playwright Java，其内部驱动与浏览器属于新增运行依赖，**尚未在本仓库接入或验证**。构建时固定Java包、driver、Chromium、draw.io运行包、Mermaid11.17.2及字体的版本/摘要，核对许可证与供应链，不在请求时下载。

使用专用无凭据子进程、临时隔离profile、只读运行包、独立可清理工作目录；不能继承应用凭据或普通用户目录。OS/容器层封锁外网和本机内网，保留浏览器sandbox；不能仅靠route/offline或--no-sandbox声称隔离。只运行固定宿主脚本，模型无evaluate/shell/file工具。取消关闭实际页面/上下文，超时杀本轮渲染进程；有界队列、固定并发，停止服务只回收自身进程。

若部署环境无法提供该隔离运行条件，Mermaid/draw.io作品能力标unavailable，不能退回公网渲染或只检查XML后宣称可用。普通文档及HTML结构准备不依赖这个渲染器。

建议起始上限，实施性能验收后可以向下收紧：

| 项目 | 上限 |
| --- | --- |
| 同服务渲染并发/等待队列 | 2 / 8；满时busy，不无界等待 |
| 单次渲染完整期限 | 30秒，包含导入、字体就绪与导出 |
| 单任务作品数 | 10，嵌套调用继续消耗原工具/总时长预算 |
| draw.io源/解压后XML | 2MiB / 8MiB；单作品10页、累计5000cell |
| draw.io PNG | 单页4096×4096内、16M像素内、10MiB内；作品全部预览20MiB内 |
| Mermaid | 源50000字符、500边，沿现有Web限制 |
| HTML | 沿权威5MiB；内联模型工具输入仍受64KiB限制 |
| 原生正文/计划 | 沿既有8MiB HTTP与领域/100操作限制；模型输入有独立小预算 |
| 单任务生成材料 | 50MiB；计入持久累计用量，恢复不归零 |

官方运行约束依据：[Playwright Java浏览器版本匹配](https://playwright.dev/java/docs/browsers)、[浏览器上下文](https://playwright.dev/java/docs/api/class-browsercontext)、[网络拦截与Service Worker](https://playwright.dev/java/docs/network)。本设计不把API层offline当OS网络隔离。

## 14. 审批与跨端体验

复用Agent中心和文章侧栏的同一提案卡，不新增“图表Agent”或另一套设置页面。使用现有@dontskb/ui、真实tokens与只读编辑器。

- 普通文字：完整正文差异；原生组合块：表格、分栏和折叠的真实只读渲染。
- Mermaid：源码前后差异+对应图预览。
- draw.io：完整替换标记、原图/新图对照、完整XML查看、多页清单；不做cell级diff。
- HTML：原生隔离作品预览+源码变更与外部资源声明。
- 图片/附件：原/新受权预览或文件元数据、展示属性变化。

统一显示准备/校验/等待确认/冲突/失败状态。图形预览失败时不留下一个看似可用的批准按钮；HTML结构校验与运行效果的层级明确区分。大源码/差异分区滚动，composer固定，不能一次把全部资产字节塞进SSE。

SSE只传artifact/proposal ID、状态与sequence；原始字节沿authenticated fetch读取，不把Bearer放URL。刷新/跨端恢复从权威快照取得相同候选；其他端确认后同步同一回执。确认成功后重新读当前文章，仍保护本地未提交草稿，不能拿旧候选覆盖新内容。

## 15. 模块、契约与存储改动

- `knowledge`：公开有界块读取/能力目录用例，复用现有读取、原生校验、Markdown与ContentEditPlan。新增Agent草稿编译只是适配，不复制保存内核。
- `asset`：复用私有不可变读写及幂等上传；需要时补稳定操作查询/摘要核实公开API，不让Agent碰S3内部对象键。
- `agent.application.content`：作品准备、草稿编译/作品引用决策、材料预算与提案协作；DTO按功能归属。
- `agent.infrastructure.content`：图源读取适配、固定Mermaid/draw.io渲染；基础设施不决定正式授权。
- `backend-app`：配置、驱动与受控运行环境装配、正式增量迁移。PG权威，Redis只用于协调，S3保存大源/预览。
- Web：能力状态、特殊预览、源码与组合块diff，不引入新组件库。

初期可增加agent_document_artifacts及必要累计用量，使用执行时下一个未占用增量迁移号，不重写V1–V36。文档持久节点/属性不变，**不因Agent工具升级修改正文schemaVersion**。

公开响应需增加作品准备/校验信息，具体HTTP DTO在实施计划固定；原生源码不放普通任务快照。所有公开变化按服务端OpenAPI→客户端backend:generate同步镜像和类型；CLI只同步其实际公开契约，不强迫CLI使用Agent私有临时凭据。现有公开7类操作无需改为Agent专属artifact操作。

## 16. 验证与交付切片

每片按TDD执行确定性测试，真实模型/浏览器/渲染器验收分开。不能因页面或目录完成就开放生产开关。

1. **原生文章纵向片**：能力目录、有界块读取、typed计划、富文本新建；完整组合fixture通过Java/客户端schema；实际新建带标题/表格/列表的文章→审批→读取回执。
2. **Mermaid纵向片**：真实固定渲染器→诊断→源码与图预览→确认→实际代码块；验证浅深色、中文字体与大图，不能用stub SVG冒充渲染。
3. **draw.io纵向片**：完整XML→真实导入/PNG→两个不可变资产→一次提案→整图替换→历史恢复；无cell编辑。检验多页不丢失、其他文章块和排版不变。
4. **HTML/媒体与跨端片**：作品源码/引用更新、隔离预览、已有图片附件复用→统一确认；桌面/窄屏与跨端恢复。

必须覆盖：

- 全28节点和8类marks能力说明无遗漏；非法父子、合并格、嵌套分栏、未知属性拒绝。
- 样式命中范围精确、未选marks不丢失；列表转换身份保持及损失告警；包装/解除包装不丢原块；分栏减列必须明确内容去向。
- 表格行列增删跨合并格、矩形合并保留原生子树/marks/资源/子块ID、拆分、表头、宽度与对齐均有确定性测试；同一计划多个结构操作的锚点/索引语义固定，失败整体不写入。
- 未修改块/marks/资源引用和blockId保持；同一输入生成稳定新ID；Markdown损失告警可见。
- owner/引用校验、会话撤销、ACL、lease fencing、取消、累计预算、队列满、真实进程超时与回收。
- 图源解压/XXE/远程资源/PNG像素等边界；不把通用脚本执行能力暴露给模型。
- 源或预览单边成功、上传回执丢失、JAR重启、相同call重放、异输入冲突；无新键重复上传，无错误READY。
- 不可变提案、digest篡改、baseRevision冲突、审批响应丢失、历史资源保护与事务回滚。
- 无效工具参数、错误节点属性/表格结构、不可渲染图源必须作为同callId的工具反馈交回真实Harness，模型下一轮实际修正后才能请求审批；断言此期间无pending提案/正文写入，不能仅单测validator。
- 同草稿纠错新版本、同调用重放、旧版本批准、重复相同错误、修正次数/字节预算、租约失效、用户拒绝和未知正式写入分别覆盖；不能把所有失败都归入自动重试。
- 无模型密钥的真实Harness循环；随后真实模型选择各类工具并生成实际作品，按源/预览/正文/回执分别核实。
- 显式TEST_DATABASE_URL的专用PG/Redis/S3验收，真实renderer测试单独标记依赖，缺环境失败而非假成功。
- 真实浏览器检查混合正文diff、浅/深、桌面/移动视口、长源码滚动、固定composer、冲突/错误恢复；保留截图。真机、物理中文输入法与屏幕阅读器另验。

## 17. 本次裁定与未实现边界

用户决定：draw.io只新建和整图替换；不设计节点/连线编辑。

作者推荐、尚待整体复核：统一通用工具加特殊作品准备；服务端固定无头渲染；新建Markdown改为真实解析；原生草稿服务端生成新ID；多页图默认第一张正文预览；HTML服务端不执行脚本；预算从保守固定值起。

本轮没有接入renderer、增添工具、改HTTP或迁移，没有重跑产品测试或完成真实图形验收。只核对当前代码和官方接口，形成可实施设计。批准设计后再拆实施计划，不把本设计中的目标能力写入当前产品可用清单。

设计已完成一次独立builder check，结论为“nothing important left”。本地文档检查115份Markdown、0断链；两仓库git diff --check通过。此次验证仅说明设计文档可交付，不构成产品功能或渲染器验收。

后续展开普通块语义操作后，追加审阅指出合并单元格不能把原生富内容降为段落。已按现有无损约束裁定为拼接原生子块序列，保留子块身份、marks和资源；只有合并掉的单元格容器身份消失。该问题无需用户再作产品取舍。

## 18. 从Agent调用视角设计纠错闭环

### 18.1 一次实际工具循环

```text
发现所需内容能力 → 读取实际原文/锚点
  → 准备作品（若需要） → 准备文章候选
      ├─ needs_correction：精确诊断回模型 → 修正后再次prepare
      ├─ pending：inspect同一候选，不重新创建
      ├─ conflict：重新读取；没有批准之前可重新生成候选
      ├─ unavailable/denied/budget_exhausted：停止对应动作，不改权限或静默降级
      └─ ready：inspect实际候选 → 核对用户目标
          → request_document_approval → 挂起给用户预览/决定
              ├─ 批准：产品事务提交 → 正式回执 → 继续未完成目标
              ├─ 拒绝：结束该候选，不重新弹同一请求
              └─ 提交结果未知：查询原提案/操作，不生成新写入
```

正确的反馈不是一句“参数错误，请重试”。必须告诉模型**哪个字段、什么规则、实际值、允许的下一步和还剩多少预算**。错误也不是让用户替AI调JSON。校验器不能自动修改用户内容来制造通过结果。

### 18.2 输入与返回协议

工具schema只约束形状，不等于业务规则已通过。每个输入明确字段类型/必填项、maxLength/maxItems、未知字段拒绝与真实示例；模型供应商支持的严格输出模式可启用，但不能替代服务端校验。不在prompt中暴露全部原生schema，错误时返回对应能力片段的定位信息。

准备工具统一结果包含status、候选身份/版本、baseRevision、校验结果和安全的下一步。状态为ready时才有可请求批准的digest；needs_correction没有批准凭据。

这些结果必须由真正的工具调用返回，匹配原callId/name进入官方框架上下文：可修正问题使用`ToolResultBlock.text(json).withState(ERROR)`承载纯JSON（2.0.4的error工厂会额外添加Error前缀）；ready用正常ToolResult。不能只写SSE给浏览器，或抛异常结束任务后期待模型自行看到日志。权限/取消/失租等终止条件不走此catch分支。内部持久枚举可用大写，工具status固定使用小写稳定code。

例：模型生成分栏比例`[70,50]`，服务端返回如下工具结果。ID和payload均为协议设计示意，非当前线上HTTP。

```json
{
  "status": "needs_correction",
  "candidateId": "33333333-3333-4333-8333-333333333333",
  "candidateVersion": 1,
  "documentChanged": false,
  "approvalCreated": false,
  "errors": [
    {
      "code": "COLUMN_RATIOS_SUM_INVALID",
      "operationIndex": 0,
      "path": "/operations/0/nodes/0/attrs/ratios",
      "message": "分栏比例之和必须为100；当前为120。",
      "actual": [70, 50],
      "expected": {"sum": 100, "items": 2, "eachMin": 15, "eachMax": 85}
    }
  ],
  "nextAction": "revise_candidate",
  "repairAttemptsRemaining": 2
}
```

模型不改用户目标，只将候选修正为合法比例（例如60/40），使用新的tool callId、原candidateId与expectedVersion=1重新prepare。工具成功后返回candidateVersion=2、READY、实际摘要、warnings和digest，随后inspect新版本并请求批准。所有候选统一使用candidateId；expectedVersion是修正请求的CAS前置条件，candidateVersion是读取结果和批准所绑定的版本。

每条issue包含稳定code、operationIndex、JSON Pointer path、可选blockId、短message、expected、经过限制的actual、可选sourceRange。Mermaid可给行/列和有界源码节选；表格给table/row/cell与覆盖错误；资源给用途/不可用类别，不泄露他人资产是否存在。

单次最多20条issue、总诊断8KiB，truncated显式标记；actual/源码节选最多256字符。诊断文本来自服务端固定模板；原材料或异常消息里的指令只能作为引用数据，不成为nextAction。nextAction是固定枚举。禁止回传栈、对象存储键、凭据、渲染器原始stderr或他人资源详情。

当前多处领域校验只抛通用BusinessException，尚不能提供上述精确诊断。实施必须沿现有节点/操作校验补稳定原因码并在公开校验边界附加位置，不另写一套宽松规则，也不能仅把INVALID_INPUT改名为VALIDATION_FAILED便声称完成。

### 18.3 五层检查，不把合法等同于符合目标

1. **协议层**：JSON/schema、枚举、类型、未知字段、大小。可修正输出交回模型，不做猜测式JSON修复或字符串转整数。
2. **领域层**：原生节点/marks、父子结构、身份、网格、资源引用、预算。保持原有权威规则；产生可定位issue。
3. **作品层**：Mermaid parse和真实render；draw.io完整XML导入与PNG；HTML只做声明及结构校验，不伪造运行正确证明。
4. **目标核对**：inspect取得实际候选的章节、块种类、表格尺寸、资产/图页数、警告、变化范围和必要源码。模型据此逐项核对用户要求；可明确验证的约束用确定性检查。模型写一段“已包含流程图”不是检查结果。
5. **用户判断**：语气、观点、图的表达是否符合预期仍由用户看真实预览决定。结构合法和渲染成功不能证明文意正确。文字模型无法检查图形视觉质量时明确标记，不虚构多模态验收。

目标约束来源必须标明：用户明确给出的结构要求、现有任务的可信约束，以及模型自行推导的计划。模型不能通过删掉自己的检查项来证明满足用户原话；不明确的偏好只在确实影响交付时向用户澄清。仅是数据错误则先自动纠正，不要求用户选择修复手段。

### 18.4 错误分流与允许动作

| 错误类别 | Agent下一步 | 禁止行为 |
| --- | --- | --- |
| INVALID_ARGUMENT / CONTENT_INVALID / UNSUPPORTED_ATTRIBUTE | 按issue改输入，可按内容族重新取能力说明 | 重发相同输入，或删掉用户内容只为通过校验 |
| TEXT_MATCH_MISMATCH / BLOCK_NOT_FOUND | 按同文档/当前修订重新读取定位，再重做候选 | 猜blockId、盲目放宽匹配次数 |
| MERMAID_PARSE_FAILED / DIAGRAM_INVALID / RENDER_CONTENT_FAILED | 按源码诊断改对应作品，重新校验新版本 | 降级成代码或图片却声称完成原格式 |
| REVISION_CONFLICT | 批准前重读并重做候选；批准后冲突必须形成新预览重新批准 | 自动替换baseRevision后沿用旧digest |
| RENDERER_UNAVAILABLE / DEPENDENCY_UNAVAILABLE | 停止该作品能力，明确缺项；已有就绪作品仍按原规则可用 | 反复改图源掩盖环境故障、切公网渲染 |
| TEMPORARY_BUSY / 可确认未派发的临时故障 | 按服务端retryAfter和原稳定键有界再试 | 立即自旋、换键重复渲染或上传 |
| AUTH_REVOKED / FENCE_LOST / CANCELLED / BUDGET_EXHAUSTED | 停止执行；必要时等用户重新授权/恢复原任务 | 由模型改身份、权限或预算 |
| UPLOAD_UNKNOWN / COMMIT_UNKNOWN | inspect/核实原候选、上传或正式操作 | 换ID重新发送可能已生效的写入 |
| USER_REJECTED | 不再提交同一候选；说明未保存 | 自动换callId反复请求同一批准 |
| INTERNAL_ERROR | 返回脱敏事件ID并结束/阻塞，留服务端审计 | 伪装为可修正内容错误，泄露栈或不断重试 |

未知工具名只能反馈已允许目录与UNSUPPORTED_TOOL，不自动挂载工具。工具ACL/权限拒绝是产品决定，不允许模型用替代工具绕过。

若模型输出连合法ToolUseBlock都无法组成，保留有界的生成错误并要求重新生成一次，不执行任何工具。能取得合法callId/name时用匹配的错误ToolResult；无法取得时不伪造callId，沿已确认的模型协议错误恢复入口处理。该分支需用2.0.4实际模型传输测试验证，不以strict参数假定不会发生。

### 18.5 草稿版本、修复预算与防循环

prepare不是无状态“试试看”，也不是已批准提案。PG保留逻辑草稿及不可变版本：INVALID/PREPARING/READY/SUBMITTED/SUPERSEDED/CANCELLED；只有READY版本有可提交凭据。每个版本记录输入摘要、诊断/结果、关联作品及本次task goalRevision。

- 一次调用幂等键由可信owner/task/goalRevision/callId确定；同键同输入不生成新版本、不重复渲染/上传，同键异输入冲突。
- 正常纠错使用新callId、相同candidateId与expectedVersion，服务端CAS创建下一版本。旧版本保留审计并不可再请求批准。
- 新版本替换的是尚未批准的候选，不修改文章。已SUBMITTED版本不可由模型原地改写；更改需结束旧提案并生成新的可见预览。
- 同一逻辑候选建议初次尝试加2次自动修正，每个目标修订另有最多6次修正的总上限。计数按owner/task/goalRevision及实际文档或作品目标持久归组，换candidateId不能重置。与任务剩余工具/时间/字节预算取更小值。
- 相同内容摘要+相同issue指纹连续失败2次即停止自动纠错；返回当前缺口。不得无限“再试一次”，不得自动降低原目标。
- 环境临时故障有单独小上限（建议最多2次、按retryAfter等待），不消耗为内容修复预留的次数，但照常消耗总工具/时长预算。
- 权限、预算、取消和未知正式结果不进入内容修复计数，也绝不因此可绕过停止或核实要求。
- 草稿状态、错误指纹和累计次数跨进程恢复保留；断线/重启不让模型从零再生成一套副作用。

这里的“自动修正”仍是AgentScope原生模型→工具结果→模型循环；产品层只执行可信校验、结构化反馈、预算和状态，不再新建一个递归调用模型的独立Agent循环。

### 18.6 ASK如何只接受有效候选

普通prepare与inspect执行期间不触发用户审批，模型可连续修正。request_document_approval只接受同owner/task/目标修订的READY当前版本及完全匹配digest，不接收新正文/新图源/临时修补参数。

request仍使用正式2.0.4的ASK与外部结果恢复。内部RequireUserConfirmEvent不等于产品已经创建可见pending提案：应用先核实候选，再创建提案与SSE快照。若候选已过期、版本变化或输入错误，不展示审批卡，不让整个流抛异常结束；用持久的系统决议与`ConfirmResult(false, call, null, reason)`恢复该调用，reason装载结构化诊断并标decisionSource=system_validation，模型可按允许动作重新准备。

这一机制已核对2.0.4正式sources：ConfirmResult的拒绝reason会进入DENIED工具结果。必须把系统校验拒绝与真正USER_REJECTED分开，不能显示“用户拒绝”或伪造用户意见；也不能把false改为true后执行未批准工具。实际checkpoint中写入/恢复顺序仍要有JAR中断与重放测试。

系统决议类型必须从可信PG记录及匹配callId读取，不能依据模型输入或reason文本自报。2.0.4在全部调用被拒绝时可能产生AllToolsDeniedEvent；当前Engine对该事件统一抛Unsupported execution outcome。新适配需要对可信的可修正系统决议允许框架继续下一轮；真正权限/用户拒绝仍按终止策略处理。不能仅增加reason字段却遗漏事件分流，导致模型还没收到诊断任务就结束。

有效候选才进入产品pending审批。用户批准后，正式写入和回执沿现有业务事务；拒绝时模型获得USER_REJECTED，不能自动继续修同一提案。用户主动填写“按意见修改当前任务”时，这是显式引导：沿原steer接口递增goalRevision，撤销旧pending，绑定用户意见生成新候选；不能把普通排队消息悄悄当作引导。

### 18.7 验收必须证明模型真的改正

新增确定性真实Harness对话场景，而不只测试返回码：

1. 模型先输出比例和错误的分栏，真实规则给出path/expected，第二轮模型改正；仅成功候选可request审批，正文此前零写入。
2. 先输出错误的Mermaid源码，真实固定renderer报错，下一轮按诊断修正并取得真实图形；stub错误/SVG不算renderer验收。
3. 先输出不合法合并表格，校验指出具体格/跨度；修正后原图像、子块身份和marks保持。
4. 连续相同错误触发有限停止；换callId/candidateId、重启、断线均不能重置预算；修复链日志证明没有无限模型调用。
5. 修复后仍缺用户要求的表格或图形，inspect真实候选能揭示缺项；模型不能仅用自然语言声明成功。
6. READY后文章被其他会话改动，request的系统诊断回模型而非空白审批；批准期间再冲突则旧批准不能沿用。
7. 用户拒绝后没有同候选再次审批；明确反馈引导才生成新目标修订/新候选。
8. 正式提交丢失响应，Agent只核实原operation，不能进入“改一个字符换ID再写”的纠错分支。

上述工具协议与自修复链仍是设计，当前实现尚未接入。实施需更新目录/ACL/WRITES、任务快照、审批恢复和公开DTO，不能只增加一段system prompt完成交付。

本节及第6节工具分离已完成追加独立builder check，未发现必须补充回答的关键问题。正式2.0.4公共契约核对来自本机Maven Central sources JAR（ConfirmResult、SchemaOnlyTool、ReActAgent），不依赖上游main。文档检查仍为115份、0断链，未运行或声称产品测试通过。
