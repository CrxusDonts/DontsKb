ALTER TABLE agent_tasks
    ADD COLUMN queue_text_only boolean NOT NULL DEFAULT false,
    ADD COLUMN queue_disposition varchar(8)
        CHECK (queue_disposition IN ('removed', 'applied'));

-- Reconstruct eligibility for still-waiting submissions whose admitted inputs can be verified.
UPDATE agent_tasks t
SET queue_text_only = true
FROM agent_conversation_messages m, agent_task_capabilities cap
WHERE t.status = 'queued' AND t.fence = 0
  AND t.workflow_input IS NULL AND t.parent_task_id IS NULL
  AND t.rework_of_task_id IS NULL AND t.source_ref_json IS NULL
  AND t.context_ids = '[]'::jsonb
  AND m.id = t.trigger_message_id AND m.linked_task_id = t.id
  AND m.owner_id = t.owner_id AND m.conversation_id = t.conversation_id
  AND m.role = 'user' AND m.action = 'new_task' AND m.references_json = '[]'::jsonb
  AND cap.task_id = t.id AND cap.owner_id = t.owner_id
  AND cap.snapshot->>'schemaVersion' = '2'
  AND cap.snapshot->'executionInputs'->'inputAssetIds' = '[]'::jsonb
  AND COALESCE(cap.snapshot->'inputOutputs', '[]'::jsonb) = '[]'::jsonb
  AND cap.snapshot->>'documentDraft' IS NULL
  AND NOT (cap.snapshot @? '$.skills[*] ? (@.pinned == true)');

ALTER TABLE agent_task_actions
    DROP CONSTRAINT agent_task_actions_kind_check,
    ADD CONSTRAINT agent_task_actions_kind_check
        CHECK (kind IN ('steer', 'resume', 'edit', 'queue_apply', 'queue_withdraw')),
    ADD COLUMN target_task_id varchar(36) REFERENCES agent_tasks(id),
    ADD COLUMN target_goal_revision bigint,
    ADD CONSTRAINT agent_task_actions_queue_target_check
        CHECK ((kind = 'queue_apply' AND target_task_id IS NOT NULL
              AND target_goal_revision IS NOT NULL AND target_goal_revision > 0)
            OR (kind <> 'queue_apply' AND target_task_id IS NULL AND target_goal_revision IS NULL));
