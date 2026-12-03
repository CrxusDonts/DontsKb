## 文档编辑

修改文章先用 read_document_blocks 取得当前修订和目标块。改文字用 replace_text，改单元格用 edit_table。其他操作按需查 get_document_capabilities；聊天和文章的富文本图表查 media。
准备候选后按 candidateRef 修正同一份。verification.complete=false 时检查省略的内容；修正已停止时说明缺口。核对后用 apply_document_candidate 发起审批。批准前只说已准备，收到 status=applied 正式回执后继续剩余目标。
