-- 通用 Agent 会话与执行契约 V2 增量迁移：
-- 1. 安全清理不兼容的旧版 Agent 会话/运行记录，完整保留知识文档、收集卡片、附件、配置、技能、记忆、模型/MCP 及在途或结果未知的外部写入提案。
-- 2. 新增会话消息、任务逐项交付、会话级可引用对象索引与跨任务材料阅读溯源四张表。
-- 3. 演进 agent_tasks、agent_events、agent_proposals 与 agent_workspace_outputs 以支持单一新契约。

-- ============================================================================
-- 第一阶段：安全清理旧版 Agent 会话与运行态记录
-- ============================================================================

-- 1.1 在当前会话内临时标记必须保留的会话：仅包含状态为 executing/unknown 的提案所属会话，防止丢失外部操作核实证据。
CREATE TEMP TABLE _v4_preserved_conversations (
    conversation_id character varying(36) PRIMARY KEY
);

INSERT INTO _v4_preserved_conversations (conversation_id)
SELECT DISTINCT t.conversation_id
FROM public.agent_proposals p
JOIN public.agent_tasks t ON t.id = p.task_id
WHERE p.status IN ('executing', 'unknown');

-- 1.2 将所有仍处于 pending 的旧提案统一关闭为 cancelled（保持 receipt/response 约束有效），避免切换后残留未决旧提案。
UPDATE public.agent_proposals
SET status = 'cancelled',
    updated_at = now()
WHERE status = 'pending';

-- 1.3 解除个人记忆对即将删除旧会话的来源外键引用，确保 agent_memories 全量保留。
UPDATE public.agent_memories m
SET source_conversation_id = NULL
WHERE m.source_conversation_id IS NOT NULL
  AND NOT EXISTS (
      SELECT 1
      FROM _v4_preserved_conversations pc
      WHERE pc.conversation_id = m.source_conversation_id
  );

-- 1.4 按外键依赖自底向上删除非保留会话的旧运行态记录（不触碰 knowledge_*、captures、assets、配置、技能、模型、MCP 连接与记忆表）。
DELETE FROM public.agent_document_artifact_bindings b
WHERE EXISTS (
    SELECT 1
    FROM public.agent_proposals p
    JOIN public.agent_tasks t ON t.id = p.task_id
    WHERE p.id = b.proposal_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_document_artifacts a
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = a.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_document_artifact_usage u
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = u.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_document_candidate_calls c
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = c.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_document_candidate_decisions d
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = d.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_document_candidate_versions v
WHERE EXISTS (
    SELECT 1
    FROM public.agent_document_candidates c
    JOIN public.agent_tasks t ON t.id = c.task_id
    WHERE c.id = v.candidate_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_document_candidates c
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = c.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_document_repair_usage u
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = u.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_correction_observations o
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = o.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_correction_progress p
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = p.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_workspace_checkpoints w
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = w.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_workspace_outputs w
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = w.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_sandbox_commands s
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = s.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_sandbox_runs s
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = s.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_task_sandbox s
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = s.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_tavily_research r
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = r.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_task_mcp_tools m
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = m.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_mcp_calls m
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = m.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_task_tool_services s
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = s.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_task_capabilities c
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = c.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_task_context_snapshots s
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = s.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_task_materials m
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = m.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_conversation_document_reads r
WHERE NOT EXISTS (
    SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = r.conversation_id
);

DELETE FROM public.agent_execution_results r
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = r.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_execution_items e
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = e.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_stream_segments s
WHERE EXISTS (
    SELECT 1
    FROM public.agent_stream_batches b
    JOIN public.agent_tasks t ON t.id = b.task_id
    WHERE b.id = s.batch_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_stream_batches b
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = b.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_stream_messages m
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = m.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_tool_asks a
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = a.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_tool_attempts a
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = a.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_model_reservations r
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = r.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_model_request_bindings b
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = b.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_model_references r
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = r.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_model_tool_calls c
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = c.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_model_private_context p
WHERE NOT EXISTS (
    SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = p.conversation_id
);

DELETE FROM public.agent_execution_policies p
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = p.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_task_actions a
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = a.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_task_results r
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = r.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_operations o
WHERE EXISTS (
    SELECT 1
    FROM public.agent_proposals p
    JOIN public.agent_tasks t ON t.id = p.task_id
    WHERE p.id = o.proposal_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_external_operations x
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = x.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_proposals p
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = p.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_runs r
WHERE EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE t.id = r.task_id
      AND NOT EXISTS (
          SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
      )
);

DELETE FROM public.agent_events e
WHERE NOT EXISTS (
    SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = e.conversation_id
);

DELETE FROM public.agent_capture_grants g
WHERE NOT EXISTS (
    SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = g.conversation_id
);

DELETE FROM public.agent_conversation_model_operations o
WHERE NOT EXISTS (
    SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = o.conversation_id
);

DELETE FROM public.agent_conversation_model_selections s
WHERE NOT EXISTS (
    SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = s.conversation_id
);

DELETE FROM public.agent_tasks t
WHERE NOT EXISTS (
    SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = t.conversation_id
);

-- 1.5 仅清理不属于残留保留任务的 AgentScope 框架会话断点，避免破坏待核实外部操作上下文。
DELETE FROM public.agent_scope_session_state s
WHERE NOT EXISTS (
    SELECT 1
    FROM public.agent_tasks t
    WHERE position(t.id IN s.session_id) > 0
);

DELETE FROM public.agent_conversations c
WHERE NOT EXISTS (
    SELECT 1 FROM _v4_preserved_conversations pc WHERE pc.conversation_id = c.id
);

DROP TABLE _v4_preserved_conversations;

-- ============================================================================
-- 第二阶段：新增 V2 核心表结构
-- ============================================================================

-- 2.1 会话消息表：统一承载用户输入、状态答复、澄清提问及任务关联，支持基于 operation_id 的幂等重放。
CREATE TABLE public.agent_conversation_messages (
    id character varying(36) NOT NULL,
    conversation_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36),
    role character varying(16) NOT NULL,
    kind character varying(24) NOT NULL,
    content text NOT NULL,
    action character varying(16),
    target_task_id character varying(36),
    target_goal_revision bigint,
    linked_task_id character varying(36),
    references_json jsonb DEFAULT '[]'::jsonb NOT NULL,
    request_fingerprint character varying(64),
    model_id character varying(64),
    input_tokens integer,
    output_tokens integer,
    cached_tokens integer,
    latency_millis bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_conversation_messages_pkey PRIMARY KEY (id),
    CONSTRAINT agent_conversation_messages_role_check CHECK (
        (role)::text = ANY (ARRAY[('user'::character varying)::text, ('assistant'::character varying)::text])
    ),
    CONSTRAINT agent_conversation_messages_kind_check CHECK (
        (kind)::text = ANY (ARRAY[
            ('user_input'::character varying)::text,
            ('status_reply'::character varying)::text,
            ('clarification'::character varying)::text,
            ('task_link'::character varying)::text
        ])
    ),
    CONSTRAINT agent_conversation_messages_content_check CHECK (octet_length(content) <= 65536),
    CONSTRAINT agent_conversation_messages_action_check CHECK (
        action IS NULL OR (action)::text = ANY (ARRAY[
            ('auto'::character varying)::text,
            ('new_task'::character varying)::text,
            ('steer'::character varying)::text,
            ('resume'::character varying)::text,
            ('status_query'::character varying)::text
        ])
    ),
    CONSTRAINT agent_conversation_messages_target_rev_check CHECK (
        target_goal_revision IS NULL OR target_goal_revision > 0
    ),
    CONSTRAINT agent_conversation_messages_refs_check CHECK (jsonb_typeof(references_json) = 'array'::text),
    CONSTRAINT agent_conversation_messages_tokens_check CHECK (
        (input_tokens IS NULL OR input_tokens >= 0)
        AND (output_tokens IS NULL OR output_tokens >= 0)
        AND (cached_tokens IS NULL OR cached_tokens >= 0)
        AND (latency_millis IS NULL OR latency_millis >= 0)
    ),
    CONSTRAINT agent_conversation_messages_conv_fkey FOREIGN KEY (conversation_id, owner_id)
        REFERENCES public.agent_conversations (id, owner_id),
    CONSTRAINT agent_conversation_messages_target_task_fkey FOREIGN KEY (target_task_id)
        REFERENCES public.agent_tasks (id),
    CONSTRAINT agent_conversation_messages_linked_task_fkey FOREIGN KEY (linked_task_id)
        REFERENCES public.agent_tasks (id)
);

CREATE UNIQUE INDEX agent_conversation_messages_op_uidx
    ON public.agent_conversation_messages USING btree (owner_id, conversation_id, operation_id)
    WHERE (operation_id IS NOT NULL);

CREATE INDEX agent_conversation_messages_conv_idx
    ON public.agent_conversation_messages USING btree (owner_id, conversation_id, created_at, id);

-- 2.2 任务逐项交付表：按 (task_id, goal_revision) 追踪每一项交付要求、权威证据、工作引用与状态。
CREATE TABLE public.agent_task_deliveries (
    id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    ordinal integer NOT NULL,
    kind character varying(24) NOT NULL,
    label character varying(200) NOT NULL,
    required boolean DEFAULT true NOT NULL,
    status character varying(24) NOT NULL,
    requirement_json jsonb NOT NULL,
    evidence_json jsonb,
    work_ref_json jsonb,
    reason character varying(128),
    next_action character varying(200),
    receipt_operation_id character varying(36),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_task_deliveries_pkey PRIMARY KEY (id),
    CONSTRAINT agent_task_deliveries_task_rev_ord_key UNIQUE (task_id, goal_revision, ordinal),
    CONSTRAINT agent_task_deliveries_goal_revision_check CHECK (goal_revision > 0),
    CONSTRAINT agent_task_deliveries_ordinal_check CHECK (ordinal >= 0),
    CONSTRAINT agent_task_deliveries_kind_check CHECK (
        (kind)::text = ANY (ARRAY[
            ('answer'::character varying)::text,
            ('output'::character varying)::text,
            ('document_edit'::character varying)::text,
            ('document_create'::character varying)::text,
            ('capture_note'::character varying)::text,
            ('mcp_action'::character varying)::text
        ])
    ),
    CONSTRAINT agent_task_deliveries_status_check CHECK (
        (status)::text = ANY (ARRAY[
            ('pending'::character varying)::text,
            ('delivered'::character varying)::text,
            ('pending_approval'::character varying)::text,
            ('draft'::character varying)::text,
            ('incomplete'::character varying)::text,
            ('failed'::character varying)::text,
            ('unknown'::character varying)::text
        ])
    ),
    CONSTRAINT agent_task_deliveries_requirement_check CHECK (jsonb_typeof(requirement_json) = 'object'::text),
    CONSTRAINT agent_task_deliveries_evidence_check CHECK (
        evidence_json IS NULL OR jsonb_typeof(evidence_json) = 'object'::text
    ),
    CONSTRAINT agent_task_deliveries_work_ref_check CHECK (
        work_ref_json IS NULL OR jsonb_typeof(work_ref_json) = 'object'::text
    ),
    CONSTRAINT agent_task_deliveries_task_fkey FOREIGN KEY (task_id, owner_id)
        REFERENCES public.agent_tasks (id, owner_id)
);

CREATE INDEX agent_task_deliveries_task_idx
    ON public.agent_task_deliveries USING btree (owner_id, task_id, goal_revision, ordinal);

-- 2.3 会话级可引用对象索引表：供长会话搜索、焦点对象解析与 open_reference 服务端分派使用。
CREATE TABLE public.agent_conversation_references (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    conversation_id character varying(36) NOT NULL,
    ref_type character varying(16) NOT NULL,
    object_key character varying(128) NOT NULL,
    source_task_id character varying(36),
    goal_revision bigint DEFAULT 0 NOT NULL,
    version_label character varying(64),
    title character varying(300) NOT NULL,
    status character varying(32),
    ref_json jsonb NOT NULL,
    touched_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT agent_conversation_references_pkey PRIMARY KEY (id),
    CONSTRAINT agent_conversation_references_scope_key UNIQUE (owner_id, conversation_id, ref_type, object_key),
    CONSTRAINT agent_conversation_references_type_check CHECK (
        (ref_type)::text = ANY (ARRAY[
            ('material'::character varying)::text,
            ('document'::character varying)::text,
            ('capture'::character varying)::text,
            ('output'::character varying)::text,
            ('proposal'::character varying)::text,
            ('task'::character varying)::text
        ])
    ),
    CONSTRAINT agent_conversation_references_goal_rev_check CHECK (goal_revision >= 0),
    CONSTRAINT agent_conversation_references_ref_json_check CHECK (jsonb_typeof(ref_json) = 'object'::text),
    CONSTRAINT agent_conversation_references_conv_fkey FOREIGN KEY (conversation_id, owner_id)
        REFERENCES public.agent_conversations (id, owner_id)
);

CREATE INDEX agent_conversation_references_conv_idx
    ON public.agent_conversation_references USING btree (owner_id, conversation_id, touched_at DESC, id);

-- 2.4 跨任务材料阅读溯源表：登记当前任务读取其他来源任务冻结材料的最大偏移，保障引用可追溯。
CREATE TABLE public.agent_task_material_reads (
    owner_id character varying(36) NOT NULL,
    task_id character varying(36) NOT NULL,
    goal_revision bigint NOT NULL,
    source_task_id character varying(36) NOT NULL,
    material_id character varying(36) NOT NULL,
    max_read_offset integer DEFAULT 0 NOT NULL,
    touched_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT agent_task_material_reads_pkey PRIMARY KEY (task_id, goal_revision, source_task_id, material_id),
    CONSTRAINT agent_task_material_reads_goal_rev_check CHECK (goal_revision > 0),
    CONSTRAINT agent_task_material_reads_offset_check CHECK (max_read_offset >= 0),
    CONSTRAINT agent_task_material_reads_task_fkey FOREIGN KEY (task_id, owner_id)
        REFERENCES public.agent_tasks (id, owner_id)
);

CREATE INDEX agent_task_material_reads_source_idx
    ON public.agent_task_material_reads USING btree (owner_id, source_task_id, material_id);

-- ============================================================================
-- 第三阶段：演进既有表结构以切换单一 V2 契约
-- ============================================================================

-- 3.1 agent_tasks 增加触发消息、父任务、来源对象引用与明确返工关联，并移除废弃的 partial_text 与 execution_outcome。
ALTER TABLE public.agent_tasks
    ADD COLUMN trigger_message_id character varying(36),
    ADD COLUMN parent_task_id character varying(36),
    ADD COLUMN source_ref_json jsonb,
    ADD COLUMN rework_of_task_id character varying(36),
    ADD CONSTRAINT agent_tasks_source_ref_json_check CHECK (
        source_ref_json IS NULL OR jsonb_typeof(source_ref_json) = 'object'::text
    ),
    ADD CONSTRAINT agent_tasks_trigger_message_id_fkey FOREIGN KEY (trigger_message_id)
        REFERENCES public.agent_conversation_messages (id),
    ADD CONSTRAINT agent_tasks_parent_task_id_fkey FOREIGN KEY (parent_task_id)
        REFERENCES public.agent_tasks (id),
    ADD CONSTRAINT agent_tasks_rework_of_task_id_fkey FOREIGN KEY (rework_of_task_id)
        REFERENCES public.agent_tasks (id),
    DROP COLUMN partial_text,
    DROP COLUMN execution_outcome;

-- 3.2 agent_events 允许独立会话消息事件不关联任务（task_id 可空），并扩展 message 与 delivery 事件类型。
ALTER TABLE public.agent_events
    ALTER COLUMN task_id DROP NOT NULL,
    DROP CONSTRAINT agent_events_kind_check,
    ADD CONSTRAINT agent_events_kind_check CHECK (
        (kind)::text = ANY (ARRAY[
            ('message'::character varying)::text,
            ('delivery'::character varying)::text,
            ('task'::character varying)::text,
            ('message_delta'::character varying)::text,
            ('message_closed'::character varying)::text,
            ('thinking_delta'::character varying)::text,
            ('result'::character varying)::text,
            ('error'::character varying)::text,
            ('activity'::character varying)::text,
            ('approval'::character varying)::text,
            ('sandbox_state'::character varying)::text,
            ('workspace_checkpointed'::character varying)::text,
            ('workspace_output'::character varying)::text,
            ('sandbox_command'::character varying)::text
        ])
    );

-- 3.3 agent_proposals 增加交付项绑定列，使已批准业务回执能精确归属到对应交付要求。
ALTER TABLE public.agent_proposals
    ADD COLUMN delivery_id character varying(36),
    ADD CONSTRAINT agent_proposals_delivery_id_fkey FOREIGN KEY (delivery_id)
        REFERENCES public.agent_task_deliveries (id);

-- 3.4 agent_workspace_outputs 增加产物版本与父产物关联，支持对已完成产物的版本化续改与恢复。
ALTER TABLE public.agent_workspace_outputs
    ADD COLUMN version integer DEFAULT 1 NOT NULL,
    ADD COLUMN parent_output_id character varying(36),
    ADD CONSTRAINT agent_workspace_outputs_version_check CHECK (version > 0),
    ADD CONSTRAINT agent_workspace_outputs_parent_fkey FOREIGN KEY (parent_output_id)
        REFERENCES public.agent_workspace_outputs (id);
