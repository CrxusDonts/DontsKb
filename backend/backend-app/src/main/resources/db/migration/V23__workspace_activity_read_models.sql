-- 各模块向工作区提供只读活动投影。页面和收集仅暴露当前可打开的对象。
CREATE VIEW knowledge_workspace_activity AS
SELECT d.owner_id, d.id, d.title, v.saved_at AS occurred_at
FROM knowledge_document_versions v
JOIN knowledge_documents d ON d.id = v.document_id AND d.owner_id = v.owner_id
WHERE d.trashed_at IS NULL;

-- 未命名页面沿用导航中的首行、首句与 40 码点上限。明细只按已经分页的页面主键读取。
CREATE VIEW knowledge_workspace_unnamed_titles AS
SELECT d.owner_id, d.id,
       CASE WHEN length(s.sentence)>40 THEN left(s.sentence,40)||'…'
            ELSE COALESCE(NULLIF(s.sentence,''),'未命名页面') END AS title
FROM knowledge_documents d
CROSS JOIN LATERAL (
    SELECT btrim(regexp_replace(substring(d.search_text FROM '(?n)^[[:blank:]]*([^[:space:]].*)'),
                                '[[:space:]]+', ' ', 'g')) AS first_line
) l
CROSS JOIN LATERAL (
    SELECT substring(l.first_line FROM '^.*?(?:[。！？]|[.!?](?= |$)|$)') AS sentence
) s
WHERE d.trashed_at IS NULL;

CREATE VIEW capture_workspace_activity AS
SELECT owner_id, id, title, created_at AS occurred_at
FROM captures WHERE trashed_at IS NULL;

-- 模型绑定与预算预留在同一事务写入，每条记录对应一次请求尝试。仅公开冻结的显示名称与已结算用量，缓存输入已含在输入中。
CREATE VIEW agent_workspace_model_requests AS
SELECT b.owner_id, t.conversation_id, b.created_at AS occurred_at,
       NULLIF(b.binding #>> '{model,name}', '') AS model_name,
       CASE WHEN r.settled THEN r.input_tokens::bigint + r.charged_output END AS known_tokens
FROM agent_model_request_bindings b
JOIN agent_model_reservations r ON r.operation_id = b.request_id AND r.owner_id = b.owner_id
    AND r.task_id = b.task_id AND r.run_id = b.run_id
JOIN agent_tasks t ON t.id = b.task_id AND t.owner_id = b.owner_id
JOIN agent_conversations c ON c.id = t.conversation_id AND c.owner_id = t.owner_id;

CREATE VIEW agent_workspace_activity AS
SELECT c.owner_id, c.id, c.title, a.occurred_at
FROM (
    SELECT owner_id, conversation_id, created_at AS occurred_at FROM agent_conversation_messages
    UNION ALL
    SELECT owner_id, conversation_id, created_at FROM agent_tasks
    UNION ALL
    SELECT owner_id, conversation_id, occurred_at FROM agent_workspace_model_requests
) a
JOIN agent_conversations c ON c.id = a.conversation_id AND c.owner_id = a.owner_id;

-- 应用编排只依赖这些模块投影，三种对象可以在同一快照中按最近活动统一分页。
CREATE VIEW workspace_object_activity AS
SELECT 'document'::text AS kind, owner_id, id, title, occurred_at FROM knowledge_workspace_activity
UNION ALL
SELECT 'capture', owner_id, id, title, occurred_at FROM capture_workspace_activity
UNION ALL
SELECT 'conversation', owner_id, id, title, occurred_at FROM agent_workspace_activity;

CREATE INDEX knowledge_versions_activity_idx ON knowledge_document_versions(owner_id, saved_at, document_id);
CREATE INDEX captures_activity_idx ON captures(owner_id, created_at, id) WHERE trashed_at IS NULL;
CREATE INDEX agent_messages_activity_idx ON agent_conversation_messages(owner_id, created_at, conversation_id);
CREATE INDEX agent_tasks_activity_idx ON agent_tasks(owner_id, created_at, conversation_id);
CREATE INDEX agent_requests_activity_idx ON agent_model_request_bindings(owner_id, created_at);
