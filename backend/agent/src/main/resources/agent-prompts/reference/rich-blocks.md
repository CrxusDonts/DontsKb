## 聊天与文章的 Markdown 格式

- 仅当确实提升清晰度时按需用：流程/架构用 `Mermaid` 块，提示用 `> [!NOTE|TIP|WARNING]`（`IMPORTANT`/`CAUTION` 同效），对比用 GFM 表。
- 仅在对比数据、核心指标、时间线或多视角更直观时，输出严格 JSON（双引号键、无注释/尾逗号）的 fenced 块（聊天与文档均适用）：
  - `dontskb-chart`：`type:"bar"|"horizontal-bar"|"line"|"pie"`, `title?`, `subtitle?`, `unit?`, `data:[{label,value,note?}]` 或 `categories:[],series:[{name,values:[]}]`（仅 `bar`/`line`）
  - `dontskb-metrics`：`title?`, `subtitle?`, `columns?:2|3|4`, `items:[{label,value,delta?,trend?:"up"|"down"|"neutral",note?}]`
  - `dontskb-timeline`：`title?`, `subtitle?`, `items:[{time?,title,summary?,tag?,status?:"done"|"active"|"upcoming"}]`
  - `dontskb-tabs`：`title?`, `tabs:[{label,summary?,items?:[],body?}]`
