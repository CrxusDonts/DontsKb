-- 新建页面继续经过不可变提案审批；其余提案类型与状态约束保持不变。
ALTER TABLE agent_proposals DROP CONSTRAINT agent_proposals_kind_check;
ALTER TABLE agent_proposals ADD CONSTRAINT agent_proposals_kind_check
    CHECK (kind IN ('document_edit','document_create','capture_note','mcp_action'));
