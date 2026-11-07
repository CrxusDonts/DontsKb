-- 复杂任务：不重写已应用的问答迁移。预算跨引导执行保留，显式继续建立新授权。
ALTER TABLE agent_tasks ADD COLUMN kind varchar(16) NOT NULL DEFAULT 'answer' CHECK(kind IN ('answer','research'));
ALTER TABLE agent_tasks ADD COLUMN context_ids jsonb NOT NULL DEFAULT '[]';
ALTER TABLE agent_tasks ADD COLUMN original_goal text;
UPDATE agent_tasks SET original_goal=goal;
ALTER TABLE agent_tasks ALTER COLUMN original_goal SET NOT NULL;
ALTER TABLE agent_tasks ADD COLUMN plan text NOT NULL DEFAULT '' CHECK(octet_length(plan)<=32768);
ALTER TABLE agent_tasks ADD COLUMN current_action varchar(64);
ALTER TABLE agent_tasks ADD COLUMN budget_epoch integer NOT NULL DEFAULT 1 CHECK(budget_epoch>0);
ALTER TABLE agent_tasks ADD COLUMN rubric jsonb;
ALTER TABLE agent_runs ADD COLUMN budget_epoch integer NOT NULL DEFAULT 1;
ALTER TABLE agent_runs ADD COLUMN tool_calls integer NOT NULL DEFAULT 0 CHECK(tool_calls BETWEEN 0 AND 32);
ALTER TABLE agent_runs ADD COLUMN goal_revision bigint NOT NULL DEFAULT 1;
ALTER TABLE agent_runs ADD COLUMN previous_output text NOT NULL DEFAULT '';
CREATE TABLE agent_task_actions (
 task_id varchar(36) NOT NULL REFERENCES agent_tasks(id), operation_id varchar(36) NOT NULL,
 kind varchar(16) NOT NULL CHECK(kind IN ('steer','resume','edit')), base_revision bigint NOT NULL,
 instruction text, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(task_id,operation_id)
);
CREATE TABLE agent_task_materials (
 id varchar(36) PRIMARY KEY, task_id varchar(36) NOT NULL, owner_id varchar(36) NOT NULL,
 document_id varchar(36) NOT NULL, title text NOT NULL, revision bigint NOT NULL,
 sha256 varchar(64) NOT NULL, characters integer NOT NULL CHECK(characters>=0),
 byte_size integer NOT NULL CHECK(byte_size BETWEEN 0 AND 65536),
 read_characters integer NOT NULL DEFAULT 0 CHECK(read_characters BETWEEN 0 AND characters),
 body text CHECK(octet_length(body)<=65536), asset_id varchar(36) REFERENCES assets(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id),
 CHECK((body IS NULL)<>(asset_id IS NULL)), UNIQUE(task_id,document_id)
);
ALTER TABLE agent_events DROP CONSTRAINT agent_events_kind_check;
ALTER TABLE agent_events ADD CONSTRAINT agent_events_kind_check CHECK(kind IN ('task','message_delta','result','error','activity'));

CREATE TABLE agent_completion_checks (
 id varchar(36) PRIMARY KEY, task_id varchar(36) NOT NULL REFERENCES agent_tasks(id),
 run_id varchar(36) NOT NULL REFERENCES agent_runs(id), goal_revision bigint NOT NULL,
 rubric jsonb NOT NULL, draft text NOT NULL CHECK(octet_length(draft)<=65536),
 created_at timestamptz NOT NULL DEFAULT now()
);
