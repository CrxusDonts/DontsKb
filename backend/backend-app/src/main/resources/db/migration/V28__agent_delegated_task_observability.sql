-- 1. 扩展 agent_delegated_tasks 可观测性、错误诊断、防截断与计时字段
ALTER TABLE agent_delegated_tasks
    ADD COLUMN role varchar(40),
    ADD COLUMN context_text text,
    ADD COLUMN current_activity varchar(200),
    ADD COLUMN iteration_count smallint NOT NULL DEFAULT 0 CHECK (iteration_count >= 0),
    ADD COLUMN max_iterations smallint NOT NULL DEFAULT 12 CHECK (max_iterations >= 1),
    ADD COLUMN tool_call_count smallint NOT NULL DEFAULT 0 CHECK (tool_call_count >= 0),
    ADD COLUMN trace_version integer NOT NULL DEFAULT 0 CHECK (trace_version >= 0),
    ADD COLUMN error_code varchar(48),
    ADD COLUMN error_message varchar(500),
    ADD COLUMN error_diagnostic varchar(500),
    ADD COLUMN truncated boolean NOT NULL DEFAULT false,
    ADD COLUMN full_result_ref varchar(36),
    ADD COLUMN full_result_chars integer CHECK (full_result_chars IS NULL OR full_result_chars >= 0),
    ADD COLUMN started_at timestamptz,
    ADD COLUMN finished_at timestamptz,
    ADD COLUMN duration_ms integer CHECK (duration_ms IS NULL OR duration_ms >= 0);

-- 2. 放宽旧约束：按目标修订独立编号（最高 24），并允许失败或取消后重派同目标
ALTER TABLE agent_delegated_tasks
    DROP CONSTRAINT IF EXISTS agent_delegated_tasks_ordinal_check,
    DROP CONSTRAINT IF EXISTS agent_delegated_tasks_parent_task_id_ordinal_key,
    DROP CONSTRAINT IF EXISTS agent_delegated_tasks_parent_task_id_goal_revision_fingerpr_key;

ALTER TABLE agent_delegated_tasks
    ADD CONSTRAINT agent_delegated_tasks_ordinal_check CHECK (ordinal BETWEEN 1 AND 24),
    ADD CONSTRAINT agent_delegated_tasks_parent_goal_ordinal_key UNIQUE (parent_task_id, goal_revision, ordinal);

CREATE UNIQUE INDEX uq_agent_delegated_tasks_active_fp
    ON agent_delegated_tasks (parent_task_id, goal_revision, fingerprint)
    WHERE status IN ('running', 'succeeded');

-- 3. 新增子任务按步骤轨迹表，供详情页按 trace_version 增量拉取与材料关联
CREATE TABLE agent_delegated_task_steps (
    id varchar(36) PRIMARY KEY,
    delegated_task_id varchar(36) NOT NULL REFERENCES agent_delegated_tasks (id) ON DELETE CASCADE,
    parent_task_id varchar(36) NOT NULL,
    owner_id varchar(36) NOT NULL,
    step_no integer NOT NULL CHECK (step_no >= 1),
    kind varchar(24) NOT NULL CHECK (kind IN ('thinking', 'tool_call', 'error')),
    status varchar(16) NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'cancelled')),
    title varchar(200) NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
    detail_summary text,
    input_json text,
    output_preview text,
    material_id varchar(36),
    duration_ms integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    FOREIGN KEY (parent_task_id, owner_id) REFERENCES agent_tasks (id, owner_id),
    UNIQUE (delegated_task_id, step_no)
);

CREATE INDEX idx_agent_delegated_task_steps_task_step
    ON agent_delegated_task_steps (delegated_task_id, step_no);
