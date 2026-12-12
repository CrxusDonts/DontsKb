package com.donts.backend.application.activity;

import com.donts.backend.application.activity.dto.ModelActivity;
import com.donts.backend.application.activity.dto.WorkspaceActivityDay;
import com.donts.backend.application.activity.dto.WorkspaceActivityRow;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

/** 直接从各业务基表聚合工作区对象活动与模型用量，时间条件保留在原始时间戳上以使用账号时间索引。 */
@Mapper
interface WorkspaceActivityMapper {
  /** 会话活跃度和模型用量共用同一请求口径，结算状态只影响 Token 小计。 */
  String MODEL_REQUESTS_CTE =
      """
      model_requests AS (
          SELECT mc.owner_id, t.conversation_id, mc.created_at,
              mc.binding, mc.settled, mc.input_tokens, mc.charged_output
          FROM agent_model_calls mc
          JOIN agent_tasks t
            ON t.id = mc.task_id AND t.owner_id = mc.owner_id
          WHERE mc.binding IS NOT NULL
            AND mc.reserved_output IS NOT NULL
            AND mc.owner_id = #{owner}
            AND mc.created_at >= COALESCE(CAST(#{start} AS timestamptz), '-infinity'::timestamptz)
            AND mc.created_at < #{end}
      )
      """;

  /** 按账号与半开时间区间从知识库、收集箱和 Agent 对话基表聚合对象活动。 */
  String OBJECT_ACTIVITY_CTE =
      MODEL_REQUESTS_CTE
          + """
      , object_activity AS (
          SELECT 'document'::text AS kind, d.owner_id, d.id, d.title, v.saved_at AS occurred_at
          FROM knowledge_document_versions v
          JOIN knowledge_documents d
            ON d.id = v.document_id AND d.owner_id = v.owner_id
          WHERE d.trashed_at IS NULL
            AND v.owner_id = #{owner}
            AND v.saved_at >= COALESCE(CAST(#{start} AS timestamptz), '-infinity'::timestamptz)
            AND v.saved_at < #{end}
          UNION ALL
          SELECT 'capture'::text AS kind, c.owner_id, c.id, c.title, c.created_at AS occurred_at
          FROM captures c
          WHERE c.trashed_at IS NULL
            AND c.owner_id = #{owner}
            AND c.created_at >= COALESCE(CAST(#{start} AS timestamptz), '-infinity'::timestamptz)
            AND c.created_at < #{end}
          UNION ALL
          SELECT 'conversation'::text AS kind, c.owner_id, c.id, c.title, a.occurred_at
          FROM (
              SELECT m.owner_id, m.conversation_id, m.created_at AS occurred_at
              FROM agent_conversation_messages m
              WHERE m.owner_id = #{owner}
                AND m.created_at >= COALESCE(CAST(#{start} AS timestamptz), '-infinity'::timestamptz)
                AND m.created_at < #{end}
              UNION ALL
              SELECT t.owner_id, t.conversation_id, t.created_at AS occurred_at
              FROM agent_tasks t
              WHERE t.owner_id = #{owner}
                AND t.created_at >= COALESCE(CAST(#{start} AS timestamptz), '-infinity'::timestamptz)
                AND t.created_at < #{end}
              UNION ALL
              SELECT owner_id, conversation_id, created_at AS occurred_at
              FROM model_requests
          ) a
          JOIN agent_conversations c
            ON c.id = a.conversation_id AND c.owner_id = a.owner_id
      )
      """;

  @Select("SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name=#{zone})")
  boolean supportsZone(String zone);

  @Select(
      "WITH "
          + OBJECT_ACTIVITY_CTE
          + """
          SELECT (occurred_at AT TIME ZONE #{zone})::date AS date,
              COUNT(DISTINCT id) FILTER (WHERE kind='document') AS edited_pages,
              COUNT(DISTINCT id) FILTER (WHERE kind='capture') AS new_captures,
              COUNT(DISTINCT id) FILTER (WHERE kind='conversation') AS active_conversations
          FROM object_activity
          GROUP BY GROUPING SETS ((date), ())
          ORDER BY date NULLS LAST
          """)
  List<WorkspaceActivityDay> counts(String owner, Instant start, Instant end, String zone);

  @Select(
      "WITH "
          + MODEL_REQUESTS_CTE
          + """
      , usage_by_request AS (
          SELECT NULLIF(mc.binding #>> '{model,name}', '') AS model_name,
              CASE WHEN mc.settled THEN mc.input_tokens::bigint + mc.charged_output END AS known_tokens
          FROM model_requests mc
          JOIN agent_conversations c
            ON c.id = mc.conversation_id AND c.owner_id = mc.owner_id
      ),
      models AS (
          SELECT model_name,
              COUNT(*) AS requests,
              SUM(known_tokens) AS tokens,
              COUNT(*) FILTER (WHERE known_tokens IS NULL) AS unknown
          FROM usage_by_request
          GROUP BY model_name
      )
      SELECT COALESCE(SUM(requests),0) AS model_requests,
          CASE WHEN COUNT(*)=0 THEN 0 ELSE SUM(tokens) END AS known_tokens,
          COALESCE(SUM(unknown),0) AS unknown_requests,
          (SELECT model_name FROM models WHERE model_name IS NOT NULL
           ORDER BY requests DESC, model_name COLLATE "C" LIMIT 1) AS top_model
      FROM models
      """)
  ModelActivity models(String owner, Instant start, Instant end);

  /** 只聚合一次当天活动。即使请求页为空，左连接仍保留一行总数。 */
  @Select(
      "WITH "
          + OBJECT_ACTIVITY_CTE
          + """
      , objects AS MATERIALIZED (
          SELECT kind, id, MAX(title) AS title, MAX(occurred_at) AS recent
          FROM object_activity
          GROUP BY kind, id
      ), page AS MATERIALIZED (
          SELECT kind, id, title, recent FROM objects
          ORDER BY recent DESC, kind COLLATE "C", id COLLATE "C"
          LIMIT #{limit} OFFSET #{offset}
      )
      SELECT p.kind, p.id,
          CASE WHEN p.kind = 'document' AND btrim(p.title) IN ('', '未命名页面')
              THEN (
                  SELECT CASE
                      WHEN length(s.sentence) > 40 THEN left(s.sentence, 40) || '…'
                      ELSE COALESCE(NULLIF(s.sentence, ''), '未命名页面')
                  END
                  FROM knowledge_documents d
                  CROSS JOIN LATERAL (
                      SELECT btrim(regexp_replace(
                          substring(d.search_text, '(?n)^[[:blank:]]*([^[:space:]].*)'),
                          '[[:space:]]+', ' ', 'g'
                      )) AS first_line
                  ) l
                  CROSS JOIN LATERAL (
                      SELECT substring(l.first_line, '^.*?(?:[。！？]|[.!?](?= |$)|$)') AS sentence
                  ) s
                  WHERE d.trashed_at IS NULL AND d.owner_id = #{owner} AND d.id = p.id
              )
              ELSE p.title END AS title,
          totals.total
      FROM (SELECT COUNT(*) AS total FROM objects) totals
      LEFT JOIN page p ON TRUE
      ORDER BY p.recent DESC, p.kind COLLATE "C", p.id COLLATE "C"
      """)
  List<WorkspaceActivityRow> items(
      String owner, Instant start, Instant end, int limit, long offset);
}
