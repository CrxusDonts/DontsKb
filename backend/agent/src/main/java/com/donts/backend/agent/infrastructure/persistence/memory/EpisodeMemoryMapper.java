package com.donts.backend.agent.infrastructure.persistence.memory;

import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

@Mapper
interface EpisodeMemoryMapper {
  @Select(
      """
      <script>
      WITH allowed AS (
        SELECT c.owner_id
        FROM agent_conversations c
        LEFT JOIN agent_memory_settings s ON s.owner_id = c.owner_id
        WHERE c.owner_id = #{owner} AND c.id = #{conversation} AND coalesce(s.enabled, true)
      ), terms(term) AS (
        VALUES
        <foreach item="term" collection="terms" separator=",">
          (CAST(#{term} AS text))
        </foreach>
      ), matched AS (
        SELECT t.id, q.term,
               CASE WHEN strpos(lower(t.goal), q.term) > 0
                       OR strpos(lower(t.original_goal), q.term) > 0 THEN 5 ELSE 3 END AS weight
        FROM allowed a
        JOIN agent_tasks t ON t.owner_id = a.owner_id
        CROSS JOIN terms q
        WHERE t.conversation_id != #{conversation}
          AND t.status IN ('completed', 'blocked', 'cancelled')
          AND lower(t.goal || ' ' || t.original_goal || ' ' || coalesce(t.answer, ''))
                LIKE '%' || q.term || '%'
        UNION ALL
        SELECT t.id, q.term, 6
        FROM allowed a
        JOIN agent_task_deliveries d ON d.owner_id = a.owner_id
        JOIN agent_tasks t ON t.id = d.task_id AND t.owner_id = d.owner_id
                          AND t.goal_revision = d.goal_revision
        CROSS JOIN terms q
        WHERE t.conversation_id != #{conversation}
          AND t.status IN ('completed', 'blocked', 'cancelled')
          AND lower(d.label) LIKE '%' || q.term || '%'
        UNION ALL
        SELECT t.id, q.term, 1
        FROM allowed a
        JOIN agent_conversations c ON c.owner_id = a.owner_id AND c.id != #{conversation}
        JOIN agent_tasks t ON t.conversation_id = c.id AND t.owner_id = c.owner_id
        CROSS JOIN terms q
        WHERE t.status IN ('completed', 'blocked', 'cancelled')
          AND lower(c.title) LIKE '%' || q.term || '%'
      ), per_term AS (
        SELECT id, term, max(weight) AS weight
        FROM matched
        GROUP BY id, term
      ), ranked AS (
        SELECT t.id, sum(h.weight * char_length(h.term)) AS score
        FROM per_term h
        JOIN agent_tasks t ON t.id = h.id AND t.owner_id = #{owner}
        JOIN agent_conversations c ON c.id = t.conversation_id AND c.owner_id = t.owner_id
        GROUP BY t.id
        ORDER BY score DESC, t.updated_at DESC, t.id
        LIMIT 5
      )
      SELECT t.id AS task_id, t.conversation_id, c.title AS conversation_title, t.status,
             left(t.goal, 500) AS goal,
             CASE WHEN t.answer IS NULL THEN NULL ELSE
               substring(t.answer FROM greatest(1, coalesce(excerpt.hit, 1) - 100) FOR 500)
             END AS answer_excerpt,
             coalesce(deliveries.items, '[]'::jsonb)::text AS deliveries_json,
             t.updated_at AS ended_at
      FROM ranked r
      JOIN agent_tasks t ON t.id = r.id AND t.owner_id = #{owner}
      JOIN agent_conversations c ON c.id = t.conversation_id AND c.owner_id = t.owner_id
      LEFT JOIN LATERAL (
        SELECT strpos(lower(t.answer), h.term) AS hit
        FROM per_term h
        WHERE h.id = t.id AND strpos(lower(t.answer), h.term) > 0
        ORDER BY char_length(h.term) DESC, hit
        LIMIT 1
      ) excerpt ON true
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object(
          'deliveryId', d.id, 'kind', d.kind, 'label', d.label, 'status', d.status
        ) ORDER BY d.priority DESC, d.ordinal) AS items
        FROM (
          SELECT d.id, d.kind, d.label, d.status, d.ordinal,
                 coalesce((SELECT sum(char_length(q.term)) FROM terms q
                   WHERE strpos(lower(d.label), q.term) > 0), 0) AS priority
          FROM agent_task_deliveries d
          WHERE d.owner_id = t.owner_id AND d.task_id = t.id AND d.goal_revision = t.goal_revision
          ORDER BY priority DESC, d.ordinal
          LIMIT 4
        ) d
      ) deliveries ON true
      ORDER BY r.score DESC, t.updated_at DESC, t.id
      </script>
      """)
  List<EpisodeMemoryRow> search(String owner, String conversation, List<String> terms);
}
