DROP TABLE IF EXISTS agent_conversation_turn_queue;

UPDATE agent_conversation_messages
SET kind = 'status_reply'
WHERE kind IN ('answer', 'clarification', 'task_link');

ALTER TABLE agent_conversation_messages
  DROP CONSTRAINT IF EXISTS agent_conversation_messages_kind_check;
ALTER TABLE agent_conversation_messages
  ADD CONSTRAINT agent_conversation_messages_kind_check
  CHECK (kind IN ('user_input', 'status_reply'));

ALTER TABLE agent_conversation_messages
  DROP CONSTRAINT IF EXISTS agent_conversation_messages_tokens_check;
ALTER TABLE agent_conversation_messages
  DROP COLUMN IF EXISTS turn_status,
  DROP COLUMN IF EXISTS model_id,
  DROP COLUMN IF EXISTS input_tokens,
  DROP COLUMN IF EXISTS output_tokens,
  DROP COLUMN IF EXISTS cached_tokens,
  DROP COLUMN IF EXISTS latency_millis;

ALTER TABLE agent_tasks
  DROP COLUMN IF EXISTS initial_approach;
