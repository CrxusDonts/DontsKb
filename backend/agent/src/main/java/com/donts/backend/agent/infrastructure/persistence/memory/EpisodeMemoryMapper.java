package com.donts.backend.agent.infrastructure.persistence.memory;

import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/** 跨会话情景记忆稀疏候选检索、近况浏览与结果详情加载 Mapper。 */
@Mapper
interface EpisodeMemoryMapper {
  @Select(
      """
      SELECT EXISTS(
        SELECT 1
        FROM agent_conversations c
        LEFT JOIN agent_account_settings s
          ON s.owner_id = c.owner_id AND s.setting_type = 'memory'
        WHERE c.owner_id = #{owner}
          AND c.id = #{conversation}
          AND coalesce((s.value->>'enabled')::boolean, true)
      )
      """)
  boolean isAllowed(@Param("owner") String owner, @Param("conversation") String conversation);

  @Select(
      """
      SELECT t.id AS task_id,
             t.conversation_id,
             c.title AS conversation_title,
             t.status,
             left(t.goal, 500) AS goal,
             CASE WHEN t.answer IS NULL THEN NULL ELSE left(t.answer, 500) END AS answer_excerpt,
             coalesce(deliveries.items, '[]'::jsonb)::text AS deliveries_json,
             t.updated_at AS ended_at
      FROM agent_tasks t
      JOIN agent_conversations c ON c.id = t.conversation_id AND c.owner_id = t.owner_id
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object(
          'deliveryId', d.id, 'kind', d.kind, 'label', d.label, 'status', d.status
        ) ORDER BY d.ordinal) AS items
        FROM (
          SELECT d.id, d.kind, d.label, d.status, d.ordinal
          FROM agent_task_deliveries d
          WHERE d.owner_id = t.owner_id AND d.task_id = t.id AND d.goal_revision = t.goal_revision
          ORDER BY d.ordinal
          LIMIT 4
        ) d
      ) deliveries ON true
      WHERE t.owner_id = #{owner}
        AND t.conversation_id != #{conversation}
        AND t.superseded_by_task_id IS NULL
        AND t.status IN ('completed', 'blocked', 'cancelled')
        AND t.updated_at >= clock_timestamp() - make_interval(days => CAST(#{recentDays} AS integer))
      ORDER BY t.updated_at DESC, t.id
      LIMIT #{limit}
      """)
  List<EpisodeMemoryRow> findRecentTasks(
      @Param("owner") String owner,
      @Param("conversation") String conversation,
      @Param("recentDays") int recentDays,
      @Param("limit") int limit);

  @Select(
      """
      <script>
      WITH
      <if test="substringTerms != null and !substringTerms.isEmpty()">
      sub_terms(term) AS (
        VALUES
        <foreach item="term" collection="substringTerms" separator=",">
          (CAST(#{term} AS text))
        </foreach>
      ),
      </if>
      <if test="exactWordTerms != null and !exactWordTerms.isEmpty()">
      exact_terms(term) AS (
        VALUES
        <foreach item="term" collection="exactWordTerms" separator=",">
          (CAST(#{term} AS text))
        </foreach>
      ),
      </if>
      matched AS (
        <if test="substringTerms != null and !substringTerms.isEmpty()">
        SELECT t.id, q.term,
               CASE WHEN strpos(lower(t.goal), q.term) &gt; 0
                       OR strpos(lower(t.original_goal), q.term) &gt; 0 THEN 5 ELSE 3 END AS weight
        FROM agent_tasks t
        CROSS JOIN sub_terms q
        WHERE t.owner_id = #{owner}
          AND t.conversation_id != #{conversation}
          AND t.superseded_by_task_id IS NULL
          AND t.status IN ('completed', 'blocked', 'cancelled')
          AND (CAST(#{recentDays} AS integer) IS NULL
               OR t.updated_at &gt;= clock_timestamp() - make_interval(days => CAST(#{recentDays} AS integer)))
          AND lower(t.goal || ' ' || t.original_goal || ' ' || coalesce(t.answer, ''))
                LIKE '%' || q.term || '%'
        UNION ALL
        SELECT t.id, q.term, 6 AS weight
        FROM agent_task_deliveries d
        JOIN agent_tasks t ON t.id = d.task_id AND t.owner_id = d.owner_id
                          AND t.goal_revision = d.goal_revision
        CROSS JOIN sub_terms q
        WHERE d.owner_id = #{owner}
          AND t.conversation_id != #{conversation}
          AND t.superseded_by_task_id IS NULL
          AND t.status IN ('completed', 'blocked', 'cancelled')
          AND (CAST(#{recentDays} AS integer) IS NULL
               OR t.updated_at &gt;= clock_timestamp() - make_interval(days => CAST(#{recentDays} AS integer)))
          AND lower(d.label) LIKE '%' || q.term || '%'
        UNION ALL
        SELECT t.id, q.term, 1 AS weight
        FROM agent_conversations c
        JOIN agent_tasks t ON t.conversation_id = c.id AND t.owner_id = c.owner_id
        CROSS JOIN sub_terms q
        WHERE c.owner_id = #{owner}
          AND c.id != #{conversation}
          AND t.superseded_by_task_id IS NULL
          AND t.status IN ('completed', 'blocked', 'cancelled')
          AND (CAST(#{recentDays} AS integer) IS NULL
               OR t.updated_at &gt;= clock_timestamp() - make_interval(days => CAST(#{recentDays} AS integer)))
          AND lower(c.title) LIKE '%' || q.term || '%'
        </if>
        <if test="substringTerms != null and !substringTerms.isEmpty() and exactWordTerms != null and !exactWordTerms.isEmpty()">
        UNION ALL
        </if>
        <if test="exactWordTerms != null and !exactWordTerms.isEmpty()">
        SELECT t.id, q.term,
               CASE WHEN lower(t.goal) ~ ('\\m' || q.term || '\\M')
                       OR lower(t.original_goal) ~ ('\\m' || q.term || '\\M') THEN 5 ELSE 3 END AS weight
        FROM agent_tasks t
        CROSS JOIN exact_terms q
        WHERE t.owner_id = #{owner}
          AND t.conversation_id != #{conversation}
          AND t.superseded_by_task_id IS NULL
          AND t.status IN ('completed', 'blocked', 'cancelled')
          AND (CAST(#{recentDays} AS integer) IS NULL
               OR t.updated_at &gt;= clock_timestamp() - make_interval(days => CAST(#{recentDays} AS integer)))
          AND lower(t.goal || ' ' || t.original_goal || ' ' || coalesce(t.answer, ''))
                ~ ('\\m' || q.term || '\\M')
        UNION ALL
        SELECT t.id, q.term, 6 AS weight
        FROM agent_task_deliveries d
        JOIN agent_tasks t ON t.id = d.task_id AND t.owner_id = d.owner_id
                          AND t.goal_revision = d.goal_revision
        CROSS JOIN exact_terms q
        WHERE d.owner_id = #{owner}
          AND t.conversation_id != #{conversation}
          AND t.superseded_by_task_id IS NULL
          AND t.status IN ('completed', 'blocked', 'cancelled')
          AND (CAST(#{recentDays} AS integer) IS NULL
               OR t.updated_at &gt;= clock_timestamp() - make_interval(days => CAST(#{recentDays} AS integer)))
          AND lower(d.label) ~ ('\\m' || q.term || '\\M')
        UNION ALL
        SELECT t.id, q.term, 1 AS weight
        FROM agent_conversations c
        JOIN agent_tasks t ON t.conversation_id = c.id AND t.owner_id = c.owner_id
        CROSS JOIN exact_terms q
        WHERE c.owner_id = #{owner}
          AND c.id != #{conversation}
          AND t.superseded_by_task_id IS NULL
          AND t.status IN ('completed', 'blocked', 'cancelled')
          AND (CAST(#{recentDays} AS integer) IS NULL
               OR t.updated_at &gt;= clock_timestamp() - make_interval(days => CAST(#{recentDays} AS integer)))
          AND lower(c.title) ~ ('\\m' || q.term || '\\M')
        </if>
      ), per_term AS (
        SELECT id, term, max(weight) AS weight
        FROM matched
        GROUP BY id, term
      )
      SELECT t.id, t.updated_at
      FROM per_term h
      JOIN agent_tasks t ON t.id = h.id AND t.owner_id = #{owner}
        AND t.superseded_by_task_id IS NULL
      JOIN agent_conversations c ON c.id = t.conversation_id AND c.owner_id = t.owner_id
      GROUP BY t.id, t.updated_at
      ORDER BY sum(h.weight * char_length(h.term)) DESC, t.updated_at DESC, t.id
      LIMIT #{limit}
      </script>
      """)
  List<RankedCandidate> searchSparseCandidates(
      @Param("owner") String owner,
      @Param("conversation") String conversation,
      @Param("substringTerms") List<String> substringTerms,
      @Param("exactWordTerms") List<String> exactWordTerms,
      @Param("recentDays") Integer recentDays,
      @Param("limit") int limit);

  @Select(
      """
      <script>
      WITH selected(id) AS (
        VALUES
        <foreach item="taskId" collection="taskIds" separator=",">
          (CAST(#{taskId} AS varchar(36)))
        </foreach>
      )
      <if test="highlightTerms != null and !highlightTerms.isEmpty()">
      , terms(term) AS (
        VALUES
        <foreach item="term" collection="highlightTerms" separator=",">
          (CAST(#{term} AS text))
        </foreach>
      )
      </if>
      SELECT t.id AS task_id,
             t.conversation_id,
             c.title AS conversation_title,
             t.status,
             left(t.goal, 500) AS goal,
             <choose>
               <when test="highlightTerms != null and !highlightTerms.isEmpty()">
                 CASE WHEN t.answer IS NULL THEN NULL ELSE
                   substring(t.answer FROM greatest(1, coalesce(excerpt.hit, 1) - 100) FOR 500)
                 END AS answer_excerpt,
               </when>
               <otherwise>
                 CASE WHEN t.answer IS NULL THEN NULL ELSE left(t.answer, 500) END AS answer_excerpt,
               </otherwise>
             </choose>
             coalesce(deliveries.items, '[]'::jsonb)::text AS deliveries_json,
             t.updated_at AS ended_at
      FROM selected s
      JOIN agent_tasks t ON t.id = s.id AND t.owner_id = #{owner}
      JOIN agent_conversations c ON c.id = t.conversation_id AND c.owner_id = t.owner_id
      <if test="highlightTerms != null and !highlightTerms.isEmpty()">
      LEFT JOIN LATERAL (
        SELECT strpos(lower(t.answer), q.term) AS hit
        FROM terms q
        WHERE strpos(lower(t.answer), q.term) &gt; 0
        ORDER BY char_length(q.term) DESC, hit
        LIMIT 1
      ) excerpt ON true
      </if>
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object(
          'deliveryId', d.id, 'kind', d.kind, 'label', d.label, 'status', d.status
        ) ORDER BY d.priority DESC, d.ordinal) AS items
        FROM (
          SELECT d.id, d.kind, d.label, d.status, d.ordinal,
                 <choose>
                   <when test="highlightTerms != null and !highlightTerms.isEmpty()">
                     coalesce((SELECT sum(char_length(q.term)) FROM terms q
                       WHERE strpos(lower(d.label), q.term) &gt; 0), 0) AS priority
                   </when>
                   <otherwise>
                     0 AS priority
                   </otherwise>
                 </choose>
          FROM agent_task_deliveries d
          WHERE d.owner_id = t.owner_id AND d.task_id = t.id AND d.goal_revision = t.goal_revision
          ORDER BY priority DESC, d.ordinal
          LIMIT 4
        ) d
      ) deliveries ON true
      WHERE t.conversation_id != #{conversation}
        AND t.superseded_by_task_id IS NULL
        AND t.status IN ('completed', 'blocked', 'cancelled')
      </script>
      """)
  List<EpisodeMemoryRow> loadHitsByTaskIds(
      @Param("owner") String owner,
      @Param("conversation") String conversation,
      @Param("taskIds") List<String> taskIds,
      @Param("highlightTerms") List<String> highlightTerms);
}
