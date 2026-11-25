ALTER TABLE agent_conversation_messages ADD COLUMN turn_status varchar(16) CHECK (turn_status IN ('queued','completed','failed'));

CREATE TABLE agent_conversation_turn_queue (
  id varchar(36) PRIMARY KEY,
  owner_id varchar(36) NOT NULL,
  conversation_id varchar(36) NOT NULL,
  message_id varchar(36) NOT NULL REFERENCES agent_conversation_messages(id),
  operation_id varchar(36) NOT NULL,
  request_fingerprint varchar(64) NOT NULL,
  session_digest varchar(255) NOT NULL,
  content text NOT NULL,
  original_selection_revision bigint,
  selection_revision bigint NOT NULL,
  binding_json text NOT NULL,
  sequence bigint NOT NULL,
  status varchar(16) NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  lease_token varchar(36),
  lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, conversation_id, operation_id),
  FOREIGN KEY (conversation_id, owner_id) REFERENCES agent_conversations(id, owner_id)
);
CREATE INDEX agent_conversation_turn_queue_pending_idx
  ON agent_conversation_turn_queue (status, created_at, id)
  WHERE status IN ('queued', 'running');
