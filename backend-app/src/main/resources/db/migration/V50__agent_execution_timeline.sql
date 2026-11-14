-- Owner-scoped execution items are product display history, separate from framework state and receipts.
CREATE TABLE agent_execution_items (
 id varchar(36) PRIMARY KEY,
 ordinal bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 task_id varchar(36) NOT NULL,
 owner_id varchar(36) NOT NULL,
 run_id varchar(36) NOT NULL REFERENCES agent_runs(id),
 fencing bigint NOT NULL,
 goal_revision bigint NOT NULL,
 call_id varchar(200) NOT NULL,
 kind varchar(16) NOT NULL CHECK (kind IN ('tool','message')),
 revision integer NOT NULL CHECK (revision > 0),
 summary jsonb NOT NULL CHECK (octet_length(summary::text) <= 16384),
 payload jsonb NOT NULL CHECK (octet_length(payload::text) <= 262144),
 FOREIGN KEY (task_id,owner_id) REFERENCES agent_tasks(id,owner_id)
);
CREATE INDEX agent_execution_items_page ON agent_execution_items(owner_id,task_id,ordinal DESC);
CREATE INDEX agent_execution_items_call ON agent_execution_items(task_id,goal_revision,call_id,ordinal DESC);
ALTER TABLE agent_tasks ADD COLUMN current_message_offset integer NOT NULL DEFAULT 0 CHECK (current_message_offset >= 0);
