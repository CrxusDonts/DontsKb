-- 模型候选与用户批准分离：无效输入不得产生正式审批或正文变更。
CREATE TABLE agent_document_candidates (
 id varchar(36) PRIMARY KEY,
 owner_id varchar(36) NOT NULL,
 task_id varchar(36) NOT NULL,
 goal_revision bigint NOT NULL CHECK(goal_revision>0),
 target_key varchar(80) NOT NULL,
 version integer NOT NULL CHECK(version>0),
 state varchar(20) NOT NULL CHECK(state IN ('INVALID','READY','STOPPED','SUBMITTED')),
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id)
);
CREATE UNIQUE INDEX agent_document_active_candidate ON agent_document_candidates(task_id,goal_revision,target_key) WHERE state<>'SUBMITTED';
CREATE INDEX agent_document_candidate_owner ON agent_document_candidates(owner_id,task_id,goal_revision);
CREATE TABLE agent_document_candidate_versions (
 candidate_id varchar(36) NOT NULL REFERENCES agent_document_candidates(id),
 version integer NOT NULL CHECK(version>0),
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(candidate_id,version)
);
CREATE TABLE agent_document_candidate_calls (
 owner_id varchar(36) NOT NULL,
 task_id varchar(36) NOT NULL,
 goal_revision bigint NOT NULL CHECK(goal_revision>0),
 call_id varchar(200) NOT NULL,
 input_hash varchar(64) NOT NULL,
 result text NOT NULL CHECK(octet_length(result)<=65536),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(task_id,goal_revision,call_id),
 FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id)
);
CREATE TABLE agent_document_repair_usage (
 owner_id varchar(36) NOT NULL,
 task_id varchar(36) NOT NULL,
 goal_revision bigint NOT NULL CHECK(goal_revision>0),
 repairs integer NOT NULL CHECK(repairs BETWEEN 0 AND 6),
 PRIMARY KEY(task_id,goal_revision),
 FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id)
);
CREATE TABLE agent_document_candidate_decisions (
 owner_id varchar(36) NOT NULL,
 task_id varchar(36) NOT NULL,
 goal_revision bigint NOT NULL CHECK(goal_revision>0),
 call_id varchar(200) NOT NULL,
 input_hash varchar(64) NOT NULL,
 reason text NOT NULL CHECK(octet_length(reason)<=8192),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(task_id,goal_revision,call_id),
 FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id)
);
