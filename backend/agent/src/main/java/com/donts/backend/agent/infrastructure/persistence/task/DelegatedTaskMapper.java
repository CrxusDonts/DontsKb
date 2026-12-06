package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** 受父任务租约保护的派生子任务与轨迹步骤持久化 Mapper。 */
@Mapper
public interface DelegatedTaskMapper {
  /** 派生任务的权威投影列，顺序与 {@link DelegatedTaskRow} 构造参数一致。 */
  String COLUMNS =
      "SELECT id,parent_task_id,owner_id,goal_revision,run_id,fingerprint,"
          + "goal,role,context_text,status,summary,current_activity,"
          + "iteration_count,max_iterations,tool_call_count,trace_version,"
          + "error_code,error_message,error_diagnostic,truncated,"
          + "full_result_ref,full_result_chars,started_at,finished_at,"
          + "duration_ms::bigint AS duration_ms FROM agent_delegated_tasks ";

  @Select(
      COLUMNS
          + """
      WHERE parent_task_id=#{lease.taskId} AND owner_id=#{lease.ownerId}
        AND goal_revision=#{lease.goalRevision} ORDER BY ordinal
      """)
  List<DelegatedTaskRow> current(@Param("lease") RunLease lease);

  @Select(
      COLUMNS
          + """
      WHERE parent_task_id=#{lease.taskId} AND owner_id=#{lease.ownerId}
        AND goal_revision=#{lease.goalRevision} AND id=#{id}
      """)
  DelegatedTaskRow get(@Param("lease") RunLease lease, @Param("id") String id);

  @Select(
      COLUMNS
          + """
      WHERE parent_task_id=#{taskId} AND owner_id=#{ownerId} AND id=#{childId}
      """)
  DelegatedTaskRow findOwned(
      @Param("ownerId") String ownerId,
      @Param("taskId") String taskId,
      @Param("childId") String childId);

  @Select(
      """
      SELECT count(*) FROM agent_delegated_tasks
      WHERE parent_task_id=#{lease.taskId} AND owner_id=#{lease.ownerId}
        AND goal_revision=#{lease.goalRevision}
      """)
  int countInGoalRevision(@Param("lease") RunLease lease);

  @Select(
      """
      SELECT input_hash AS fingerprint,payload::text AS child_ids FROM agent_tool_calls
      WHERE task_id=#{lease.taskId} AND owner_id=#{lease.ownerId}
        AND goal_revision=#{lease.goalRevision} AND call_kind='delegation' AND call_id=#{callId}
      """)
  DelegationCall call(@Param("lease") RunLease lease, @Param("callId") String callId);

  @Insert(
      """
      INSERT INTO agent_delegated_tasks(
          id,parent_task_id,owner_id,goal_revision,run_id,ordinal,
          goal,role,context_text,fingerprint,status,max_iterations,started_at)
      VALUES(
          #{row.id},#{lease.taskId},#{lease.ownerId},#{lease.goalRevision},#{lease.runId},#{ordinal},
          #{row.goal},#{row.role},#{row.contextText},#{row.fingerprint},'running',
          #{row.maxIterations},#{row.startedAt})
      """)
  void insert(
      @Param("lease") RunLease lease,
      @Param("ordinal") int ordinal,
      @Param("row") DelegatedTaskRow row);

  @Insert(
      """
      INSERT INTO agent_tool_calls(id,owner_id,task_id,run_id,goal_revision,call_kind,call_id,input_hash,payload)
      VALUES(gen_random_uuid()::text,#{lease.ownerId},#{lease.taskId},#{lease.runId},
          #{lease.goalRevision},'delegation',#{callId},#{fingerprint},CAST(#{childIds} AS jsonb))
      """)
  void record(
      @Param("lease") RunLease lease,
      @Param("callId") String callId,
      @Param("fingerprint") String fingerprint,
      @Param("childIds") String childIds);

  @Update(
      """
      UPDATE agent_delegated_tasks
      SET iteration_count=GREATEST(iteration_count,#{iteration}),
          current_activity=#{activity},
          trace_version=trace_version+1
      WHERE id=#{childId} AND parent_task_id=#{lease.taskId} AND owner_id=#{lease.ownerId}
        AND goal_revision=#{lease.goalRevision} AND run_id=#{lease.runId} AND status='running'
      """)
  int updateIteration(
      @Param("lease") RunLease lease,
      @Param("childId") String childId,
      @Param("iteration") int iteration,
      @Param("activity") String activity);

  @Update(
      """
      UPDATE agent_delegated_tasks
      SET tool_call_count=tool_call_count+#{toolDelta},
          current_activity=COALESCE(#{activity},current_activity),
          trace_version=trace_version+1
      WHERE id=#{childId} AND parent_task_id=#{lease.taskId} AND owner_id=#{lease.ownerId}
        AND goal_revision=#{lease.goalRevision} AND run_id=#{lease.runId} AND status='running'
      """)
  int touchProgress(
      @Param("lease") RunLease lease,
      @Param("childId") String childId,
      @Param("toolDelta") int toolDelta,
      @Param("activity") String activity);

  @Update(
      """
      UPDATE agent_delegated_tasks
      SET status=#{status},
          summary=#{summary},
          current_activity=NULL,
          error_code=#{errorCode},
          error_message=#{errorMessage},
          error_diagnostic=#{errorDiagnostic},
          truncated=#{truncated},
          full_result_ref=#{fullResultRef},
          full_result_chars=#{fullResultChars},
          finished_at=#{finishedAt},
          duration_ms=#{durationMs},
          trace_version=trace_version+1
      WHERE id=#{id} AND parent_task_id=#{lease.taskId} AND owner_id=#{lease.ownerId}
        AND goal_revision=#{lease.goalRevision} AND run_id=#{lease.runId} AND status='running'
      """)
  int finish(
      @Param("lease") RunLease lease,
      @Param("id") String id,
      @Param("status") String status,
      @Param("summary") String summary,
      @Param("errorCode") String errorCode,
      @Param("errorMessage") String errorMessage,
      @Param("errorDiagnostic") String errorDiagnostic,
      @Param("truncated") boolean truncated,
      @Param("fullResultRef") String fullResultRef,
      @Param("fullResultChars") Integer fullResultChars,
      @Param("finishedAt") Instant finishedAt,
      @Param("durationMs") Integer durationMs);

  @Update(
      """
      UPDATE agent_delegated_tasks
      SET status='cancelled',
          summary=COALESCE(summary,#{errorMessage}),
          current_activity=NULL,
          error_code=#{errorCode},
          error_message=#{errorMessage},
          finished_at=#{finishedAt},
          duration_ms=#{durationMs},
          trace_version=trace_version+1
      WHERE id=#{childId} AND parent_task_id=#{taskId} AND owner_id=#{ownerId} AND status='running'
      """)
  int cancelOwned(
      @Param("ownerId") String ownerId,
      @Param("taskId") String taskId,
      @Param("childId") String childId,
      @Param("errorCode") String errorCode,
      @Param("errorMessage") String errorMessage,
      @Param("finishedAt") Instant finishedAt,
      @Param("durationMs") Integer durationMs);

  @Select(
      """
      SELECT COALESCE(MAX((elem->>'stepNo')::integer),0)+1
      FROM agent_delegated_tasks d
      LEFT JOIN LATERAL jsonb_array_elements(d.steps) elem ON true
      WHERE d.id=#{childId}
      """)
  int nextStepNo(@Param("childId") String childId);

  @Update(
      """
      UPDATE agent_delegated_tasks
      SET steps=steps || jsonb_build_array(CAST(#{stepJson} AS jsonb))
      WHERE id=#{childId} AND parent_task_id=#{parentTaskId} AND owner_id=#{ownerId}
      """)
  void appendStep(
      @Param("childId") String childId,
      @Param("parentTaskId") String parentTaskId,
      @Param("ownerId") String ownerId,
      @Param("stepJson") String stepJson);

  /** 将强类型轨迹步骤序列化后原子追加到 {@code agent_delegated_tasks.steps}。 */
  default void insertStep(
      String childId, String parentTaskId, String ownerId, DelegatedTaskStepRow step) {
    appendStep(childId, parentTaskId, ownerId, JsonUtils.toJson(step));
  }

  @Update(
      """
      UPDATE agent_delegated_tasks
      SET steps=COALESCE(
          (SELECT jsonb_agg(
              CASE
                  WHEN elem->>'id'=#{stepId} AND elem->>'status'='running' THEN
                      elem || jsonb_build_object(
                          'status', CAST(#{status} AS text),
                          'detailSummary', COALESCE(CAST(#{detailSummary} AS text), elem->>'detailSummary'),
                          'outputPreview', CAST(#{outputPreview} AS text),
                          'materialId', COALESCE(CAST(#{materialId} AS text), elem->>'materialId'),
                          'durationMs', CAST(#{durationMs} AS integer),
                          'finishedAt', CAST(#{finishedAt} AS timestamptz)
                      )
                  ELSE elem
              END
              ORDER BY ord
          ) FROM jsonb_array_elements(steps) WITH ORDINALITY AS t(elem, ord)),
          '[]'::jsonb
      )
      WHERE id=#{childId} AND parent_task_id=#{parentTaskId} AND owner_id=#{ownerId}
        AND EXISTS (
            SELECT 1 FROM jsonb_array_elements(steps) e
            WHERE e->>'id'=#{stepId} AND e->>'status'='running'
        )
      """)
  int finishStep(
      @Param("childId") String childId,
      @Param("parentTaskId") String parentTaskId,
      @Param("ownerId") String ownerId,
      @Param("stepId") String stepId,
      @Param("status") String status,
      @Param("detailSummary") String detailSummary,
      @Param("outputPreview") String outputPreview,
      @Param("materialId") String materialId,
      @Param("durationMs") Integer durationMs,
      @Param("finishedAt") Instant finishedAt);

  @Update(
      """
      UPDATE agent_delegated_tasks
      SET steps=COALESCE(
          (SELECT jsonb_agg(
              CASE
                  WHEN elem->>'status'='running' THEN
                      elem || jsonb_build_object(
                          'status', CAST(#{status} AS text),
                          'finishedAt', CAST(#{finishedAt} AS timestamptz)
                      )
                  ELSE elem
              END
              ORDER BY ord
          ) FROM jsonb_array_elements(steps) WITH ORDINALITY AS t(elem, ord)),
          '[]'::jsonb
      )
      WHERE id=#{childId} AND parent_task_id=#{parentTaskId} AND owner_id=#{ownerId}
        AND EXISTS (
            SELECT 1 FROM jsonb_array_elements(steps) e
            WHERE e->>'status'='running'
        )
      """)
  int closeRunningSteps(
      @Param("childId") String childId,
      @Param("parentTaskId") String parentTaskId,
      @Param("ownerId") String ownerId,
      @Param("status") String status,
      @Param("finishedAt") Instant finishedAt);

  @Select(
      """
      SELECT steps::text FROM agent_delegated_tasks
      WHERE id=#{childId} AND parent_task_id=#{taskId} AND owner_id=#{ownerId}
      """)
  String stepsJson(
      @Param("ownerId") String ownerId,
      @Param("taskId") String taskId,
      @Param("childId") String childId);

  /** 按 {@code stepNo > afterStep} 过滤并按步骤序号升序返回内联轨迹步骤。 */
  default List<DelegatedTaskStepRow> stepsAfter(
      String ownerId, String taskId, String childId, int afterStep) {
    String json = stepsJson(ownerId, taskId, childId);
    if (json == null || json.isBlank()) {
      return List.of();
    }
    DelegatedTaskStepRow[] decoded = JsonUtils.fromJson(json, DelegatedTaskStepRow[].class);
    return Arrays.stream(decoded)
        .filter(step -> step.stepNo() > afterStep)
        .sorted(Comparator.comparingInt(DelegatedTaskStepRow::stepNo))
        .toList();
  }

  @Select(
      """
      SELECT m.id,m.title,m.document_id,m.capture_id,m.revision,m.characters
      FROM agent_delegated_tasks d
      CROSS JOIN LATERAL jsonb_array_elements(d.steps) s
      JOIN agent_task_materials m
        ON m.id=(s->>'materialId') AND m.owner_id=d.owner_id
      WHERE d.id=#{childId} AND d.parent_task_id=#{taskId}
        AND d.owner_id=#{ownerId} AND NULLIF(s->>'materialId','') IS NOT NULL
      GROUP BY m.id,m.title,m.document_id,m.capture_id,m.revision,m.characters
      ORDER BY MIN((s->>'stepNo')::integer) ASC,m.id ASC
      """)
  List<DelegatedTaskMaterialRow> materials(
      @Param("ownerId") String ownerId,
      @Param("taskId") String taskId,
      @Param("childId") String childId);
}
