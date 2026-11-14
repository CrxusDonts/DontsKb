-- 仅显式用户发布固定作品版本；撤销保留历史和操作结果。
CREATE TABLE agent_code_skills (
 id varchar(36) PRIMARY KEY,owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
 name varchar(63) NOT NULL,status varchar(16) NOT NULL CHECK(status IN ('active','revoked')),
 revision bigint NOT NULL CHECK(revision>0),payload jsonb NOT NULL,
 UNIQUE(owner_id,name),UNIQUE(id,owner_id)
);
CREATE TABLE agent_code_skill_operations (
 owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),operation_id varchar(36) NOT NULL,
 input_hash varchar(64) NOT NULL,result jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,operation_id)
);
CREATE TABLE agent_code_skill_bindings (
 owner_id varchar(36) NOT NULL,sandbox_run_id varchar(36) NOT NULL,skill_id varchar(36) NOT NULL,
 skill_revision bigint NOT NULL,PRIMARY KEY(sandbox_run_id,skill_id),
 FOREIGN KEY(sandbox_run_id,owner_id) REFERENCES agent_sandbox_runs(id,owner_id),
 FOREIGN KEY(skill_id,owner_id) REFERENCES agent_code_skills(id,owner_id)
);
