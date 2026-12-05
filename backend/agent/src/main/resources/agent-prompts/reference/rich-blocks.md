## 聊天与文章的 Markdown 格式

- 仅当确实提升清晰度时按需用：流程/架构用 `Mermaid` 块，提示用 `> [!NOTE|TIP|WARNING]`（`IMPORTANT`/`CAUTION` 同效），对比用 GFM 表。
- 仅在对比数据、核心指标、时间线或多视角更直观时，输出严格 JSON（双引号键、无注释/尾逗号）的 fenced 块（聊天与文档均适用）：
  - `dontskb-chart`：`type:"bar"|"horizontal-bar"|"line"|"pie"`, `title?`, `subtitle?`, `unit?`, `data:[{label,value,note?}]` 或 `categories:[],series:[{name,values:[]}]`（仅 `bar`/`line`）
  - `dontskb-metrics`：`title?`, `subtitle?`, `columns?:2|3|4`, `items:[{label,value,delta?,trend?:"up"|"down"|"neutral",note?}]`
  - `dontskb-timeline`：`title?`, `subtitle?`, `items:[{time?,title,summary?,tag?,status?:"done"|"active"|"upcoming"}]`
  - `dontskb-tabs`：`title?`, `tabs:[{label,summary?,items?:[],body?}]`
- 当梳理文章大纲、拆解行文思路或总结知识脉络更直观时，输出 `dontskb-mindmap` fenced Markdown 大纲块（聊天与文档均适用；禁止混入无前缀普通正文行）：
  - 用 `# 根节点`、`## 一级分支`、两空格缩进 `- 子节点` 表示层级，紧跟节点下用 `> 简短备注` 写要点说明；可选首行 frontmatter `---\nlayout: right|both\n---`（默认向右大纲可省略）。
