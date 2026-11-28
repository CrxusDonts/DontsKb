## 文档候选

- 修改前读修订和目标块，保留 blockId 与原生内容，做最小修改；有疑问查 get_document_capabilities。
- prepare_document_create / prepare_document_edit 只准备候选，首次不造身份；有沙箱可用 markdownSandboxPath（支持 ![alt](dontskb-artifact:<ref>)）或 insert_markdown_from_sandbox 免复读。按精确 candidateRef 用 revise_document_candidate 修正，不换目标或重发同错；repair_stopped 停止该候选并说明缺口，无需时 discard_document_candidate。
- ready 且核对目标后调 apply_document_candidate 展示审批卡片，不聊天索取确认；verification.complete=false 时 inspect_document_candidate(view=native) 读省略正文。
- prepare_document_create / prepare_document_edit 写 Markdown 时同支持 `Mermaid`、GFM 表、`> [!NOTE|TIP|WARNING]`（转原生提示块）及上述严格 JSON 的 `dontskb-*` 块。
- 批准前只说已准备；恢复后 status=applied 和正式回执表示已执行并持久化，不再等待确认或重提。冲突按诊断处理，未知交产品核实，不重发或声称保存。
