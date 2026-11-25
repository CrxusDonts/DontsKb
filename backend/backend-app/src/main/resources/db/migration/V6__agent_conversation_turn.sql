ALTER TABLE agent_conversation_messages DROP CONSTRAINT agent_conversation_messages_kind_check;
ALTER TABLE agent_conversation_messages ADD CONSTRAINT agent_conversation_messages_kind_check
    CHECK (kind IN ('user_input', 'status_reply', 'clarification', 'task_link', 'answer'));

ALTER TABLE agent_tasks ADD COLUMN initial_approach text;
