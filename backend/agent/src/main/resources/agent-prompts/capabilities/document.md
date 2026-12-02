## 文档候选

- 修改前读修订和目标 blockId。改文字用 replace_text，改单元格用 edit_table，保留原生结构；其他操作查 get_document_capabilities。
- prepare_document_create / prepare_document_edit 准备候选，首次不造身份；沙箱可传 markdownSandboxPath 或 insert_markdown_from_sandbox。用 candidateRef 调 revise_document_candidate 修正；repair_stopped 停止并说明缺口，无需时 discard_document_candidate。
- ready 且核对目标后调 apply_document_candidate 展示审批卡片，不聊天索取确认；verification.complete=false 时 inspect_document_candidate(view=native) 读省略正文。
- Markdown 支持 Mermaid、GFM 表、[!NOTE|TIP|WARNING] 与上述 dontskb-* 块。
- 批准前只说已准备；恢复后 status=applied 和正式回执表示已执行并持久化，不再等待确认或重提。冲突按诊断处理，未知交产品核实，不重发或声称保存。
