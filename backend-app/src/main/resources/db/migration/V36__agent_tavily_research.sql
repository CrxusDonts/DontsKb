-- 异步付费研究意图先落库；进程崩溃或响应未知不能自动再次提交。
CREATE TABLE agent_tavily_research (
 id varchar(36) PRIMARY KEY,
 owner_id varchar(36) NOT NULL,
 task_id varchar(36) NOT NULL,
 goal_revision bigint NOT NULL CHECK(goal_revision>0),
 input_hash varchar(64) NOT NULL,
 credential_version varchar(64) NOT NULL,
 state varchar(16) NOT NULL CHECK(state IN ('PREPARED','SUBMITTED','COMPLETED','FAILED','UNKNOWN')),
 request_id varchar(36) UNIQUE,
 reason varchar(64),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(task_id,owner_id) REFERENCES agent_tasks(id,owner_id),
 UNIQUE(task_id,goal_revision),
 CHECK(state NOT IN ('SUBMITTED','COMPLETED') OR request_id IS NOT NULL)
);
CREATE INDEX agent_tavily_research_owner_task ON agent_tavily_research(owner_id,task_id);
