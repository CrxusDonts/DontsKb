-- 清理领取只有协调租约，不能代替业务fencing；原remoteId不变，未知占用owner槽。
ALTER TABLE agent_sandbox_runs ADD COLUMN cleanup_until timestamptz NOT NULL DEFAULT now();
ALTER TABLE agent_sandbox_runs ADD COLUMN cleanup_token bigint NOT NULL DEFAULT 0;
CREATE TABLE agent_workspace_checkpoints (
 id varchar(36) PRIMARY KEY,owner_id varchar(36) NOT NULL,task_id varchar(36) NOT NULL,
 sandbox_run_id varchar(36) NOT NULL,goal_revision bigint NOT NULL CHECK(goal_revision>0),
 operation_id varchar(100) NOT NULL,temporary_object_id varchar(36),
 state varchar(16) NOT NULL CHECK(state IN ('preparing','saved','expired')),
 expires_at timestamptz NOT NULL,payload jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(task_id,operation_id),UNIQUE(id,owner_id),
 FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id),
 FOREIGN KEY(sandbox_run_id,owner_id) REFERENCES agent_sandbox_runs(id,owner_id),
 FOREIGN KEY(temporary_object_id,owner_id) REFERENCES asset_ephemeral_objects(id,owner_id),
 CHECK(state<>'saved' OR temporary_object_id IS NOT NULL)
);
CREATE INDEX agent_checkpoint_expiration ON agent_workspace_checkpoints(expires_at) WHERE state<>'expired';
CREATE TABLE agent_sandbox_commands (
 task_id varchar(36) NOT NULL,owner_id varchar(36) NOT NULL,goal_revision bigint NOT NULL,
 call_id varchar(100) NOT NULL,sandbox_run_id varchar(36) NOT NULL,
 input_hash varchar(64) NOT NULL,state varchar(24) NOT NULL CHECK(state IN ('dispatched','succeeded','failed','unknown')),
 payload jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(task_id,goal_revision,call_id),
 FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id),
 FOREIGN KEY(sandbox_run_id,owner_id) REFERENCES agent_sandbox_runs(id,owner_id)
);
