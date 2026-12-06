package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.RunLease;
import java.time.Instant;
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

  /** 轨迹步骤的权威投影列，顺序与 {@link DelegatedTaskStepRow} 构造参数一致。 */
  String STEP_COLUMNS =
      "SELECT id,step_no,kind,status,title,detail_summary,input_json,output_preview,"
          + "material_id,duration_ms::bigint AS duration_ms,started_at,finished_at "
          + "FROM agent_delegated_task_steps ";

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
      SELECT COALESCE(MAX(step_no),0)+1 FROM agent_delegated_task_steps
      WHERE delegated_task_id=#{childId}
      """)
  int nextStepNo(@Param("childId") String childId);

  @Insert(
      """
      INSERT INTO agent_delegated_task_steps(
          id,delegated_task_id,parent_task_id,owner_id,step_no,kind,status,title,
          detail_summary,input_json,output_preview,material_id,duration_ms,started_at,finished_at)
      VALUES(
          #{step.id},#{childId},#{parentTaskId},#{ownerId},#{step.stepNo},#{step.kind},
          #{step.status},#{step.title},#{step.detailSummary},#{step.inputJson},
          #{step.outputPreview},#{step.materialId},#{step.durationMs},
          #{step.startedAt},#{step.finishedAt})
      """)
  void insertStep(
      @Param("childId") String childId,
      @Param("parentTaskId") String parentTaskId,
      @Param("ownerId") String ownerId,
      @Param("step") DelegatedTaskStepRow step);

  @Update(
      """
      UPDATE agent_delegated_task_steps
      SET status=#{status},
          detail_summary=COALESCE(#{detailSummary},detail_summary),
          output_preview=#{outputPreview},
          material_id=COALESCE(#{materialId},material_id),
          duration_ms=#{durationMs},
          finished_at=#{finishedAt}
      WHERE id=#{stepId} AND delegated_task_id=#{childId} AND parent_task_id=#{parentTaskId}
        AND owner_id=#{ownerId} AND status='running'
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
      UPDATE agent_delegated_task_steps
      SET status=#{status},
          finished_at=#{finishedAt}
      WHERE delegated_task_id=#{childId} AND parent_task_id=#{parentTaskId}
        AND owner_id=#{ownerId} AND status='running'
      """)
  int closeRunningSteps(
      @Param("childId") String childId,
      @Param("parentTaskId") String parentTaskId,
      @Param("ownerId") String ownerId,
      @Param("status") String status,
      @Param("finishedAt") Instant finishedAt);

  @Select(
      STEP_COLUMNS
          + """
      WHERE delegated_task_id=#{childId} AND parent_task_id=#{taskId} AND owner_id=#{ownerId}
        AND step_no>#{afterStep}
      ORDER BY step_no ASC
      """)
  List<DelegatedTaskStepRow> stepsAfter(
      @Param("ownerId") String ownerId,
      @Param("taskId") String taskId,
      @Param("childId") String childId,
      @Param("afterStep") int afterStep);

  @Select(
      """
      SELECT m.id,m.title,m.document_id,m.capture_id,m.revision,m.characters
      FROM agent_delegated_task_steps s
      JOIN agent_task_materials m
        ON m.id=s.material_id AND m.owner_id=s.owner_id
      WHERE s.delegated_task_id=#{childId} AND s.parent_task_id=#{taskId}
        AND s.owner_id=#{ownerId} AND s.material_id IS NOT NULL
      GROUP BY m.id,m.title,m.document_id,m.capture_id,m.revision,m.characters
      ORDER BY MIN(s.step_no) ASC,m.id ASC
      """)
  List<DelegatedTaskMaterialRow> materials(
      @Param("ownerId") String ownerId,
      @Param("taskId") String taskId,
      @Param("childId") String childId);
}
