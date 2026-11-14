-- 显式任务授权与独立owner槽。框架状态中的envd token只以独立密钥密文写入payload。
CREATE TABLE agent_task_sandbox (
 task_id varchar(36) PRIMARY KEY,
 owner_id varchar(36) NOT NULL,
 options jsonb NOT NULL,
 template_id varchar(100),
 FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id),
 CHECK(jsonb_typeof(options)='object'),
 CHECK(NOT (options->>'enabled')::boolean OR template_id IS NOT NULL)
);
CREATE TABLE agent_sandbox_runs (
 id varchar(36) PRIMARY KEY, owner_id varchar(36) NOT NULL,
 task_id varchar(36) NOT NULL, agent_run_id varchar(36) NOT NULL REFERENCES agent_runs(id),
 operation_id varchar(36) NOT NULL UNIQUE,
 status varchar(16) NOT NULL CHECK(status IN ('creating','running','closing','unknown','closed','failed')),
 deadline timestamptz NOT NULL, revision bigint NOT NULL CHECK(revision>0), payload jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,owner_id), FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id)
);
CREATE UNIQUE INDEX agent_sandbox_owner_slot ON agent_sandbox_runs(owner_id) WHERE status IN ('creating','running','closing','unknown');
CREATE INDEX agent_sandbox_cleanup ON agent_sandbox_runs(updated_at) WHERE status IN ('creating','running','closing','unknown');
CREATE TABLE agent_code_artifacts (
 id varchar(36) PRIMARY KEY, owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
 title varchar(200) NOT NULL, latest_version integer NOT NULL DEFAULT 0 CHECK(latest_version>=0),
 next_version integer NOT NULL DEFAULT 0 CHECK(next_version>=latest_version),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,owner_id)
);
CREATE TABLE agent_code_versions (
 id varchar(36) PRIMARY KEY, owner_id varchar(36) NOT NULL,
 task_id varchar(36) NOT NULL, artifact_id varchar(36) NOT NULL,
 version integer NOT NULL CHECK(version>0),goal_revision bigint NOT NULL CHECK(goal_revision>0),
 state varchar(16) NOT NULL CHECK(state IN ('preparing','published','conflict','invalidated')),
 payload jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,owner_id),UNIQUE(artifact_id,version),
 FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id),
 FOREIGN KEY(artifact_id,owner_id) REFERENCES agent_code_artifacts(id,owner_id)
);
CREATE UNIQUE INDEX agent_code_one_draft ON agent_code_versions(task_id,goal_revision) WHERE state='preparing';
CREATE TABLE agent_code_files (
 draft_id varchar(36) NOT NULL,owner_id varchar(36) NOT NULL,path varchar(256) NOT NULL,
 asset_id varchar(36) NOT NULL, PRIMARY KEY(draft_id,path),
 FOREIGN KEY(draft_id,owner_id) REFERENCES agent_code_versions(id,owner_id),
 FOREIGN KEY(asset_id,owner_id) REFERENCES assets(id,owner_id)
);
CREATE TABLE agent_code_operations (
 owner_id varchar(36) NOT NULL,task_id varchar(36) NOT NULL,operation_id varchar(100) NOT NULL,
 input_hash varchar(64) NOT NULL,draft_id varchar(36) NOT NULL, PRIMARY KEY(task_id,operation_id),
 FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id),
 FOREIGN KEY(draft_id,owner_id) REFERENCES agent_code_versions(id,owner_id)
);
-- 只有显式沙箱任务扩大预算，普通任务上限完全不变；查询仍累计同budget_epoch的全部run。
CREATE FUNCTION agent_budget_limit(task varchar, metric varchar) RETURNS integer LANGUAGE sql STABLE AS $$
 SELECT CASE metric
 WHEN 'model' THEN CASE WHEN COALESCE((SELECT (options->>'enabled')::boolean FROM agent_task_sandbox WHERE task_id=task),false) THEN 30 ELSE 12 END
 WHEN 'tools' THEN CASE WHEN COALESCE((SELECT (options->>'enabled')::boolean FROM agent_task_sandbox WHERE task_id=task),false) THEN 80 ELSE 32 END
 ELSE CASE WHEN COALESCE((SELECT (options->>'enabled')::boolean FROM agent_task_sandbox WHERE task_id=task),false) THEN 600000 ELSE 300000 END END
$$;
ALTER TABLE agent_runs DROP CONSTRAINT agent_runs_model_requests_check;
ALTER TABLE agent_runs ADD CONSTRAINT agent_runs_model_requests_check CHECK(model_requests BETWEEN 0 AND 30);
ALTER TABLE agent_runs DROP CONSTRAINT agent_runs_tool_calls_check;
ALTER TABLE agent_runs ADD CONSTRAINT agent_runs_tool_calls_check CHECK(tool_calls BETWEEN 0 AND 80);
ALTER TABLE agent_events DROP CONSTRAINT agent_events_kind_check;
ALTER TABLE agent_events ADD CONSTRAINT agent_events_kind_check CHECK(kind IN ('task','message_delta','thinking_delta','result','error','activity','approval','sandbox_state','code_artifact_ready','code_artifact_failed','workspace_checkpointed'));
