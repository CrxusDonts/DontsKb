package com.donts.backend.agent.infrastructure.persistence.task;

import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 任务聚合、调度领取、CAS 状态迁移、运行租约、控制动作与逐项交付的专属 MyBatis Mapper。
 */
@Mapper
public interface TaskMapper {
  /** 冻结材料在候选列表与引用证据中共用的公开字段。 */
  String MATERIAL_JSON =
      "jsonb_build_object('id',m.id,'documentId',m.document_id,'captureId',m.capture_id,'externalSource',m.external_source,'title',m.title,'revision',m.revision,'sha256',m.sha256,'characters',m.characters,'readCharacters',m.read_characters,'byteSize',m.byte_size,'card',m.card_json)";

  /**
   * 阻止同会话继续领取任务的活跃状态集合。
   */
  String ACTIVE_STATUSES = "'running','stopping','waiting_confirmation'";

  /**
   * 仅领取当前 V2 能力快照与当前预算周期策略完整的排队任务。
   */
  String CURRENT_ELIGIBLE =
      " AND t.attributes->'capabilities'->>'schemaVersion'='2'"
          + " AND jsonb_typeof(t.attributes->'executionPolicies'->(t.budget_epoch::text)->'limits')='object'"
          + " AND jsonb_typeof(t.attributes->'executionPolicies'->(t.budget_epoch::text)->'initialOptions')='object'"
          + " AND COALESCE(t.attributes->'executionPolicies'->(t.budget_epoch::text)->>'modelId','')<>''"
          + " AND COALESCE(t.attributes->'executionPolicies'->(t.budget_epoch::text)->>'modelVersion','')<>''"
          + " AND t.attributes->'executionPolicies'->(t.budget_epoch::text)->>'ownerId'=t.owner_id"
          + " AND t.attributes->'executionPolicies'->(t.budget_epoch::text)->>'taskId'=t.id"
          + " AND t.attributes->'executionPolicies'->(t.budget_epoch::text)->>'budgetEpoch'=t.budget_epoch::text";

  /**
   * 权威任务读取投影，合并累计预算、材料、提案、逐项交付与工作区产物摘要。
   */
  String TASK_SELECT =
      "SELECT t.id,t.conversation_id,t.owner_id,t.operation_id,t.session_digest,t.goal,"
          + "COALESCE((t.attributes->'capabilities'->'executionInputs'->>'readOnly')::boolean,false) AS read_only,"
          + "t.goal_revision,t.status,t.model_id,t.model_version,t.thinking_bytes,t.answer,"
          + "(SELECT v.model_name FROM agent_model_profile_versions v WHERE v.owner_id=t.owner_id AND v.version_id=t.model_version) AS model_name,"
          + "t.blocker,t.fence,t.context_ids::text AS context_ids,t.original_goal,t.plan,"
          + "t.current_action,t.budget_epoch,t.expected_selection_revision,t.expected_approval_mode,"
          + "t.in_flight_model_request::text AS in_flight_model_request,"
          + "t.workflow_input::text AS workflow_input,t.workflow_checkpoint::text AS workflow_checkpoint,"
          + "t.trigger_message_id,t.parent_task_id,t.source_ref_json::text AS source_ref_json,"
          + "t.rework_of_task_id,t.queue_text_only,t.queue_disposition,t.superseded_by_task_id,"
          + "COALESCE(t.activated_skills,'[]'::jsonb)::text AS activated_skills_json,"
          + "t.created_at,t.updated_at,"
          + " s.id AS schedule_id,s.created_by_task_id AS schedule_creator_task_id,t.scheduled_for,"
          + " (t.attributes->'executionPolicies'->(t.budget_epoch::text))::text AS execution_policy_json,"
          + " (CASE WHEN (t.attributes->'executionPolicies'->(t.budget_epoch::text)) IS NOT NULL THEN jsonb_build_object("
          + "'modelCharges',runs.epoch_model_requests,"
          + "'modelAttempts',mr.model_attempts,"
          + "'toolCharges',runs.epoch_tool_calls,"
          + "'toolAttempts',(SELECT count(*) FROM agent_tool_calls a JOIN agent_runs r ON r.id=a.run_id WHERE a.task_id=t.id AND a.call_kind='tool_attempt' AND r.budget_epoch=t.budget_epoch),"
          + "'outputTokensUsed',mr.output_used,"
          + "'outputTokensReserved',mr.output_reserved,"
          + "'outputUsageUnknownAttempts',mr.unknown_attempts,"
          + "'inputTokens',(CASE WHEN mr.unknown_attempts>0 THEN NULL ELSE mr.input_tokens END),"
          + "'cachedTokens',(CASE WHEN mr.unknown_attempts>0 THEN NULL ELSE mr.cached_tokens END),"
          + "'latestInputTokens',mr.latest_input_tokens,"
          + "'activeMillis',runs.epoch_active_millis"
          + ") ELSE NULL END)::text AS execution_usage_json,"
          + " CASE WHEN t.blocker='model_request_timeout' THEN ("
          + "EXISTS(SELECT 1 FROM agent_conversation_messages m WHERE t.goal_revision=1 AND m.id=t.trigger_message_id AND m.owner_id=t.owner_id AND m.sent_references @> '[{\"purpose\":\"edit_target\",\"ref\":{\"refType\":\"document\"}}]'::jsonb)"
          + ") ELSE false END AS timeout_document_context,"
          + " CASE WHEN t.blocker='model_request_timeout' THEN EXISTS(SELECT 1 FROM agent_conversation_document_reads d WHERE d.owner_id=t.owner_id AND d.task_id=t.id AND d.goal_revision=t.goal_revision) ELSE false END AS timeout_document_read,"
          + " open_sm.id AS current_message_id,"
          + " open_sm.content AS current_text,"
          + " active_run.id AS current_run_id,"
          + " runs.total_model_requests AS model_requests,"
          + " runs.total_active_millis + ext.verification_millis AS active_millis,"
          + " runs.history_turns AS history_turns,"
          + " runs.history_omitted AS history_omitted,"
          + " runs.total_tool_calls + ext.verification_requests AS tool_calls,"
          + " COALESCE((SELECT jsonb_agg("
          + MATERIAL_JSON
          + " ORDER BY m.created_at,m.id) FROM agent_task_materials m WHERE m.task_id=t.id),'[]'::jsonb)::text AS materials_json,"
          + " (SELECT jsonb_agg(jsonb_build_object('sourceTaskId',m.task_id,'material',"
          + MATERIAL_JSON
          + ") ORDER BY r.touched_at,m.id) FROM agent_task_material_reads r JOIN agent_task_materials m"
          + " ON m.id=r.material_id AND m.task_id=r.source_task_id AND m.owner_id=r.owner_id"
          + " WHERE t.answer IS NOT NULL AND r.task_id=t.id AND r.owner_id=t.owner_id"
          + " AND r.goal_revision=t.goal_revision AND r.max_read_offset>0)::text AS read_sources_json,"
          + " COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'taskId',p.task_id,'kind',p.kind,'targetId',p.target_id,'baseRevision',p.base_revision,'goalRevision',p.goal_revision,'summary',p.summary,'digest',p.digest,'status',p.status,'expiresAt',p.expires_at,'receipt',p.receipt,'deliveryId',p.delivery_id,'autoApproved',p.auto_approved,'updatedAt',p.updated_at) ORDER BY p.created_at,p.id) FROM agent_proposals p WHERE p.task_id=t.id),'[]'::jsonb)::text AS proposals_json,"
          + " COALESCE((SELECT jsonb_agg(jsonb_build_object('deliveryId',d.id,'kind',d.kind,'label',d.label,'required',d.required,'status',d.status,'ref',d.work_ref_json,'reason',d.reason,'nextAction',d.next_action,'receiptOperationId',d.receipt_operation_id) ORDER BY d.ordinal,d.id) FROM agent_task_deliveries d WHERE d.task_id=t.id AND d.owner_id=t.owner_id AND d.goal_revision=t.goal_revision),'[]'::jsonb)::text AS deliveries_json,"
          + " EXISTS(SELECT 1 FROM agent_task_deliveries d WHERE d.task_id=t.id AND d.owner_id=t.owner_id AND d.goal_revision=t.goal_revision AND d.status='unknown') AS has_unknown_delivery,"
          + " COALESCE((SELECT jsonb_agg(jsonb_build_object('id',d.id,'goal',d.goal,'role',d.role,'status',d.status,'summary',d.summary,'currentActivity',d.current_activity,'iterationCount',d.iteration_count,'maxIterations',d.max_iterations,'toolCallCount',d.tool_call_count,'traceVersion',d.trace_version,'durationMs',d.duration_ms,'errorCode',d.error_code,'errorMessage',d.error_message,'truncated',d.truncated,'fullResultChars',d.full_result_chars,'startedAt',d.started_at,'finishedAt',d.finished_at) ORDER BY d.ordinal) FROM agent_delegated_tasks d WHERE d.parent_task_id=t.id AND d.owner_id=t.owner_id AND d.goal_revision=t.goal_revision),'[]'::jsonb)::text AS delegated_tasks_json,"
          + " (CASE WHEN sandbox.status IS NOT NULL THEN jsonb_build_object('status',COALESCE(sandbox.status,'not_started'),'outcome',sandbox.payload->>'outcome','deadline',sandbox.deadline,'executionStatus',COALESCE(sandbox.payload->>'executionStatus','not_run'),'resumable',false,'allowInternet',COALESCE(sandbox.allow_internet,false),'idleUntil',sandbox.idle_until) ELSE NULL END)::text AS sandbox_json,"
          + " (CASE WHEN sandbox.status IS NOT NULL THEN (SELECT c.temporary_object_id FROM agent_workspace_checkpoints c WHERE c.task_id=t.id AND c.owner_id=t.owner_id AND c.goal_revision=t.goal_revision AND c.state='saved' AND c.expires_at>now() ORDER BY c.created_at DESC,c.id DESC LIMIT 1) ELSE NULL END) AS sandbox_temporary_object_id,"
          + " COALESCE(t.attributes->'sandbox'->'options'->'inputAssetIds','[]'::jsonb)::text AS input_asset_ids_json,"
          + " COALESCE((SELECT jsonb_agg(jsonb_build_object('id',wo.id,'relativePath',wo.relative_path,'workspacePath',wo.workspace_path,'fileName',wo.file_name,'role',wo.role,'contentType',wo.content_type,'size',wo.size,'sha256',wo.sha256,'assetId',wo.asset_id,'sourceKind',wo.source_kind,'version',wo.version,'parentOutputId',wo.parent_output_id,'createdAt',wo.created_at,'updatedAt',wo.updated_at) ORDER BY CASE WHEN wo.role='output' THEN 0 ELSE 1 END,wo.updated_at DESC,wo.relative_path ASC) FROM agent_workspace_outputs wo WHERE wo.task_id=t.id AND wo.owner_id=t.owner_id AND wo.goal_revision=t.goal_revision),'[]'::jsonb)::text AS workspace_outputs_json"
          + " FROM agent_tasks t"
          + " LEFT JOIN agent_schedules s ON s.id=t.schedule_id AND s.owner_id=t.owner_id AND s.conversation_id=t.conversation_id"
          + " LEFT JOIN LATERAL (SELECT r.id FROM agent_runs r WHERE r.task_id=t.id AND r.fencing=t.fence AND r.status='running' ORDER BY r.started_at DESC LIMIT 1) active_run ON true"
          + " LEFT JOIN LATERAL (SELECT COALESCE(SUM(r.model_requests) FILTER (WHERE r.budget_epoch=t.budget_epoch),0) AS epoch_model_requests, COALESCE(SUM(r.tool_calls) FILTER (WHERE r.budget_epoch=t.budget_epoch),0) AS epoch_tool_calls, COALESCE(SUM(r.active_millis) FILTER (WHERE r.budget_epoch=t.budget_epoch),0) AS epoch_active_millis, COALESCE(SUM(r.model_requests),0) AS total_model_requests, COALESCE(SUM(r.active_millis),0) AS total_active_millis, COALESCE(SUM(r.tool_calls),0) AS total_tool_calls, COALESCE(MAX(jsonb_array_length(r.context_json)) FILTER (WHERE r.fencing=t.fence),0) AS history_turns, COALESCE(MAX(r.context_omitted) FILTER (WHERE r.fencing=t.fence),0) AS history_omitted FROM agent_runs r WHERE r.task_id=t.id) runs ON true"
          + " LEFT JOIN LATERAL (SELECT COUNT(*) AS model_attempts, COALESCE(SUM(m.charged_output) FILTER (WHERE m.settled),0) AS output_used, COALESCE(SUM(m.charged_output) FILTER (WHERE NOT m.settled),0) AS output_reserved, COUNT(*) FILTER (WHERE NOT m.settled) AS unknown_attempts, SUM(m.input_tokens) FILTER (WHERE m.settled) AS input_tokens, SUM(m.cached_tokens) FILTER (WHERE m.settled) AS cached_tokens, (SELECT m2.input_tokens FROM agent_model_calls m2 WHERE (t.attributes->'executionPolicies'->(t.budget_epoch::text)) IS NOT NULL AND m2.task_id=t.id AND m2.budget_epoch=t.budget_epoch AND m2.reserved_output IS NOT NULL AND m2.settled AND m2.input_tokens IS NOT NULL ORDER BY (CASE WHEN m2.binding IS NOT NULL THEN m2.created_at END) DESC NULLS LAST,m2.created_at DESC,m2.request_id DESC LIMIT 1) AS latest_input_tokens FROM agent_model_calls m WHERE (t.attributes->'executionPolicies'->(t.budget_epoch::text)) IS NOT NULL AND m.task_id=t.id AND m.budget_epoch=t.budget_epoch AND m.reserved_output IS NOT NULL) mr ON true"
          + " LEFT JOIN LATERAL (SELECT COALESCE(SUM(x.verification_millis),0) AS verification_millis, COALESCE(SUM(x.verification_requests),0) AS verification_requests FROM agent_external_operations x WHERE x.task_id=t.id) ext ON true"
          + " LEFT JOIN LATERAL (SELECT sm.id,sm.content FROM agent_stream_messages sm WHERE sm.task_id=t.id AND sm.goal_revision=t.goal_revision AND sm.closed_sequence IS NULL ORDER BY sm.ordinal DESC LIMIT 1) open_sm ON true"
          + " LEFT JOIN LATERAL (SELECT s.status,s.deadline,s.payload,s.allow_internet,s.idle_until FROM agent_sandbox_runs s WHERE s.task_id=t.id ORDER BY s.created_at DESC,s.id DESC LIMIT 1) sandbox ON true ";

  /**
   * 交付项表标准投影列。
   */
  String DELIVERY_SELECT =
      "SELECT id,task_id,owner_id,goal_revision,ordinal,kind,label,required,status,"
          + "requirement_json::text AS requirement_json,evidence_json::text AS evidence_json,"
          + "work_ref_json::text AS work_ref_json,reason,next_action,receipt_operation_id,"
          + "created_at,updated_at FROM agent_task_deliveries ";

  @Select(
      TASK_SELECT
          + "WHERE t.conversation_id=#{conversation} AND t.superseded_by_task_id IS NULL"
          + " ORDER BY t.created_at,t.id LIMIT 101")
  List<TaskRow> tasks(String conversation);

  @Update(
      """
      UPDATE agent_delegated_tasks
      SET status='cancelled',
          current_activity=NULL,
          error_code=COALESCE(error_code,'parent_cancelled'),
          error_message=COALESCE(error_message,'父任务已停止或重置，子任务同步取消。'),
          finished_at=COALESCE(finished_at,now()),
          duration_ms=COALESCE(duration_ms,
              CASE WHEN started_at IS NOT NULL
                   THEN GREATEST(0,(EXTRACT(EPOCH FROM (now()-started_at))*1000)::integer)
                   ELSE NULL END),
          trace_version=trace_version+1
      WHERE parent_task_id=#{task} AND owner_id=#{owner} AND status='running'
      """)
  void cancelRunningDelegations(String owner, String task);

  @Select(
      "SELECT count(*) FROM agent_tasks WHERE owner_id=#{ownerId} AND conversation_id=#{conversation}"
          + " AND superseded_by_task_id IS NULL")
  int taskCount(String ownerId, String conversation);

  @Select(
      "SELECT count(*) FROM agent_tasks WHERE owner_id=#{ownerId} AND conversation_id=#{conversation}")
  int totalTaskCount(String ownerId, String conversation);

  @Update(
      "UPDATE agent_tasks SET superseded_by_task_id=#{replacementTaskId},updated_at=clock_timestamp()"
          + " WHERE id=#{taskId} AND owner_id=#{owner} AND superseded_by_task_id IS NULL")
  int markSuperseded(
      @Param("owner") String owner,
      @Param("taskId") String taskId,
      @Param("replacementTaskId") String replacementTaskId);

  @Select(
      "SELECT id FROM agent_tasks WHERE owner_id=#{owner} AND superseded_by_task_id=#{replacementTaskId} LIMIT 1")
  String findSupersededTaskId(
      @Param("owner") String owner, @Param("replacementTaskId") String replacementTaskId);

  @Select(
      """
      SELECT EXISTS (
        SELECT 1
        FROM agent_tasks target
        JOIN agent_tasks newer
          ON newer.owner_id = target.owner_id
         AND newer.conversation_id = target.conversation_id
        WHERE target.owner_id = #{ownerId}
          AND target.conversation_id = #{conversationId}
          AND target.id = #{taskId}
          AND newer.superseded_by_task_id IS NULL
          AND newer.queue_disposition IS NULL
          AND (newer.created_at, newer.id) > (target.created_at, target.id)
      )
      """)
  boolean hasNewerVisibleTask(
      @Param("ownerId") String ownerId,
      @Param("conversationId") String conversationId,
      @Param("taskId") String taskId);

  @Select(
      """
      SELECT EXISTS (
        SELECT 1
        FROM agent_tasks target
        JOIN agent_tasks earlier
          ON earlier.owner_id = target.owner_id
         AND earlier.conversation_id = target.conversation_id
        WHERE target.owner_id = #{ownerId}
          AND target.conversation_id = #{conversationId}
          AND target.id = #{taskId}
          AND earlier.superseded_by_task_id IS NULL
          AND earlier.queue_disposition IS NULL
          AND (earlier.created_at, earlier.id) < (target.created_at, target.id)
      )
      """)
  boolean hasEarlierVisibleTask(
      @Param("ownerId") String ownerId,
      @Param("conversationId") String conversationId,
      @Param("taskId") String taskId);

  @Select(
      """
      SELECT EXISTS (
        SELECT 1
        FROM agent_tasks t
        WHERE t.owner_id = #{ownerId}
          AND t.conversation_id = #{conversationId}
          AND t.id <> #{excludeTaskId}
          AND t.superseded_by_task_id IS NULL
          AND t.queue_disposition IS NULL
          AND t.status IN ('queued', 'running', 'stopping', 'waiting_confirmation')
      )
      """)
  boolean hasActiveOrQueuedOtherTask(
      @Param("ownerId") String ownerId,
      @Param("conversationId") String conversationId,
      @Param("excludeTaskId") String excludeTaskId);

  @Select(TASK_SELECT + "WHERE t.id=#{id} AND t.owner_id=#{owner}")
  TaskRow task(String owner, String id);

  /** 仅查 {@code agent_tasks} 的扩展属性与预算周期，供 Java 侧解析生效预算上限。 */
  @Select(
      "SELECT attributes::text AS attributes_json, budget_epoch FROM agent_tasks WHERE id=#{task}")
  TaskBudgetPolicyRow findBudgetPolicyByTask(@Param("task") String task);

  /** 仅查 {@code agent_tasks} 单表核心元数据，避免心跳与执行轨迹热路径触发 20 表完整投影。 */
  @Select(
      "SELECT id,conversation_id,owner_id,goal_revision,status,current_action "
          + "FROM agent_tasks WHERE id=#{id} AND owner_id=#{owner}")
  TaskMetaRow findTaskMeta(@Param("owner") String owner, @Param("id") String id);

  /** 仅查 {@code agent_tasks} 单表上下文占用所需最小字段，供模型结算与任务终态实时推送 {@code contextUsage}。 */
  @Select(
      "SELECT id,goal,goal_revision,status,answer,blocker,queue_disposition,superseded_by_task_id,created_at "
          + "FROM agent_tasks WHERE owner_id=#{owner} AND conversation_id=#{conversation} "
          + "AND superseded_by_task_id IS NULL "
          + "ORDER BY created_at,id LIMIT 101")
  List<TaskContextRow> findContextUsageTasks(
      @Param("owner") String owner, @Param("conversation") String conversation);

  @Select(TASK_SELECT + "WHERE t.conversation_id=#{conversation} AND t.operation_id=#{operation}")
  TaskRow duplicate(String conversation, String operation);

  @Select(TASK_SELECT + "WHERE t.id=#{id}")
  TaskRow findTask(String id);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(TASK_SELECT + "WHERE t.id=#{id} FOR UPDATE OF t")
  TaskRow lockTask(String id);

  @Insert(
      "INSERT INTO agent_tasks("
          + "id,conversation_id,owner_id,operation_id,session_digest,goal,original_goal,context_ids,"
          + "status,model_id,model_version,workflow_input,trigger_message_id,parent_task_id,"
          + "source_ref_json,rework_of_task_id,queue_text_only"
          + ") VALUES("
          + "#{id},#{conversationId},#{ownerId},#{operationId},#{sessionDigest},#{goal},#{goal},"
          + "CAST(#{contextIds} AS jsonb),'queued',#{modelId},#{modelVersion},"
          + "CAST(#{workflowInput} AS jsonb),#{triggerMessageId},#{parentTaskId},"
          + "CAST(#{sourceRefJson} AS jsonb),#{reworkOfTaskId},#{queueTextOnly})")
  void insertTask(TaskRow row);

  @Update(
      "UPDATE agent_tasks SET schedule_id=#{schedule},scheduled_for=#{scheduledFor} WHERE id=#{task}")
  void insertOccurrence(String schedule, Instant scheduledFor, String task);

  @Update(
      "UPDATE agent_tasks SET expected_selection_revision=#{revision} WHERE owner_id=#{owner} AND id=#{task}")
  void expectedSelectionRevision(String owner, String task, Long revision);

  @Update(
      "UPDATE agent_tasks SET expected_approval_mode=#{mode} WHERE owner_id=#{owner} AND id=#{task}")
  void expectedApprovalMode(String owner, String task, String mode);

  @Update(
      "UPDATE agent_tasks SET workflow_checkpoint=CAST(#{checkpoint} AS jsonb) WHERE owner_id=#{owner} AND id=#{task}")
  void workflowCheckpoint(String owner, String task, String checkpoint);

  @Select(
      "SELECT id FROM agent_conversations c WHERE EXISTS(SELECT 1 FROM agent_tasks t WHERE t.conversation_id=c.id AND t.status='queued' AND t.superseded_by_task_id IS NULL"
          + CURRENT_ELIGIBLE
          + ") AND NOT EXISTS(SELECT 1 FROM agent_tasks a WHERE a.conversation_id=c.id AND a.superseded_by_task_id IS NULL AND a.status IN ("
          + ACTIVE_STATUSES
          + ")) ORDER BY updated_at,id LIMIT 1 FOR UPDATE SKIP LOCKED")
  String claimConversation();

  @Select(
      TASK_SELECT
          + "WHERE t.conversation_id=#{conversation} AND t.status='queued' AND t.superseded_by_task_id IS NULL"
          + CURRENT_ELIGIBLE
          + " ORDER BY t.created_at,t.id LIMIT 1 FOR UPDATE OF t")
  TaskRow nextQueued(String conversation);

  /**
   * 按原目标修订与原隔离令牌执行严格 CAS 更新；任一并发写入冲突时返回 0 并由上层回滚事务。
   */
  @Update(
      "UPDATE agent_tasks SET "
          + "goal=#{goal},"
          + "goal_revision=#{nextGoalRevision},"
          + "status=#{nextStatus},"
          + "in_flight_model_request=CASE WHEN #{nextStatus}='running' THEN in_flight_model_request ELSE NULL END,"
          + "fence=#{nextFence},"
          + "session_digest=#{sessionDigest},"
          + "budget_epoch=#{budgetEpoch},"
          + "answer=#{answer},"
          + "blocker=#{blocker},"
          + "current_action=CASE WHEN #{clearAction} THEN NULL ELSE current_action END,"
          + "updated_at=now() "
          + "WHERE id=#{id} AND owner_id=#{ownerId} AND goal_revision=#{prevGoalRevision} AND fence=#{prevFence}")
  int casUpdateTask(
      @Param("id") String id,
      @Param("ownerId") String ownerId,
      @Param("prevGoalRevision") long prevGoalRevision,
      @Param("prevFence") long prevFence,
      @Param("goal") String goal,
      @Param("nextGoalRevision") long nextGoalRevision,
      @Param("nextStatus") String nextStatus,
      @Param("nextFence") long nextFence,
      @Param("sessionDigest") String sessionDigest,
      @Param("budgetEpoch") int budgetEpoch,
      @Param("answer") String answer,
      @Param("blocker") String blocker,
      @Param("clearAction") boolean clearAction);

  @Insert(
      "INSERT INTO agent_runs(id,task_id,fencing,status,lease_until,context_json,context_omitted,budget_epoch,goal_revision,previous_output) VALUES(#{run},#{task},#{fence},'running',now()+interval '30 seconds',CAST(#{context} AS jsonb),#{omitted},#{epoch},#{revision},#{previous})")
  void insertRun(
      String run,
      String task,
      long fence,
      String context,
      int omitted,
      int epoch,
      long revision,
      String previous);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      "SELECT t.status FROM agent_tasks t JOIN agent_runs r ON r.task_id=t.id WHERE r.id=#{run} AND t.fence=#{fence} AND r.fencing=#{fence} AND r.status='running' AND r.lease_until>clock_timestamp() FOR UPDATE OF r,t")
  String fenceStatus(String run, long fence);

  /** 纯只读核验运行租约与目标修订是否仍活跃，绝不获取行锁。 */
  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      "SELECT t.status FROM agent_tasks t JOIN agent_runs r ON r.task_id=t.id"
          + " WHERE r.id=#{run} AND t.id=#{task} AND t.owner_id=#{owner}"
          + " AND t.fence=#{fence} AND r.fencing=#{fence}"
          + " AND t.goal_revision=#{goalRevision}"
          + " AND r.status='running' AND r.lease_until>clock_timestamp()")
  String fenceStatusReadOnly(
      @Param("owner") String owner,
      @Param("task") String task,
      @Param("run") String run,
      @Param("fence") long fence,
      @Param("goalRevision") long goalRevision);

  @Update(
      "UPDATE agent_runs SET lease_until=now()+interval '30 seconds',active_millis=LEAST(#{maxActiveMillis},EXTRACT(EPOCH FROM (clock_timestamp()-started_at))*1000)::bigint,updated_at=now() WHERE id=#{run} AND status='running' AND lease_until>clock_timestamp() AND EXTRACT(EPOCH FROM(clock_timestamp()-started_at))*1000+(SELECT COALESCE(SUM(pr.active_millis),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch AND pr.id<>agent_runs.id)<#{maxActiveMillis}")
  int heartbeat(@Param("run") String run, @Param("maxActiveMillis") long maxActiveMillis);

  @Update(
      "UPDATE agent_runs SET status=#{status},active_millis=LEAST(#{maxActiveMillis},EXTRACT(EPOCH FROM (clock_timestamp()-started_at))*1000)::bigint,updated_at=now() WHERE id=#{run}")
  void finishRun(
      @Param("run") String run,
      @Param("status") String status,
      @Param("maxActiveMillis") long maxActiveMillis);

  @Insert(
      "INSERT INTO agent_task_revisions(task_id,goal_revision,owner_id,result_kind,result_body,completion_check)"
          + " SELECT t.id,#{revision},t.owner_id,'answer',#{answer},CAST(#{check} AS jsonb)"
          + " FROM agent_tasks t WHERE t.id=#{task}"
          + " ON CONFLICT(task_id,goal_revision) DO UPDATE SET"
          + " result_kind=EXCLUDED.result_kind,"
          + " result_body=EXCLUDED.result_body,"
          + " completion_check=EXCLUDED.completion_check,"
          + " updated_at=now()"
          + " WHERE agent_task_revisions.result_kind IS NULL")
  void insertTaskResult(String task, long revision, String answer, String check);

  @Select(
      "SELECT t.id FROM agent_tasks t JOIN agent_runs r ON r.task_id=t.id AND r.fencing=t.fence WHERE r.status='running' AND r.lease_until<=clock_timestamp() LIMIT 50")
  List<String> expiredTaskIds();

  @Update(
      "UPDATE agent_runs SET status=#{status},active_millis=GREATEST(active_millis,LEAST(#{maxActiveMillis},EXTRACT(EPOCH FROM (LEAST(lease_until,clock_timestamp())-started_at))*1000)::bigint) WHERE task_id=#{id} AND status='running' AND lease_until<=clock_timestamp()")
  int expireRuns(
      @Param("id") String id,
      @Param("status") String status,
      @Param("maxActiveMillis") long maxActiveMillis);

  @Update(
      "UPDATE agent_tasks SET status=#{status},in_flight_model_request=CASE WHEN #{status}='running' THEN in_flight_model_request ELSE NULL END,answer=#{answer},blocker=#{blocker},updated_at=now() WHERE id=#{task}")
  void forceTaskStatus(String task, String status, String answer, String blocker);

  /**
   * 在提案决断或外部操作核实完成后，安全将处于 waiting_confirmation 的任务重新放回排队态。
   *
   * @param task 任务标识
   * @return 更新行数（仅当前状态为 waiting_confirmation 时为 1）
   */
  @Update(
      "UPDATE agent_tasks SET status='queued',in_flight_model_request=NULL,answer=NULL,blocker=NULL,current_action=NULL,updated_at=now() WHERE id=#{task} AND status='waiting_confirmation'")
  int requeue(String task);

  @Update(
      "UPDATE agent_tasks SET queue_disposition=#{disposition} WHERE id=#{task} AND owner_id=#{owner}"
          + " AND goal_revision=#{revision} AND status='queued' AND fence=0 AND queue_disposition IS NULL")
  int markQueueDisposition(String owner, String task, long revision, String disposition);

  @Insert(
      "INSERT INTO agent_task_actions(task_id,operation_id,kind,base_revision,target_task_id,target_goal_revision)"
          + " VALUES(#{task},#{operationId},#{kind},#{goalRevision},#{targetTaskId},#{targetGoalRevision})")
  void insertQueueAction(
      String task,
      String operationId,
      String kind,
      long goalRevision,
      String targetTaskId,
      Long targetGoalRevision);

  @Select(
      "SELECT kind,base_revision,instruction,target_task_id,target_goal_revision FROM agent_task_actions WHERE task_id=#{task} AND operation_id=#{operation}")
  ActionRow action(String task, String operation);

  @Insert(
      "INSERT INTO agent_task_actions(task_id,operation_id,kind,base_revision,instruction) VALUES(#{task},#{operation},#{kind},#{revision},#{instruction})")
  void insertAction(String task, String operation, String kind, long revision, String instruction);

  @Select(
      DELIVERY_SELECT
          + "WHERE owner_id=#{owner} AND task_id=#{task} AND goal_revision=#{goalRevision} ORDER BY ordinal ASC,id ASC")
  List<TaskDeliveryRow> listDeliveries(String owner, String task, long goalRevision);

  @Insert(
      "INSERT INTO agent_task_deliveries("
          + "id,task_id,owner_id,goal_revision,ordinal,kind,label,required,status,"
          + "requirement_json,evidence_json,work_ref_json,reason,next_action,receipt_operation_id"
          + ") VALUES("
          + "#{id},#{taskId},#{ownerId},#{goalRevision},#{ordinal},#{kind},#{label},#{required},#{status},"
          + "CAST(#{requirementJson} AS jsonb),CAST(#{evidenceJson} AS jsonb),CAST(#{workRefJson} AS jsonb),"
          + "#{reason},#{nextAction},#{receiptOperationId}) "
          + "ON CONFLICT (task_id,goal_revision,id) DO UPDATE SET "
          + "ordinal=EXCLUDED.ordinal,"
          + "label=EXCLUDED.label,"
          + "required=EXCLUDED.required,"
          + "status=EXCLUDED.status,"
          + "requirement_json=EXCLUDED.requirement_json,"
          + "evidence_json=COALESCE(EXCLUDED.evidence_json,agent_task_deliveries.evidence_json),"
          + "work_ref_json=EXCLUDED.work_ref_json,"
          + "reason=EXCLUDED.reason,"
          + "next_action=EXCLUDED.next_action,"
          + "receipt_operation_id=COALESCE(EXCLUDED.receipt_operation_id,agent_task_deliveries.receipt_operation_id),"
          + "updated_at=now()")
  void upsertDelivery(TaskDeliveryRow row);

  /**
   * 幂等追加已激活的技能名称到 {@code agent_tasks.activated_skills} JSONB 数组。
   *
   * @param owner 可信账号标识
   * @param task 任务标识
   * @param skillName 技能名称
   * @return 实际追加的行数（已存在时为 0）
   */
  @Update(
      "UPDATE agent_tasks"
          + " SET activated_skills=COALESCE(activated_skills,'[]'::jsonb)||to_jsonb(#{skillName}::text),"
          + " updated_at=now()"
          + " WHERE owner_id=#{owner} AND id=#{task}"
          + " AND NOT (COALESCE(activated_skills,'[]'::jsonb) @> to_jsonb(ARRAY[#{skillName}]::text[]))")
  int appendActivatedSkill(
      @Param("owner") String owner,
      @Param("task") String task,
      @Param("skillName") String skillName);
}
