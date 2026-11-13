-- 受控作品准备账本：先PREPARING，核实全部资产后READY，正式事务绑定BOUND。
CREATE TABLE agent_document_artifacts (
 id varchar(36) NOT NULL,
 version integer NOT NULL CHECK(version BETWEEN 1 AND 3),
 owner_id varchar(36) NOT NULL,
 task_id varchar(36) NOT NULL,
 goal_revision bigint NOT NULL CHECK(goal_revision>0),
 call_id varchar(200) NOT NULL,
 input_hash varchar(64) NOT NULL,
 run_id varchar(36) NOT NULL,
 fencing bigint NOT NULL,
 state varchar(20) NOT NULL CHECK(state IN ('PREPARING','INVALID','READY','BOUND','STOPPED','UNAVAILABLE')),
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(id,version),
 UNIQUE(task_id,goal_revision,call_id),
 FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id)
);
CREATE INDEX agent_document_artifacts_owner ON agent_document_artifacts(owner_id,task_id,goal_revision);
CREATE TABLE agent_document_artifact_usage (
 owner_id varchar(36) NOT NULL,
 task_id varchar(36) PRIMARY KEY,
 bytes bigint NOT NULL CHECK(bytes BETWEEN 0 AND 52428800),
 attempts integer NOT NULL CHECK(attempts BETWEEN 1 AND 10),
 repairs integer NOT NULL CHECK(repairs BETWEEN 0 AND 6),
 FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id)
);
CREATE TABLE agent_document_artifact_bindings (
 proposal_id varchar(36) NOT NULL REFERENCES agent_proposals(id),
 artifact_id varchar(36) NOT NULL,
 version integer NOT NULL,
 owner_id varchar(36) NOT NULL,
 PRIMARY KEY(proposal_id,artifact_id),
 FOREIGN KEY(artifact_id,version) REFERENCES agent_document_artifacts(id,version)
);
