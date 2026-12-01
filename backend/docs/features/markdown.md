# Markdown 预览与导出

[文档导航](../README.md) · [正文 v4](rich-content.md) · [公开契约](../contracts.md)

Markdown 是交换格式；正文、搜索与历史仍使用经过校验的版本化结构 JSON。转换使用 CommonMark 0.32.0
及同版本删除线、GFM表格与任务列表扩展，语法解析、转义和围栏生成交给库，项目只适配知识库支持的节点。官方 [Release Notes](https://github.com/commonmark/commonmark-java/releases/tag/commonmark-parent-0.32.0)
与 [Parser API](https://javadoc.io/doc/org.commonmark/commonmark/0.32.0/org/commonmark/parser/Parser.Builder.html)
是依赖用法入口。

## 调用流程

1. 登录后 `POST /api/v1/documents/markdown/preview`，JSON体为 `{ "markdown": "# 标题\n\n正文" }`。
2. 从统一 `ApiResponse.data` 读取 `{content,warnings}`
   ，检查转换正文与固定中文告警。预览不创建文档，不修改已有内容、历史或附件，也不访问远程链接和图片。遇到私有资源URI时，会按当前登录账号只读批量查询元数据。
3. 确认后调用已有 `POST /api/v1/documents {title,content}` 创建，或通过带当前 `baseRevision` 的保存接口替换正文。转换不会自动提取标题或替调用方提交。
4. `GET /api/v1/documents/{id}/markdown` 返回 `{documentId,title,revision,markdown,warnings}`
   ；标题单独返回，不注入正文。导出只读取当前账号的活动文档，其他账号、缺失或回收站文档返回404。

所有响应为统一 JSON 包装并禁止缓存。没有新建文件、ZIP、文件系统路径、远程抓取或批量导入接口。调用方可自行把导出文本保存成
`.md`。

## 支持与损失

支持段落、1–6级标题、引用、嵌套无序/有序列表、列表起始号、代码块及单个语言标记、分隔线、安全链接及可选标题、硬换行，以及粗体/斜体/删除线/行内代码、嵌套任务和GFM表格。Markdown语法书写形式和空白会由CommonMark规范化，不能据字符串不相等判断正文丢失。

| 告警 code                | 行为                                                                     |
|--------------------------|--------------------------------------------------------------------------|
| `html_as_text`           | HTML保留为文字，不执行脚本，也不转换为受信HTML                           |
| `image_as_text`          | 图片以可检查的Markdown文字保留，不下载远程字节、不创建附件               |
| `asset_position_as_text` | 资源 URI 的位置或属性不能表示为资源块时，保留原 Markdown 文字            |
| `unsafe_link`            | 不安全链接保留显示文字，不创建可点击的链接节点                           |
| `fence_info_as_text`     | 无法表示的代码围栏信息和源码保留为可检查文字                             |
| `lossy_format`           | 导出遇到空段落、代码换行或其他不能精确保留的文字样式，检查规范化后的结果 |

告警按类型去重，desc为固定中文说明，不携带输入片段或私有地址。任务与表格使用CommonMark官方扩展产生真实原生节点；表格合并格、多块单元格或非标准表头不能由GFM无损表达时，导出保留可读文字并报告lossy_format。颜色、下划线、分栏、折叠、提示种类、布局及HTML/图表专属状态同样显式报告表示损失；不会将HTML作品字节嵌入Markdown执行。

## 私有资源交换

预览现在生成正文 v4，树位于editor，保持原生Tiptap的节点名与marks对象。段落中恰好只有一个图片或链接，且目标为 `asset:<UUID>`
时，分别转换为 `assetImage` 或 `attachment` 块；引用与列表项中的独立段落同样适用。例如：

```markdown
![截图说明](asset:11111111-1111-4111-8111-111111111111)

[附件说明](asset:22222222-2222-4222-8222-222222222222)
```

图片说明和文件链接的显示文字放入alt，附件filename/MIME/size来自当前账号实际元数据；不保留说明上的强调样式。导出由CommonMark图片/链接AST负责转义；没有显示文字的原生附件默认使用真实filename。正文保留不可变元数据声明及资源ID，不保存对象键、下载授权URL或应用凭据。导出只接受当前原生模型，不再保留原型资源或旧caption分支。

混入普通行内、标题等不支持位置的 `asset:` 图片/链接，非法资源 UUID 都以原 Markdown 文字保留，并返回
`asset_position_as_text`。外部图片继续返回 `image_as_text`，不请求图片地址。普通链接仍按安全链接规则处理。

codec.prepare先产生有界的纯AST计划和首现去重资源ID。应用预览用可信 owner 执行一次 `AssetApi.requireOwned` 查询，缺失/他人资源统一404，附件能力关闭503，图片媒体类型不符400；再由计划补齐真实元数据构造合法v4。不会生成占位MIME/大小，不读取S3字节或写入数据库。确认创建/保存时仍重新执行完整资源归属和媒体校验；预览不是提交回执。资源原始下载继续使用鉴权附件接口。

Markdown不保存blockId，重新预览会生成新身份，适合导入或显式整篇替换；不能用导出再导入冒充原有块的精确编辑。空段落、相邻同样式文本分段等编辑器结构并非Markdown的无损能力，调用方需要保留结构化JSON进行精确编辑与历史恢复。

## 限制与验证

输入必填非null、允许空串，最多262144个UTF-16单元；空串产生v4
editor下的一个空段落。拒绝NUL和孤立surrogate；JSON总请求不超过8MiB。CommonMark采用官方解析嵌套限制，解析后再对AST执行深度与节点预算校验，领域v4正文最多深度64、50000节点、1048576文字单元；Markdown预览原文仍保留262144单元上限。超过解析器保护上限的语法可能按库规则当成文字，因此不是任意扩展Markdown的无损承诺。导出转义可能增加长度，不把导入文本上限错误地当成导出字符上限。

[MarkdownCodecFlowTest](../../knowledge/src/test/java/com/donts/backend/knowledge/markdown/MarkdownCodecFlowTest.java)
使用真实CommonMark核对支持结构往返、字面符号转义、围栏、资源块与caption往返、非法资源位置降级、零远程请求、固定降级告警和输入预算；[MarkdownExchangeFlowTest](../../knowledge/src/test/java/com/donts/backend/knowledge/exchange/MarkdownExchangeFlowTest.java)
用Mockito替换外部边界验证身份、无存储预览及导出编排。[RichContentIT](../../backend-app/src/test/java/com/donts/backend/integration/RichContentIT.java)
在专用Testcontainers中验证真正的HTTP/JSONB/搜索/历史恢复。通过情况以本次实际报告为准。
