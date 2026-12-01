package com.donts.backend.application.activity;

import com.donts.backend.application.activity.dto.ModelActivity;
import com.donts.backend.application.activity.dto.WorkspaceActivityDay;
import com.donts.backend.application.activity.dto.WorkspaceActivityItem;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

/** 只读取模块发布的工作区视图，时间条件保留在原始时间戳上以使用账号时间索引。 */
@Mapper
interface WorkspaceActivityMapper {
  String PERIOD =
      """
      WHERE owner_id = #{owner} AND occurred_at >= COALESCE(CAST(#{start} AS timestamptz), '-infinity'::timestamptz)
          AND occurred_at < #{end}
      """;

  @Select("SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name=#{zone})")
  boolean supportsZone(String zone);

  @Select(
      """
      SELECT (occurred_at AT TIME ZONE #{zone})::date AS date,
          COUNT(DISTINCT id) FILTER (WHERE kind='document') AS edited_pages,
          COUNT(DISTINCT id) FILTER (WHERE kind='capture') AS new_captures,
          COUNT(DISTINCT id) FILTER (WHERE kind='conversation') AS active_conversations
      FROM workspace_object_activity
      """
          + PERIOD
          + """
      GROUP BY GROUPING SETS ((date), ())
      ORDER BY date NULLS LAST
      """)
  List<WorkspaceActivityDay> counts(String owner, Instant start, Instant end, String zone);

  @Select(
      """
      WITH models AS (
          SELECT model_name, COUNT(*) AS requests, SUM(known_tokens) AS tokens,
              COUNT(*) FILTER (WHERE known_tokens IS NULL) AS unknown
          FROM agent_workspace_model_requests
      """
          + PERIOD
          + """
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

  @Select("SELECT COUNT(DISTINCT (kind,id)) FROM workspace_object_activity " + PERIOD)
  long countDay(String owner, Instant start, Instant end);

  @Select(
      """
      WITH page AS MATERIALIZED (
        SELECT kind, id, MAX(title) AS title, MAX(occurred_at) AS recent FROM workspace_object_activity
      """
          + PERIOD
          + """
        GROUP BY kind, id
        ORDER BY recent DESC, kind COLLATE "C", id COLLATE "C"
        LIMIT #{limit} OFFSET #{offset}
      )
      SELECT p.kind,p.id,
          CASE WHEN p.kind='document' AND btrim(p.title) IN ('','未命名页面')
              THEN (SELECT k.title FROM knowledge_workspace_unnamed_titles k WHERE k.owner_id=#{owner} AND k.id=p.id)
              ELSE p.title END AS title
      FROM page p ORDER BY p.recent DESC,p.kind COLLATE "C",p.id COLLATE "C"
      """)
  List<WorkspaceActivityItem> items(
      String owner, Instant start, Instant end, int limit, long offset);
}
