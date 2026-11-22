-- 为 agent_proposals 增加面向用户的结构化澄清/确认（user_input）提案类型与响应载荷。

ALTER TABLE public.agent_operations
    DROP CONSTRAINT agent_operations_action_check,
    ADD CONSTRAINT agent_operations_action_check CHECK (((action)::text = ANY (ARRAY[
        ('confirm'::character varying)::text,
        ('reject'::character varying)::text,
        ('reconcile'::character varying)::text,
        ('respond'::character varying)::text
    ])));

ALTER TABLE public.agent_proposals
    DROP CONSTRAINT agent_proposals_kind_check,
    ADD COLUMN response jsonb,
    ADD CONSTRAINT agent_proposals_kind_check CHECK (((kind)::text = ANY (ARRAY[
        ('document_edit'::character varying)::text,
        ('document_create'::character varying)::text,
        ('capture_note'::character varying)::text,
        ('mcp_action'::character varying)::text,
        ('user_input'::character varying)::text
    ]))),
    ADD CONSTRAINT agent_proposals_response_check CHECK (
        ((kind)::text <> 'user_input'::text AND response IS NULL)
        OR ((kind)::text = 'user_input'::text AND (((status)::text = 'applied'::text) = (response IS NOT NULL)))
    );
