---
name: dontskb-documents
description: 在 DontsApp 创建、局部编辑或组织正式文章。适合将内容写为页面、使用受控可视化块（思维导图、图表、指标卡、时间线、标签页）与 HTML 作品、修订指定段落、移动页面或恢复指定历史版本。
---

# 写入正式文章

新文章先用 `dontskb docs preview-markdown --file "$FILE"` 转换一次，检查回执中的告警，把 `data.content` 原样保存到本次任务的私有 JSON 文件。执行 `dontskb docs create --title "$TITLE" --file content.json --operation-id "$OP"`，有明确父级时传 `--parent-id`。保留回执中的文章 ID。创建响应丢失时用同一份 JSON、同一操作号和其余原参数重试。

改现有文章时，优先用上下文中已确认的目标。只有标题或正文线索时，用 `dontskb search "$QUERY" --scope documents` 找文章。用 `dontskb docs read "$DOC" --view outline` 定位段落，从大纲取得块 ID。仍有多个目标符合时，列出区别请用户选择。

用 `dontskb blocks get "$DOC" --block-id "$BLOCK"` 核对原生块与当前修订。缺少字段说明时按操作查，例如 `dontskb schema edits --operation replace_text`。下面的局部替换只允许命中一次，把块和文字换成实际读到的值。

```json
[{"type":"replace_text","blockId":"已有块的ID","text":"现有文字","replacement":"新文字","expectedOccurrences":1}]
```

```bash
dontskb changes prepare "$DOC" --base-revision "$REV" --file edits.json --out prepared.json
```

`prepare` 已返回预览，核对目标、修订、变化块和告警。参数错误按 `error.path` 修正对应字段。重新接手一份计划、需要复核时再用 `dontskb changes preview --file prepared.json`。

用户只要草稿或预览时停在提交前。已授权保存时运行 `dontskb changes commit --file prepared.json`，凭回执说明生效修订。修订冲突时重新读取并准备。结果未知时保留原文件，按 `retryable` 和 `nextAction` 处理。不要把 Markdown 阅读视图整篇写回，以免损失布局、批注定位或媒体属性。

移动页面前用 `docs tree` 核对目标父级和顺序。恢复旧版本时用 `docs versions` 定位历史修订、`docs version` 核对内容，再按用户指定的版本和当前基础修订调用 `docs restore-version`。

## 正文富块与媒体语法

仅在确实提升清晰度时按需使用富块，不堆砌装饰：

- **常规与提示块**：流程/架构用 `mermaid` 代码块；提示块用 `> [!NOTE]`、`> [!TIP]`、`> [!WARNING]`（`IMPORTANT`、`CAUTION` 同效）；对比用 GFM 表格。正文未启用 LaTeX/KaTeX，公式用行内代码或纯文本表示；Markdown 同一行避免成对 `~` 以免误触发删除线。
- **受控可视化块**（复用 fenced `codeBlock`，`docs preview-markdown` 与 `changes` 的 `codeBlock` 节点均适用）：
  - `dontskb-mindmap`（受控 Markdown 大纲，禁止混入无前缀普通正文行；单图上限 64 KiB、250 节点、10 层）：用 `# 根节点`、`## 一级分支`、两空格缩进 `- 子节点` 表示层级，紧跟节点下用 `> 简短备注` 记录要点；可选首行 frontmatter `---\nlayout: right|left|both\n---`（默认 `right` 可省略）。
  - `dontskb-chart`（严格 JSON，双引号键、无注释/尾逗号）：`type:"bar"|"horizontal-bar"|"line"|"pie"`、`title?`、`subtitle?`、`unit?`、`data:[{label,value,note?}]`（1–24 项）或 `categories:[],series:[{name,values:[]}]`（1–6 组，仅 `bar`/`line`）。
  - `dontskb-metrics`（严格 JSON）：`title?`、`subtitle?`、`columns?:2|3|4`、`items:[{label,value,delta?,trend?:"up"|"down"|"neutral",note?}]`（1–12 项）。
  - `dontskb-timeline`（严格 JSON）：`title?`、`subtitle?`、`items:[{time?,title,summary?,tag?,status?:"done"|"active"|"upcoming"}]`（1–20 项）。
  - `dontskb-tabs`（严格 JSON）：`title?`、`tabs:[{label,summary?,items?:[],body?}]`（1–8 项）。
- **嵌入式 HTML 作品（`htmlEmbed`）**：先运行 `dontskb assets upload diagram.html --mime-type text/html` 上传（UTF-8、最大 5 MiB；建议用 `@media (prefers-color-scheme: dark)` 适配明暗主题），再通过 `changes` 的 `insert_blocks` 插入 `type: "htmlEmbed"` 节点（`attrs` 含 `blockId`、`assetId`、`filename`、`mimeType: "text/html"`、`size`、`title`、`caption`、`height` 280–960、`externalResources`；`filename`/`mimeType`/`size` 须与上传回执一致）。替换已有图片、附件、图表或 HTML 块引用优先使用 `dontskb media prepare`。
