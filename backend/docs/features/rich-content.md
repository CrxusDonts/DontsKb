# 原生富文本正文

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明知识库唯一权威正文协议（`schemaVersion=4` 原生 Tiptap 节点对象树）、全篇预算、资源投影与链接安全规则。架构决策见 [ADR 0011](../decisions/0011-content-node-objects.md) 与 [ADR 0012](../decisions/0012-native-content-only.md)，公开契约见 [公开契约](../contracts.md)。

当前唯一支持的正文协议为 `{schemaVersion: 4, editor: ...}`，拒绝其他版本号以及已移除的 `root` 字段（即使显式为 `null`）。`DocumentContent` 构造参数为 `(int schemaVersion, EditorNode editor)`，仅接受版本 4 并执行全套原生正文校验。

## 版本 4 原生编辑器对象模型

正文结构对齐前端 Tiptap 编辑器（`schemaVersion=4`），`editor` 直接保存原生 `{type, attrs, text, content, marks: [{type, attrs}]}`：不将链接 mark 拆成节点、不重命名 `attachment`、不剥离 `attrs` 中的 `null` 或默认值。

- **类型化节点对象**：领域 `editor/model` 按 `text`、`list`、`table`、`layout`、`media` 分包。`EditorNode` 为公共行为接口，`type()` 返回带稳定 `code` 与中文 `desc` 的 `EditorNodeType`；28 种具体节点均为不可变 record 与类型化属性对象（例如 `HeadingNode` 保证标题与行内子结构，`TableNode` 保证表格矩形覆盖与列宽，媒体节点声明资源用途与文本投影），领域内不存放通用 `Map<String, Object>`。
- **属性与协议边界**：`FieldValue<T>` 精确区分属性键缺失与显式 `null`。`TiptapNodes` 作为公开协议构造与属性投影边界，负责字符串 `code` 与枚举互转、未知键拦截与精确类型校验；领域与适配器内部全部以枚举比较，仅 JSON 序列化输出 `getCode()`。
- **JSON 适配**：HTTP 与 JSONB 共享唯一不可变 `JsonUtils`；`ContentJsonModule` 通过 Jackson 模块机制注册原生序列化/反序列化器。解码先执行有界后序形状检查再构造具体节点，拒绝未知字段、错误标量及超深树，领域层不依赖 Jackson 或 HTTP 框架。
- **全篇规则**：`EditorContent` 负责全篇预算、`blockId` 全局唯一、资源总数上限与分栏嵌套限制；局部结构、文本投影与资源提取委派给各具体节点。

## 支持节点、样式与容量预算

- **块与内联**：完整支持段落、标题、引用、无序/有序列表、代码块、分隔线、嵌套任务列表、表格及合并单元格、`callout`、`details`、分栏、内部链接、图片、附件、HTML 作品与图表。所有可寻址节点（含表格行/格、分栏与折叠内部节点）具备全篇唯一 `blockId`。行内 marks 支持 `bold`、`italic`、`strike`、`underline`、`code`、`link`、`highlight` 与 `textColor`（颜色按固定调色板校验，`code` 不与其他 mark 共存）。`details` 保持 `summary + content` 结构且不持久化展开状态；分栏仅允许 2 或 3 列、比例在 `15..85` 且总和为 `100`，禁止嵌套分栏。
- **表格与媒体声明**：表格上限 `100×100`，完整保留 `colspan`/`rowspan`、`colwidth` 与对齐属性，拒绝覆盖重叠、缺格、越界跨度与列宽不一致。资源节点保留 `filename`/`mimeType`/`size`：图片附带 `alt`，HTML 作品附带 `title`/`caption`/`height`/`externalResources`，图表附带成对且互异的 `sourceAssetId` 与 `previewAssetId`。正文仅持有私有附件引用，不内联可执行 HTML 或签名 URL。
- **全篇预算**：深度 `0..64`、最多 `50,000` 个节点、`1,048,576` 个 UTF-16 文字码元（含 `text` 与 `alt`/`filename`/`title`/`caption`/`label`/`language`，不含资源或块 ID）、最多 `100` 个唯一资源；HTTP 请求 JSON 上限 `8 MiB`。所有文本与属性拒绝 `NUL` 与孤立 surrogate，校验使用显式有界栈，表格占用矩阵先检 `100×100` 再分配。

## 资源用途与文本投影

- `nativeAssetReferences()` 保留每处引用的 `assetId`、来源 `blockId`、用途（`image`、`attachment`、`html_embed`、`diagram_source`、`diagram_preview`）及声明元数据。应用保存入口调用一次 `AssetApi.requireOwned` 批量核验归属，再比对声明元数据与不可变附件记录是否一致（图片走安全图片白名单，HTML 须为 `text/html` 且 ≤ 5 MiB，图表源码须为 `text/plain`、预览须为 `image/png`），数据库事务内不读取 S3 字节。
- `assetReferences()` 生成按首次出现顺序去重的资源 ID 列表，并将图片与图表预览标为 `image=true`，供当前与历史资源引用外键表统一保护。
- 文本投影纳入内部链接 `label`、图片 `alt`（空时回退 `filename`）、附件 `filename`、HTML 的 `title`/`caption`/`filename` 及图表 `title`，表格格间以 Tab 分隔、块间换行，不索引资源 ID、对象键或 MIME。
- [V1 初始 schema](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 对文档表与历史快照表的数据库约束均强制仅接受 `schemaVersion=4` 原生正文。

## 链接安全

`ContentLinkRules.isSafeHref` 统一校验链接安全：仅放行合法 `http`/`https`、`mailto` 与受限内部文档路径；拒绝脚本协议、`data`/`file`、协议相对路径、带凭据 URL、原始空白/控制符、`NUL` 与孤立 surrogate。原生 `link` mark 额外校验内部 `block` 查询参数；校验全程不发起网络请求。

## 回归测试入口

- [NativeEditorFlowTest](../../knowledge/src/test/java/com/donts/backend/knowledge/editor/NativeEditorFlowTest.java)：完整原生 fixture 逐字段往返、结构/属性/mark 异常、表格几何、预算与资源用途校验。
- [ContentNodeObjectsTest](../../knowledge/src/test/java/com/donts/backend/knowledge/editor/ContentNodeObjectsTest.java) & [NodeBehaviorGroupsTest](../../knowledge/src/test/java/com/donts/backend/knowledge/editor/NodeBehaviorGroupsTest.java)：具体节点对象构造、局部结构拒绝与表格/资源行为。
- [ContentBoundaryTest](../../knowledge/src/test/java/com/donts/backend/knowledge/content/ContentBoundaryTest.java) & [NativeContentContractTest](../../knowledge/src/test/java/com/donts/backend/knowledge/content/NativeContentContractTest.java)：全篇预算、链接安全、非 4 版本及 `root` 字段拒绝。
- 真实 HTTP、JSONB、历史快照与修订冲突在 `-Pintegration` 集成测试（如 `RichContentIT`）中验证。
