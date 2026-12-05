# Markdown 预览与导出

[首页](../../../README.md) / [后端文档](../README.md) / 业务专题

> [!NOTE]
> 本文说明知识文档与 Markdown 的预览转换、GitHub Alert 导入映射、私有资源交换及损失告警规则。原生正文结构见 [富文本正文](rich-content.md)，公开契约见 [OpenAPI](../../backend-app/src/main/resources/static/openapi.yaml) 与 [公开契约](../contracts.md)。

Markdown 在本系统中作为交换格式；文档持久化、检索与历史快照均基于经过校验的版本化原生 JSON（`schemaVersion=4`）。解析与渲染采用 CommonMark `0.32.0` 及其官方删除线、GFM 表格与任务列表扩展（[Release Notes](https://github.com/commonmark/commonmark-java/releases/tag/commonmark-parent-0.32.0)、[Parser API](https://javadoc.io/doc/org.commonmark/commonmark/0.32.0/org/commonmark/parser/Parser.Builder.html)），语法转义与围栏生成由库完成，项目仅适配知识库支持的节点集合。

## 调用流程

1. 登录后调用 `POST /api/v1/documents/markdown/preview`，提交 `{ "markdown": "# 标题\n\n正文" }`。
2. 从 `ApiResponse.data` 获取 `{content, warnings}`，检查转换后的 `schemaVersion=4` 正文与固定中文告警。预览不创建或修改文档、历史与附件，也不发起任何远程请求；遇到私有 `asset:<UUID>` URI 时按当前登录账号只读批量查询元数据。
3. 确认后调用 `POST /api/v1/documents`（`{title, content}`）新建文档，或携带当前 `baseRevision` 调用保存接口替换正文；预览不会自动提取标题或提交落库。
4. 导出调用 `GET /api/v1/documents/{id}/markdown`，返回 `{documentId, title, revision, markdown, warnings}`；标题单独返回，不拼入正文。仅允许读取当前账号的活跃文档，外归属、缺失或回收站文档返回 404。

全部接口返回统一 JSON 包络并设置 `Cache-Control: no-store`。

## 支持语法、GitHub Alert 导入与损失告警

导入与导出支持段落、1–6 级标题、引用、嵌套无序/有序列表与编号起点、代码块及单个语言标识、分隔线、安全链接及可选标题、硬换行、粗体/斜体/删除线/行内代码、嵌套任务列表以及 GFM 表格。书写细节与空白会按 CommonMark 规范化。

### GitHub Alert 导入映射

解析引用块（`BlockQuote`）时，若首段以无样式纯文本标记 `[!NOTE]`、`[!TIP]`、`[!IMPORTANT]`、`[!WARNING]` 或 `[!CAUTION]`（忽略大小写）开头，且标记后紧跟空白字符、换行、`hardBreak` 或段尾，则自动转换为原生 `callout` 提示块：

- `[!NOTE]` → `callout(kind="note")`
- `[!TIP]`、`[!IMPORTANT]` → `callout(kind="tip")`
- `[!WARNING]`、`[!CAUTION]` → `callout(kind="warning")`

转换时剥离首段开头的标记与紧随分隔空白或硬换行，保留同行剩余内容及后续子块；若引用块仅含标记，则生成一个空段落。不满足分隔条件的引用保持为普通 `blockquote`。导出时，原生 `callout` 降级为普通引用块并记录 `lossy_format` 告警。

### 固定告警编码

| 告警 `code` | 行为 |
| --- | --- |
| `html_as_text` | 原始 HTML 降级为文本，不执行脚本，也不转为受信 HTML |
| `image_as_text` | 外部图片保留为可检查的 Markdown 文字，不拉取远程字节，不创建附件 |
| `asset_position_as_text` | `asset:` URI 位于不支持的位置或格式非法时，保留原 Markdown 文字 |
| `unsafe_link` | 不安全链接仅保留显示文字，不生成可点击链接 |
| `fence_info_as_text` | 无法表示的代码围栏信息与源码保留为可检查文本 |
| `lossy_format` | 导出遇到空段落、代码内换行、提示块、合并单元格、分栏、折叠、颜色或其他无法无损表达的结构 |

告警按 `code` 去重，描述为固定中文，不夹带输入片段或私有地址。表格合并格、多块单元格或非标准表头导出时保留可读文字并报告 `lossy_format`；颜色、下划线、分栏、折叠、布局以及 HTML/图表专属状态同样显式报告损失，不会把 HTML 作品字节嵌入 Markdown 执行。

## 私有资源交换

独立段落内仅包含单个图片或链接，且目标为 `asset:<UUID>` 时（引用与列表项中的独立段落同样适用），预览将其转换为 `assetImage` 或 `attachment` 块：

```markdown
![截图说明](asset:11111111-1111-4111-8111-111111111111)

[附件说明](asset:22222222-2222-4222-8222-222222222222)
```

图片说明与链接文本写入 `alt`（不保留说明上的行内样式），`filename`、`mimeType` 与 `size` 由服务端按当前账号真实元数据补齐；导出时无显示文本的附件默认使用 `filename`。正文仅保存资源 ID 与不可变元数据声明，不保存对象键、签名 URL 或凭据。混入行内或标题的 `asset:` 引用与非法 UUID 保留为原文并报告 `asset_position_as_text`。

预览先解析纯 AST 计划并去重收集资源 ID，再通过 `AssetApi.requireOwned` 一次批量查询元数据（缺失或越权返回 404、附件关闭返回 503、图片 MIME 不符返回 400），不读 S3 字节，不写库；最终确认创建或保存时仍会重新执行归属与媒体校验。

Markdown 不携带 `blockId`，每次预览都会分配新的块身份，适合导入与整篇替换，不用于保留既有块身份的精确局部编辑。

## 容量限制与验证

Markdown 输入必填非 `null`、允许空串（生成 `schemaVersion=4` 下含单个空段落的文档），上限 `262,144` 个 UTF-16 码元，拒绝 `NUL` 与孤立 surrogate；HTTP JSON 请求体上限 8 MiB。CommonMark 解析后再对原生树校验 v4 预算（深度 64、50,000 节点、1,048,576 文字码元）。导出转义可能增加长度，不以导入上限约束导出结果。

- 单元测试：[MarkdownCodecFlowTest](../../knowledge/src/test/java/com/donts/backend/knowledge/markdown/MarkdownCodecFlowTest.java)（含往返、转义、GitHub Alert 映射、资源块与降级告警）与 [MarkdownExchangeFlowTest](../../knowledge/src/test/java/com/donts/backend/knowledge/exchange/MarkdownExchangeFlowTest.java)。
- 集成测试：[RichContentIT](../../backend-app/src/test/java/com/donts/backend/integration/RichContentIT.java) 在独立 Testcontainers 环境中验证真实 HTTP、JSONB 持久化、搜索投影与历史恢复。
