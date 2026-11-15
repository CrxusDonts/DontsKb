# 原生富文本正文

[文档导航](../README.md) · [公开契约](../contracts.md)

当前唯一正文协议是 `{schemaVersion:4,editor:...}`。原型 v1–v3 和 root 字段已删除；即使 root 显式为 null
也拒绝。DocumentContent 仅校验当前版本并提供正文行为，不执行历史格式分派。

## 版本4原生编辑器

正式客户端的正文语义匹配现有 Tiptap schema10，公开版本号为本系统v4。`editor` 直接保存原生
`{type,attrs,text,content,marks:[{type,attrs}]}`；不把链接mark转换成节点，不重命名attachment，不剥除null/default属性。`root`
不属于协议，不能提供。DocumentContent 的构造参数为 `(int schemaVersion, EditorNode editor)`，仅接受版本4。

领域 `editor/model` 按 text、list、table、layout、media 功能分包，`EditorNode` 是公共行为接口，`type()`返回具有稳定code与中文desc的
`EditorNodeType`；28种具体节点使用不可变 record 和类型化属性值。`HeadingNode`保证标题与行内子结构，`TableNode`
保证表格覆盖及列宽，媒体节点声明局部资源用途并提供文本投影。节点不存放`Map<String,Object>`，也没有按字符串取属性的领域入口。

`FieldValue<T>`保留属性键的缺省与显式null，整数属性使用Integer/Long，集合在构造时复制。`TiptapNodes`
是公开协议构造及属性投影边界，负责原生字符串code与节点枚举的转换、未知键拒绝及精确类型转换，不能代替节点执行结构规则。领域与适配器内部的节点类型比较使用枚举，只有JSON协议输出
`getCode()`；不能把枚举常量名写入JSON。普通收集业务直接构造具体节点；Markdown与ZIP重映射作为格式适配可使用该边界。EditorMark继续使用经过严格校验的mark属性；本次节点重构没有建立多态mark体系。

`EditorContent`仅检查全篇预算、blockId唯一、资源总量和分栏祖先约束，文本与资源投影委派节点。`DocumentContent`
不再保留原型树、LegacyContent或版本分派，资源与文本投影只处理原生节点。

HTTP与JSONB仍使用唯一不可变`JsonUtils`配置；`ContentJsonModule`
通过Jackson官方模块发现机制注册原生协议serializer/deserializer，不创建另一套mapper。解码先用有界后序遍历检查协议形状，再构造具体节点，拒绝未知字段、错误标量/集合和超深树。领域不依赖Jackson、HTTP或编辑器框架。attrs内部显式null、默认值与空集合保持；节点顶层可选字段为null时沿用原有NON_NULL策略省略，不新增缺省与顶层null的区分。

完整支持段落/标题/引用/列表/代码/分隔线、嵌套任务、表格及合并格、callout、details、分栏、内部链接、图片、附件、HTML作品与图表。所有可寻址角色（包括表格行格、分栏与折叠内部节点）都有全篇唯一blockId。行内样式包括bold、italic、strike、underline、code、link、highlight和textColor；颜色按编辑器固定调色板校验。代码样式不能与其他mark共存。details保持summary+content结构，展开状态不持久化；分栏仅2/3列，比例15..85且总和100，不允许分栏嵌套。

表格最多100行、100列；colspan/rowspan、colwidth和align原样保留，拒绝覆盖重叠、缺格、越界跨度和列宽不一致。代码语言、文字对齐、图片/代码/图表/HTML的宽度对齐和块高度均保留。资源块声明filename/mimeType/size；图片还有alt，HTML有title/caption/height/externalResources，图表有sourceAssetId/previewAssetId且两者成对、不同。HTML仍是私有附件资源，正文不携带可执行HTML或授权URL。

v4预算单独为根深度0至64、50000节点、1048576个UTF16文字单元与100个唯一资源，能够容纳100×100每格带段落和文字的真实表格。文字预算包含text及alt/filename/title/caption/label/language，不包含资源或块身份。请求JSON预算8MiB由HTTP层另行约束。text及文字属性拒绝NUL/孤立surrogate。校验采用显式有界栈，表格占用图先限定100×100再分配。

`nativeAssetReferences()`
保留每次引用的assetId、来源blockId、用途与声明元数据。用途为image、attachment、html_embed、diagram_source、diagram_preview；应用保存入口只做一次listOwned批量归属查询，然后校验每个引用声明的filename/MIME/size与不可变资源元数据一致。图片沿安全图片白名单，HTML必须text/html且不超过5MiB，图表源必须text/plain、预览必须image/png。没有S3读取进入数据库事务。
`assetReferences()`继续生成首现ID去重列表，图片和图表预览映射image=true，因此现有当前/历史资源FK投影继续保护所有用途。

v4文本投影包含内部链接label、图片alt（为空回退filename）、附件filename、HTML的title/caption/filename和图表title；表格格间tab、块间换行，不索引资源ID、对象地址或MIME。此投影不替代原生树；Markdown是另行适配的交换格式。

[NativeEditorFlowTest](../../knowledge/src/test/java/com/donts/backend/knowledge/editor/NativeEditorFlowTest.java)
覆盖完整原生fixture逐字段JSON与null往返、结构/属性/mark错误、表格几何、预算与资源用途；fixture由现有编辑器真实ProseMirror
schema校验并经toJSON生成。原编辑器只新增契约fixture与测试，没有修改渲染或节点行为。当前 [V1 基线](../../backend-app/src/main/resources/db/migration/V1__initial_schema.sql) 的当前文档与历史快照约束只接受原生协议。原 V19 对原型数据拒绝并回滚的行为属于历史迁移背景；当前 V1 只用于空库，不提供原型数据的自动转换、删除或旧链升级。实际HTTP、JSONB、历史和修订冲突证据由集成验收单独提供。

## 对象模型重构的回归证据

[重构设计](../superpowers/specs/2026-11-07-content-node-objects.md)
与[实施计划](../superpowers/plans/2026-11-07-content-node-objects.md)
记录职责边界。[ContentNodeObjectsTest](../../knowledge/src/test/java/com/donts/backend/knowledge/editor/ContentNodeObjectsTest.java)
固定协议产生具体对象、节点独立拒绝错误子结构及严格输入；[NodeBehaviorGroupsTest](../../knowledge/src/test/java/com/donts/backend/knowledge/editor/NodeBehaviorGroupsTest.java)
覆盖直接构造、表格和资源行为；[ContentBoundaryTest](../../knowledge/src/test/java/com/donts/backend/knowledge/content/ContentBoundaryTest.java)
覆盖整篇预算、资源和链接安全；[NativeContentContractTest](../../knowledge/src/test/java/com/donts/backend/knowledge/content/NativeContentContractTest.java)
验证原型/未知版本及root字段被拒绝，并验证原生JSON往返。原有完整fixture、资源用途与Markdown/交换测试继续保留。测试定义不等于本次执行通过，结果见对应验收记录。

## 链接安全

`ContentLinkRules.isSafeHref` 承载原型类型删除后仍有价值的链接安全规则。接受合法 HTTP(S)、mailto
和受限的内部文档路径；拒绝脚本、data/file、协议相对路径、带凭据地址、原始空白/控制符、NUL及孤立surrogate。原生link
mark另校验内部block查询参数并保留安全目标。链接校验不请求网络，Markdown降级不能放宽权威正文规则。

协议收敛依据见 [ADR 0012](../decisions/0012-native-content-only.md)，此前文档与验收记录中的旧格式说明仅为历史背景。
