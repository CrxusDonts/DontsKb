# 内容定义与分层校验

[首页](../README.md) / [文档中心](README.md) / 架构与公开契约

## 为什么浏览器里是 10，发给 Java 却是 4

同一篇文章可以同时出现下面几个数字。假设你正在修改 [Pi Agent 笔记](examples/pi-agent-loop.md)的第 8 版。

| 数字 | 谁使用它 | 改完一句话会怎样 |
| --- | --- | --- |
| `contentSchemaVersion = 10` | [本地编辑器](../packages/editor/src/content-schema-version.ts)用它判断能否读写草稿 | 仍为 10。碰到更高版本的草稿，保留原件 |
| `content.schemaVersion = 4` | [Web 适配器](../apps/web/src/features/documents/document-contract.ts)与 [Java 正文契约](../backend/docs/features/rich-content.md)约定的传输格式 | 仍为 4，`content.editor` 中的文本发生变化 |
| `baseRevision = 8` | 服务器用它判断这次写入是否基于最新内容 | 成功后文章进入第 9 版。若其他设备抢先提交，返回修订冲突 |

[完整保存请求](document-save.md#同一台电脑连续写两次)展示了这些字段的位置。定位一个段落还需要 `blockId`。如果只调整段落里的文字，保留它的 ID 能让原来指向这一段的链接继续工作。

## 职责

| 入口 | 负责什么 |
| --- | --- |
| `createContentExtensions` | 按版本构建节点结构、允许属性、默认值和 marks 的权威 schema |
| [content-definitions.ts](../packages/editor/src/content-definitions.ts) | 节点专属属性规则、文本输出、搜索角色和资源引用字段；复用既有属性解析器 |
| [content-validation.ts](../packages/editor/src/content-validation.ts) | 将 schema 与节点规则组合为属性、子树和全文校验，输出结构化问题 |
| [content-schema-version.ts](../packages/editor/src/content-schema-version.ts) | 当前版本解析与不支持版本拒绝，复用全文校验 |
| [content-operations.ts](../packages/editor/src/content-operations.ts) | 在副本上执行批次，最终校验，保持块身份和失败原子性 |
| API 持久化边界 | 验证当前工作区的资源可用性、修订与事务一致性；从最终正文生成所有投影 |

节点定义表补充语义，不建立第二套结构 schema。Markdown 编解码和浏览器 NodeView 继续位于各自边界，不能把浏览器交互扩展混进内容校验。

## 可组合校验

以下函数从 `@dontskb/editor` 导出，默认使用当前内容版本，也接受显式版本。返回空数组表示该层次通过；不修改输入。

- `validateContentAttributes(type, attrs, version?)`：检查一个节点的**完整属性集合**，不检查子节点。修改单个属性时先与现有属性合并，确保图片元数据和图表成对引用等约束仍成立。
- `validateContentNode(node, version?)`：检查独立节点及子树，包括其内部 blockId 唯一性；不能证明它能插入任意父节点，也不能检查子树外的重复 ID。
- `validateDocumentContent(document, version?)`：检查根节点、全局 ID、分栏、表格、marks 和最终结构。

问题包含 `code`、`path`、`message` 和可用时的 `blockId`。path 是字段与数组下标组成的数组，例如 `['content', 0, 'attrs', 'widthPercent']`。跨字段规则可能指向整个 attrs；底层结构无法精确定位时指向相应节点或根，不能假定每个错误都有单独字段。

本地批量变更的内容错误可能带有 `issues`。服务端返回的错误码与字段请查[公开契约](../backend/docs/contracts.md)。

`parseEditorDocument` / `parseVersionedDocument` 保留抛错接口。内容错误为 `ContentValidationError`，携带同一份 issues；未来版本仍使用既有不支持版本错误，保证草稿恢复能保留未知内容。

局部校验不是授权证明，也不保证后续提交成功。资源 active/工作区检查和 revision 检查依然在服务器提交边界执行，不能被本地校验或预览替代。

## 能力描述

`getContentCapabilities(version?)` 返回对应版本的节点、属性和默认值、结构表达式、可定位/搜索角色及资源引用字段。结构和默认值直接从版本化 schema 读取，返回值与内部定义隔离。

这是一份内部可查询的结构说明，不是完整 JSON Schema，也不包含每个属性的值域。属性是否合法仍以校验函数为准。`blockId` 标记为不可变；带 null 默认值的资源字段并不意味着该默认实例可直接持久化。没有新增 HTTP 能力发现接口。

## 图片与 draw.io

图片的展示属性和文件元数据沿用现有解析规则。图表遵循源文件与预览同时为空或同时存在、且两者不可为同一资源的规则。资源提取由节点定义的引用字段统一驱动，全文与搜索文本同样从定义读取；内部链接和换行在全文与搜索中的既有差异按原规则保留。

共享校验层不直接编辑 draw.io XML 内部元素，也不负责图表渲染或源与预览之间的视觉一致性核对；富媒体业务操作在校验通过后转换为原子内容变更提交。

标题块 `heading` 的 `level` 只接受整数 1 至 6，省略时沿用默认等级。属性补丁、结构化内容与 Markdown 转换均通过共享内容校验，不对历史快照做批量改写。

## HTML 内容

`htmlEmbed` 是原子块，包含 `blockId`、`assetId`、`filename`、`mimeType: "text/html"`、`size`、`title`、`caption`、`height` 和 `externalResources`。HTML 为有效非空 UTF-8，最大 5 MiB；标题 1–200 字、说明最多 2000 字（省略或 null 表示没有说明）、高度 280–960（默认 420），默认加载声明的外部资源。资产原字节不可变，编辑替换会产生新的引用；仅标题、说明、高度与资源开关修改不改变原文件。

工作区 HTML 预览、公开博客正文及其放大视图中的 HTML 作品可以通过 CSS `@media (prefers-color-scheme: dark)` 或 JavaScript `matchMedia('(prefers-color-scheme: dark)')` 感知所属页面的实际外观。页面选深色或浅色时，作品随页面切换；页面选跟随系统时，作品随系统切换。切换外观不会重新加载作品，具体颜色由 HTML 作者定义。

资源投影引用 `assetId`，服务器事务校验资产 active、工作区归属及 filename/MIME/size 一致性；历史和成功回执继续保护旧资产。全文/搜索只索引标题、说明、文件名，不执行或索引 HTML 脚本。

Markdown 以 `dontskb-html` fenced JSON 指令交换，字段为 `source`（资源映射路径）、`title`、`caption`、`height`、`externalResources`。普通 `html` fence 保持代码块。源资源无法映射时保留指令代码并返回转换告警，ZIP 导入在缺源或错误 MIME 时拒绝该导入。

## 特殊块排版

`codeBlock`（包括 Mermaid）和 `htmlEmbed` 支持 `widthPercent`（整数 20–100，默认 100）和 `alignment`（left/center/right，默认 left），复用图片与 Draw.io 的排版规则。HTML 高度仍为 280–960；拖动只改变展示属性，不修改源码或资产字节。HTML 的 `dontskb-html` Markdown 指令保留这两个可选属性；普通代码/Mermaid 的 Markdown 导出保留源码并提示省略展示排版。

## 特殊块外框高度

`assetImage`、`diagram`、`codeBlock`（包括 Mermaid）和 `htmlEmbed` 支持可选的 `blockHeight`，取值为整数 160–1600 CSS px，`null` 或省略表示自动高度。固定高度包含整个外框的标题栏、预览、说明和边框；`widthPercent` 与 `alignment` 沿用原契约。改变显示尺寸时保留块 ID 和资源引用，已有历史快照保持原样。

Mermaid 在固定高度块中按可用内容区的宽高等比缩放，完整显示图表；调整外框尺寸会同步调整图表，编辑与浏览视图一致。自动高度仍采用有界预览，放大查看可单独切换缩放比例。

HTML 原有 `height` 仍表示自动布局中的预览高度（280–960，默认 420）；固定外框不改写该值。资源替换只更新资源元数据，保留宽度、对齐和 `blockHeight`。Web 和 Flutter 正文中的作品首次接近视口时加载，滚出再滚回会保留同一个运行实例。关闭文档、更换作品或会话失效时释放该实例。HTML 的 `dontskb-html` 指令往返可选 `blockHeight`；普通代码/Mermaid、图片与 Draw.io 交换表示保留源码或资源引用，并对无法保留的固定高度返回 `LOSSY_FORMAT` 告警。公开博客保留图片、Draw.io 和代码/Mermaid 的外框尺寸；图片完整适配，源码在内容区滚动，HTML 作品随快照嵌在原块位置，保留标题、说明和尺寸。作品在隔离框架中运行。公开快照支持内嵌资源，原文件下载需由作者单独选择。

## 页面链接投影

`extractInternalDocumentLinks(document, { appOrigin })` 同时提取 `internalLink` 节点和普通 `link` mark。普通链接支持 `/documents/<uuid>` 相对路径，以及与 `appOrigin` 同源的绝对 HTTP(S) 地址；`?block=` 保留目标段落。带 URL 用户凭据、不同源、无效 UUID 或其他路由的地址不会计入。没有配置 origin 时只识别相对链接及结构化节点，不猜测绝对链接的归属。

引用按目标页面、最近来源文本块、目标段落去重；链接 label、文本样式和正文 JSON 原样保留。保存、导入、恢复历史、Agent 与收集整理写入共用事务投影。反向链接 API 可返回 `sourceExcerpt`，提供来源段落的简短上下文；授权仍限定当前工作区的正常页面。

## 未命名页面的导航摘要

公开页面树与导航列表可返回 `previewText`，它是现有持久化正文文本投影的有界前缀（最多 512 字符），按文档和工作区匹配，仅用于未命名页面的显示标签。Web 优先使用已有正文缓存中的首个非空文本块，否则从摘要首个非空行提取首句并将显示长度限制为 40 码点；无投影或正文为空时仍显示“未命名页面”。树、最近访问、收藏与父路径均复用列表摘要，不为每个页面额外请求完整正文。正式 `title`、树排序、正文 JSON 与历史不受显示标签影响。

## 受控可视化块与 GitHub 提示块导入

Web 编辑器与 Flutter 内嵌编辑器共用斜杠菜单及插入事务。在空段落选择可视化模板会保留原块 ID。在已有文字旁选择时，会保留原段落并另插模板，撤销一次可恢复命令。图片与附件选择器记录发起命令的位置及原文，取消选择或目标已失效时保留正文。

Web、内嵌编辑器和公开博客使用 `@dontskb/editor/rich-blocks` 解析可视化数据。Flutter Agent 保留原生渲染，并以[共享样例](../packages/editor/tests/fixtures/rich-blocks-v1.json)核对有效、无效输入。


在不升级 Tiptap 正文 schema 版本或数据库表结构的前提下，复用 `codeBlock` 承载受控可视化块：
- v1 严格 JSON 可视化负载（`dontskb-chart` / `dontskb-metrics` / `dontskb-timeline` / `dontskb-tabs`）：
  - `dontskb-chart`：`type` 为 `bar` / `horizontal-bar` / `line` / `pie`，可选 `title` / `subtitle` / `unit`，支持单系列 `data`（1–24 项）或多系列 `categories` + `series`（1–6 组，仅 `bar`/`line`）。
  - `dontskb-metrics`：可选 `title` / `subtitle` / `columns`（2/3/4）及 `items`（1–12 项，含 `label`、`value`、可选 `delta` / `trend` / `note`）。
  - `dontskb-timeline`：可选 `title` / `subtitle` 及 `items`（1–20 项，含 `title`、可选 `time` / `summary` / `tag` / `status`）。
  - `dontskb-tabs`：可选 `title` 及 `tabs`（1–8 项，含 `label`、可选 `summary` / `items` / `body`）。
- 受控 Markdown 大纲负载（`dontskb-mindmap`）：
  - 源码采用人眼可读的 Markdown 大纲（`#` 根节点、`##` 一级分支、两空格缩进 `-` 子节点，紧跟节点下用 `>` 记录简短备注；可选首行 frontmatter `---\nlayout: right|left|both\n---`，默认 `right` 省略）。单图上限 64 KiB、250 个节点、10 层深度；非流式模式下遇到无前缀普通非空行返回带行号的解析错误并保留源码可见，绝不静默丢字。
  - Web 编辑器与 Flutter 内嵌编辑器按需懒加载 `mind-elixir` 提供画布直接编辑（键盘流、拖拽重排、移动端触控编辑条、节点备注与全屏编辑弹窗），画布撤销统一收口到外层 ProseMirror 历史栈，Web 编辑器另支持基于数据模型的纯矢量 SVG 导出；公开博客按需以独立蓝灰体系只读渲染，Web 与 Flutter Agent 对话支持流式渐进渲染。

Web 编辑器/只读正文、个人助手对话及公开博客（共用 DOM 渲染器 `packages/editor/src/browser/rich-block-renderer.ts` 与按需思维导图适配器 `packages/editor/src/browser/mindmap-adapter.ts`）均采用受控纯 React/DOM/SVG 渲染，不执行任意 HTML 或脚本；数据无效时保留可读源码与格式提示。Markdown 导入（Java `NativeMarkdownImport` 与 `@dontskb/editor`）同时识别块引用首段的 GitHub Alert 语法 `> [!NOTE]`、`> [!TIP]`、`> [!WARNING]`（以及 `[!IMPORTANT]` → `tip`、`[!CAUTION]` → `warning`）并转换为原生 `callout` 节点，普通引用保持不变；公开博客样式同步兼容 `aside[data-kind]`。
