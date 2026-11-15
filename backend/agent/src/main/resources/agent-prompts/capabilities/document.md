## 文档候选

- 修改前读当前修订和目标块，保留 blockId 与原生内容，准备最小修改。不熟悉内容族或有诊断时才查 get_document_capabilities。
- prepare_document_create / prepare_document_edit 只准备候选，首次不造身份。按精确 candidateRef 用 revise_document_candidate 修正，不换目标或重发相同错误。
- repair_stopped 停止该候选修正并说明缺口，其他独立目标可继续。不再需要时用 discard_document_candidate 放弃，放弃不算完成。
- ready且已核对目标时，调用 apply_document_candidate 展示审批卡片。“确认后保存”也要调用：首次暂停请求确认，批准后才写文章，不能聊天索取确认。prepare已含summary；verification.complete=false时直接inspect_document_candidate(view=native)读省略正文，不重复summary。
- 批准前只说已准备。恢复后 status=applied 和正式回执表示已执行并持久化，说明已保存/更新，不再等待确认或重复提交，继续其余目标。冲突按诊断处理；未知交由产品核实原操作，不重发或声称保存。
