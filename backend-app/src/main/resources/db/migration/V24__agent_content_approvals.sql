-- 产品提案与正式操作回执独立于框架HITL检查点；批准不接收客户端重构的操作。
ALTER TABLE agent_tasks DROP CONSTRAINT agent_tasks_status_check;
ALTER TABLE agent_tasks ADD CONSTRAINT agent_tasks_status_check CHECK(status IN ('queued','running','stopping','waiting_confirmation','completed','blocked','cancelled'));
ALTER TABLE agent_tasks DROP CONSTRAINT agent_tasks_kind_check;
ALTER TABLE agent_tasks ADD CONSTRAINT agent_tasks_kind_check CHECK(kind IN ('answer','research','edit'));
DROP INDEX agent_one_active_task;
CREATE UNIQUE INDEX agent_one_active_task ON agent_tasks(conversation_id) WHERE status IN ('running','stopping','waiting_confirmation');
CREATE TABLE agent_proposals (
 id varchar(36) PRIMARY KEY,
 task_id varchar(36) NOT NULL, owner_id varchar(36) NOT NULL,
 run_id varchar(36) NOT NULL REFERENCES agent_runs(id), goal_revision bigint NOT NULL,
 call_id varchar(200) NOT NULL, kind varchar(32) NOT NULL CHECK(kind='document_edit'),
 target_id varchar(36) NOT NULL, base_revision bigint NOT NULL,
 summary varchar(300) NOT NULL, digest varchar(64) NOT NULL,
 status varchar(24) NOT NULL CHECK(status IN ('pending','applied','rejected','conflicted','expired','cancelled')),
 body text, asset_id varchar(36) REFERENCES assets(id),
 receipt jsonb, expires_at timestamptz NOT NULL DEFAULT now()+interval '30 minutes',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id),
 CHECK((body IS NULL)<>(asset_id IS NULL)), CHECK((status='applied')=(receipt IS NOT NULL)),
 UNIQUE(task_id,goal_revision,call_id), UNIQUE(id,owner_id)
);
CREATE TABLE agent_operations (
 owner_id varchar(36) NOT NULL, operation_id varchar(36) NOT NULL,
 proposal_id varchar(36) NOT NULL, action varchar(16) NOT NULL CHECK(action IN ('confirm','reject')),
 digest varchar(64) NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,operation_id), FOREIGN KEY(proposal_id,owner_id) REFERENCES agent_proposals(id,owner_id)
);
CREATE INDEX agent_proposals_pending ON agent_proposals(task_id,goal_revision) WHERE status='pending';
ALTER TABLE agent_events DROP CONSTRAINT agent_events_kind_check;
ALTER TABLE agent_events ADD CONSTRAINT agent_events_kind_check CHECK(kind IN ('task','message_delta','result','error','activity','approval'));
