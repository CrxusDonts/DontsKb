CREATE TABLE agent_delegated_tasks (
    id varchar(36) PRIMARY KEY,
    parent_task_id varchar(36) NOT NULL,
    owner_id varchar(36) NOT NULL,
    goal_revision bigint NOT NULL CHECK (goal_revision > 0),
    run_id varchar(36) NOT NULL REFERENCES agent_runs (id),
    ordinal smallint NOT NULL CHECK (ordinal BETWEEN 1 AND 3),
    fingerprint varchar(64) NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
    goal text NOT NULL CHECK (char_length(goal) BETWEEN 1 AND 2000),
    status varchar(16) NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'cancelled')),
    summary text CHECK (char_length(summary) <= 4000),
    FOREIGN KEY (parent_task_id, owner_id) REFERENCES agent_tasks (id, owner_id),
    UNIQUE (parent_task_id, ordinal),
    UNIQUE (parent_task_id, goal_revision, fingerprint)
);

CREATE TABLE agent_delegation_calls (
    parent_task_id varchar(36) NOT NULL,
    owner_id varchar(36) NOT NULL,
    goal_revision bigint NOT NULL CHECK (goal_revision > 0),
    call_id varchar(200) NOT NULL,
    fingerprint varchar(64) NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
    child_ids jsonb NOT NULL CHECK (jsonb_typeof(child_ids) = 'array' AND jsonb_array_length(child_ids) BETWEEN 1 AND 3),
    FOREIGN KEY (parent_task_id, owner_id) REFERENCES agent_tasks (id, owner_id),
    PRIMARY KEY (parent_task_id, goal_revision, call_id)
);
