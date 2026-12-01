CREATE TABLE agent_schedules (
    id varchar(36) PRIMARY KEY,
    owner_id varchar(36) NOT NULL,
    conversation_id varchar(36) NOT NULL,
    created_by_task_id varchar(36) NOT NULL,
    session_digest varchar(64) NOT NULL,
    instruction text NOT NULL CHECK (char_length(instruction) BETWEEN 1 AND 18000 AND octet_length(instruction) <= 65536),
    type varchar(8) NOT NULL CHECK (type IN ('once','cron')),
    run_at timestamptz,
    cron varchar(256),
    time_zone varchar(128) NOT NULL,
    status varchar(16) NOT NULL CHECK (status IN ('active','paused','completed','cancelled')),
    pause_reason varchar(32) CHECK (pause_reason IN ('user','session_expired','conversation_full')),
    next_run_at timestamptz,
    retry_after timestamptz,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((type='once' AND run_at IS NOT NULL AND cron IS NULL)
        OR (type='cron' AND cron IS NOT NULL AND run_at IS NULL)),
    CHECK ((status='paused') = (pause_reason IS NOT NULL)),
    CHECK ((status='active') = (next_run_at IS NOT NULL)),
    FOREIGN KEY (conversation_id,owner_id) REFERENCES agent_conversations(id,owner_id),
    FOREIGN KEY (created_by_task_id,owner_id) REFERENCES agent_tasks(id,owner_id)
);
CREATE INDEX agent_schedules_due ON agent_schedules(next_run_at,id) WHERE status='active';
CREATE INDEX agent_schedules_conversation ON agent_schedules(owner_id,conversation_id,created_at);

CREATE TABLE agent_schedule_occurrences (
    task_id varchar(36) PRIMARY KEY REFERENCES agent_tasks(id),
    schedule_id varchar(36) NOT NULL REFERENCES agent_schedules(id),
    scheduled_for timestamptz NOT NULL,
    UNIQUE (schedule_id,scheduled_for)
);

CREATE TABLE agent_schedule_calls (
    task_id varchar(36) NOT NULL REFERENCES agent_tasks(id),
    goal_revision bigint NOT NULL,
    call_id varchar(200) NOT NULL,
    fingerprint varchar(64) NOT NULL,
    result jsonb NOT NULL,
    PRIMARY KEY (task_id,goal_revision,call_id)
);

ALTER TABLE agent_events
    DROP CONSTRAINT agent_events_kind_check,
    ADD CONSTRAINT agent_events_kind_check CHECK (kind IN (
        'message','delivery','task','message_delta','message_closed','thinking_delta','result','error',
        'activity','approval','sandbox_state','workspace_checkpointed','workspace_output','sandbox_command',
        'schedule_changed'
    ));
