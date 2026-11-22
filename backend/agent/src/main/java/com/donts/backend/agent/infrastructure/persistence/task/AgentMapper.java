package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationRow;
import com.donts.backend.agent.infrastructure.persistence.conversation.EventRow;
import com.donts.backend.agent.infrastructure.persistence.execution.ExecutionItemRow;
import com.donts.backend.agent.infrastructure.persistence.material.MaterialRow;
import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
public interface AgentMapper {
  /** 列表只查询公开摘要；原始输入和输出仅用于详情。 */
  String EXECUTION_SELECT = "SELECT e.summary::text AS summary, ";

  /** 详情和列表共用复合归属关联；列顺序对应内部record构造器。 */
  String EXECUTION_FROM =
      ", (r.lease_until>clock_timestamp() AND r.status='running' AND t.fence=e.fencing AND t.status IN ('running','stopping')) AS live, p.status AS proposal_status, p.receipt::text AS receipt FROM agent_execution_items e JOIN agent_runs r ON r.id=e.run_id JOIN agent_tasks t ON t.id=e.task_id LEFT JOIN agent_proposals p ON p.owner_id=e.owner_id AND p.task_id=e.task_id AND p.goal_revision=e.goal_revision AND p.call_id=e.call_id AND e.summary->>'name' IN ('apply_document_candidate','ask_user') ";

  /** 列表不读取原始工具正文。 */
  String EXECUTION = EXECUTION_SELECT + "NULL::text AS payload" + EXECUTION_FROM;

  @Insert(
      "INSERT INTO agent_execution_items(id,task_id,owner_id,run_id,fencing,goal_revision,call_id,kind,revision,summary,payload) VALUES(#{detail.item.id},#{lease.taskId},#{lease.ownerId},#{lease.runId},#{lease.fencing},#{lease.goalRevision},#{detail.item.callId},#{detail.item.kind},#{detail.item.revision},CAST(#{summary} AS jsonb),CAST(#{payload} AS jsonb)) ON CONFLICT(id) DO UPDATE SET revision=EXCLUDED.revision,summary=EXCLUDED.summary,payload=EXCLUDED.payload WHERE agent_execution_items.owner_id=EXCLUDED.owner_id AND agent_execution_items.task_id=EXCLUDED.task_id AND agent_execution_items.run_id=EXCLUDED.run_id AND agent_execution_items.fencing=EXCLUDED.fencing AND agent_execution_items.revision<EXCLUDED.revision")
  int execution(
      @Param("lease") ExecutionLease lease,
      @Param("detail") ExecutionItemDetail detail,
      @Param("summary") String summary,
      @Param("payload") String payload);

  @Select(
      EXECUTION
          + "WHERE e.owner_id=#{owner} AND e.task_id=#{task} AND (#{cursor}::text IS NULL OR e.ordinal < (SELECT ordinal FROM agent_execution_items WHERE id=#{cursor} AND owner_id=#{owner} AND task_id=#{task})) ORDER BY e.ordinal DESC LIMIT 21")
  List<ExecutionItemRow> executionItems(String owner, String task, String cursor);

  @Select(EXECUTION_DETAIL + "WHERE e.owner_id=#{owner} AND e.task_id=#{task} AND e.id=#{item}")
  ExecutionItemRow executionItem(String owner, String task, String item);

  /** 详情与列表使用相同的提案归属和目标修订关联，仅额外读取原始有界输入输出。 */
  String EXECUTION_DETAIL = EXECUTION_SELECT + "e.payload::text AS payload" + EXECUTION_FROM;

  @Select(
      "SELECT id FROM agent_execution_items WHERE task_id=#{lease.taskId} AND owner_id=#{lease.ownerId} AND goal_revision=#{lease.goalRevision} AND call_id=#{call} AND kind='tool' ORDER BY ordinal DESC LIMIT 1")
  String previousExecution(@Param("lease") ExecutionLease lease, @Param("call") String call);

  /**
   * 权威任务读取投影，合并累计预算、材料与提案摘要。
   */
  String TASK =
      "SELECT t.*, ep.snapshot::text AS execution_policy_json,"
          + " (CASE WHEN ep.task_id IS NOT NULL THEN jsonb_build_object("
          + "'modelCharges',runs.epoch_model_requests,"
          + "'modelAttempts',mr.model_attempts,"
          + "'toolCharges',runs.epoch_tool_calls,"
          + "'toolAttempts',(SELECT count(*) FROM agent_tool_attempts a JOIN agent_runs r ON r.id=a.run_id WHERE a.task_id=t.id AND r.budget_epoch=t.budget_epoch),"
          + "'outputTokensUsed',mr.output_used,"
          + "'outputTokensReserved',mr.output_reserved,"
          + "'outputUsageUnknownAttempts',mr.unknown_attempts,"
          + "'inputTokens',(CASE WHEN mr.unknown_attempts>0 THEN NULL ELSE mr.input_tokens END),"
          + "'cachedTokens',(CASE WHEN mr.unknown_attempts>0 THEN NULL ELSE mr.cached_tokens END),"
          + "'activeMillis',runs.epoch_active_millis"
          + ") ELSE NULL END)::text AS execution_usage_json,"
          + " open_sm.id AS current_message_id,"
          + " open_sm.content AS current_text,"
          + " runs.total_model_requests AS model_requests,"
          + " runs.total_active_millis + ext.verification_millis AS active_millis,"
          + " runs.history_turns AS history_turns,"
          + " runs.history_omitted AS history_omitted,"
          + " runs.total_tool_calls + ext.verification_requests AS tool_calls,"
          + " COALESCE((SELECT jsonb_agg(jsonb_build_object('id',m.id,'documentId',m.document_id,'captureId',m.capture_id,'externalSource',m.external_source,'title',m.title,'revision',m.revision,'sha256',m.sha256,'characters',m.characters,'readCharacters',m.read_characters,'byteSize',m.byte_size,'card',m.card_json) ORDER BY m.created_at,m.id) FROM agent_task_materials m WHERE m.task_id=t.id),'[]'::jsonb)::text AS materials_json,"
          + " COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'taskId',p.task_id,'kind',p.kind,'targetId',p.target_id,'baseRevision',p.base_revision,'goalRevision',p.goal_revision,'summary',p.summary,'digest',p.digest,'status',p.status,'expiresAt',p.expires_at,'receipt',p.receipt) ORDER BY p.created_at,p.id) FROM agent_proposals p WHERE p.task_id=t.id),'[]'::jsonb)::text AS proposals_json,"
          + " (CASE WHEN sandbox.status IS NOT NULL THEN jsonb_build_object('status',COALESCE(sandbox.status,'not_started'),'outcome',sandbox.payload->>'outcome','deadline',sandbox.deadline,'executionStatus',COALESCE(sandbox.payload->>'executionStatus','not_run'),'resumable',false,'allowInternet',COALESCE(sandbox.allow_internet,false),'idleUntil',sandbox.idle_until) ELSE NULL END)::text AS sandbox_json,"
          + " (CASE WHEN sandbox.status IS NOT NULL THEN (SELECT c.temporary_object_id FROM agent_workspace_checkpoints c WHERE c.task_id=t.id AND c.owner_id=t.owner_id AND c.goal_revision=t.goal_revision AND c.state='saved' AND c.expires_at>now() ORDER BY c.created_at DESC,c.id DESC LIMIT 1) ELSE NULL END) AS sandbox_temporary_object_id,"
          + " COALESCE(ts.options->'inputAssetIds','[]'::jsonb)::text AS input_asset_ids_json,"
          + " COALESCE((SELECT jsonb_agg(jsonb_build_object('id',wo.id,'relativePath',wo.relative_path,'workspacePath',wo.workspace_path,'fileName',wo.file_name,'role',wo.role,'contentType',wo.content_type,'size',wo.size,'sha256',wo.sha256,'assetId',wo.asset_id,'sourceKind',wo.source_kind,'createdAt',wo.created_at,'updatedAt',wo.updated_at) ORDER BY CASE WHEN wo.role='output' THEN 0 ELSE 1 END,wo.updated_at DESC,wo.relative_path ASC) FROM agent_workspace_outputs wo WHERE wo.task_id=t.id AND wo.owner_id=t.owner_id AND wo.goal_revision=t.goal_revision),'[]'::jsonb)::text AS workspace_outputs_json"
          + " FROM agent_tasks t"
          + " LEFT JOIN agent_execution_policies ep ON ep.task_id=t.id AND ep.owner_id=t.owner_id AND ep.budget_epoch=t.budget_epoch"
          + " LEFT JOIN agent_task_sandbox ts ON ts.task_id=t.id AND ts.owner_id=t.owner_id"
          + " LEFT JOIN LATERAL (SELECT COALESCE(SUM(r.model_requests) FILTER (WHERE r.budget_epoch=t.budget_epoch),0) AS epoch_model_requests, COALESCE(SUM(r.tool_calls) FILTER (WHERE r.budget_epoch=t.budget_epoch),0) AS epoch_tool_calls, COALESCE(SUM(r.active_millis) FILTER (WHERE r.budget_epoch=t.budget_epoch),0) AS epoch_active_millis, COALESCE(SUM(r.model_requests),0) AS total_model_requests, COALESCE(SUM(r.active_millis),0) AS total_active_millis, COALESCE(SUM(r.tool_calls),0) AS total_tool_calls, COALESCE(MAX(jsonb_array_length(r.context_json)) FILTER (WHERE r.fencing=t.fence),0) AS history_turns, COALESCE(MAX(r.context_omitted) FILTER (WHERE r.fencing=t.fence),0) AS history_omitted FROM agent_runs r WHERE r.task_id=t.id) runs ON true"
          + " LEFT JOIN LATERAL (SELECT COUNT(*) AS model_attempts, COALESCE(SUM(m.charged_output) FILTER (WHERE m.settled),0) AS output_used, COALESCE(SUM(m.charged_output) FILTER (WHERE NOT m.settled),0) AS output_reserved, COUNT(*) FILTER (WHERE NOT m.settled) AS unknown_attempts, SUM(m.input_tokens) FILTER (WHERE m.settled) AS input_tokens, SUM(m.cached_tokens) FILTER (WHERE m.settled) AS cached_tokens FROM agent_model_reservations m WHERE ep.task_id IS NOT NULL AND m.task_id=t.id AND m.budget_epoch=t.budget_epoch) mr ON true"
          + " LEFT JOIN LATERAL (SELECT COALESCE(SUM(x.verification_millis),0) AS verification_millis, COALESCE(SUM(x.verification_requests),0) AS verification_requests FROM agent_external_operations x WHERE x.task_id=t.id) ext ON true"
          + " LEFT JOIN LATERAL (SELECT sm.id,sm.content FROM agent_stream_messages sm WHERE sm.task_id=t.id AND sm.goal_revision=t.goal_revision AND sm.closed_sequence IS NULL ORDER BY sm.ordinal DESC LIMIT 1) open_sm ON true"
          + " LEFT JOIN LATERAL (SELECT s.status,s.deadline,s.payload,s.allow_internet,s.idle_until FROM agent_sandbox_runs s WHERE s.task_id=t.id ORDER BY s.created_at DESC,s.id DESC LIMIT 1) sandbox ON true ";

  /**
   * 阻止同会话继续领取任务的活跃状态集合。
   */
  String ACTIVE = "'running','stopping','waiting_confirmation'";

  /**
   * 按真实账号归属汇总任务与提案计数的会话投影。
   */
  String CONVERSATION =
      """
      SELECT c.id,c.title,c.sequence,c.created_at,c.updated_at,
        COALESCE((SELECT jsonb_agg(a.item ORDER BY a.priority,a.created_at,a.id) FROM (
          SELECT jsonb_build_object('kind','task','taskId',t.id,'proposalId',NULL,
            'title',left(t.goal,160),'status',t.status) AS item,
            CASE t.status WHEN 'running' THEN 0 WHEN 'stopping' THEN 1 ELSE 2 END AS priority,
            t.created_at,t.id
          FROM agent_tasks t WHERE t.conversation_id=c.id AND t.owner_id=c.owner_id
            AND t.status IN ('queued','running','stopping')
          UNION ALL
          SELECT jsonb_build_object('kind','approval','taskId',t.id,'proposalId',p.id,
            'title',p.summary,'status',p.status),3,p.created_at,p.id
          FROM agent_proposals p JOIN agent_tasks t ON t.id=p.task_id AND t.owner_id=p.owner_id
          WHERE t.conversation_id=c.id AND p.owner_id=c.owner_id
            AND p.status='pending' AND p.goal_revision=t.goal_revision AND p.expires_at>now()
            AND t.status='waiting_confirmation'
        ) a),'[]'::jsonb)::text AS attention_json FROM agent_conversations c
      """;

  @Insert(
      "INSERT INTO agent_conversations(id,owner_id,operation_id,title) VALUES(#{id},#{owner},#{operation},'新对话') ON CONFLICT (owner_id,operation_id) DO NOTHING")
  int createConversation(String id, String owner, String operation);

  @Insert(
      "INSERT INTO agent_conversations(id,owner_id,operation_id,title,initial_model_selection) VALUES(#{id},#{owner},#{operation},'新对话',CAST(#{selection} AS jsonb)) ON CONFLICT (owner_id,operation_id) DO NOTHING")
  int createConversationWithSelection(String id, String owner, String operation, String selection);

  @Select(
      "SELECT initial_model_selection::text FROM agent_conversations WHERE owner_id=#{owner} AND id=#{id}")
  String initialModelSelection(String owner, String id);

  @Update(
      "UPDATE agent_tasks SET expected_selection_revision=#{revision} WHERE owner_id=#{owner} AND id=#{task}")
  void expectedSelectionRevision(String owner, String task, Long revision);

  @Select(
      "SELECT model_id,model_version FROM agent_tasks WHERE owner_id=#{owner} AND conversation_id=#{conversation} ORDER BY created_at DESC,id DESC LIMIT 1")
  TaskRow latestTaskModel(String owner, String conversation);

  @Select(CONVERSATION + "WHERE c.owner_id=#{owner} AND c.operation_id=#{operation}")
  ConversationRow byOperation(String owner, String operation);

  @Select(CONVERSATION + "WHERE c.owner_id=#{owner} AND c.id=#{id}")
  ConversationRow conversation(String owner, String id);

  @Select("SELECT sequence FROM agent_conversations WHERE owner_id=#{owner} AND id=#{id}")
  Long conversationSequence(String owner, String id);

  @Select(CONVERSATION + "WHERE c.owner_id=#{owner} ORDER BY c.updated_at DESC,c.id LIMIT 50")
  List<ConversationRow> conversations(String owner);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select("SELECT id FROM agent_conversations WHERE owner_id=#{owner} AND id=#{id} FOR UPDATE")
  String lockConversation(String owner, String id);

  @Select(TASK + "WHERE t.conversation_id=#{conversation} ORDER BY t.created_at,t.id LIMIT 101")
  List<TaskRow> tasks(String conversation);

  @Select("SELECT count(*) FROM agent_tasks WHERE conversation_id=#{conversation}")
  int taskCount(String conversation);

  @Select(TASK + "WHERE t.id=#{id} AND t.owner_id=#{owner}")
  TaskRow task(String owner, String id);

  @Select(TASK + "WHERE t.conversation_id=#{conversation} AND t.operation_id=#{operation}")
  TaskRow duplicate(String conversation, String operation);

  @Insert(
      "INSERT INTO agent_tasks(id,conversation_id,owner_id,operation_id,session_digest,goal,original_goal,kind,context_ids,status,model_id,model_version,workflow_input) VALUES(#{id},#{conversationId},#{ownerId},#{operationId},#{sessionDigest},#{goal},#{goal},#{kind},CAST(#{contextIds} AS jsonb),'queued',#{modelId},#{modelVersion},CAST(#{workflowInput} AS jsonb))")
  void insertTask(TaskRow row);

  @Update(
      "UPDATE agent_tasks SET workflow_checkpoint=CAST(#{checkpoint} AS jsonb) WHERE owner_id=#{owner} AND id=#{task}")
  void workflowCheckpoint(String owner, String task, String checkpoint);

  @Update(
      "UPDATE agent_conversations SET title=CASE WHEN sequence=0 THEN left(#{goal},80) ELSE title END,updated_at=now() WHERE id=#{conversation}")
  void title(String conversation, String goal);

  /** 只领取当前协议和当前预算周期完整快照的任务，旧记录保留但不执行。 */
  String CURRENT_ELIGIBLE =
      " AND t.kind='agent' AND EXISTS(SELECT 1 FROM agent_task_capabilities cap WHERE cap.task_id=t.id AND cap.owner_id=t.owner_id AND cap.snapshot->>'toolContractVersion'='2')"
          + " AND EXISTS(SELECT 1 FROM agent_execution_policies ep WHERE ep.task_id=t.id AND ep.owner_id=t.owner_id AND ep.budget_epoch=t.budget_epoch AND jsonb_typeof(ep.snapshot->'limits')='object' AND jsonb_typeof(ep.snapshot->'initialOptions')='object' AND COALESCE(ep.snapshot->>'modelId','')<>'' AND COALESCE(ep.snapshot->>'modelVersion','')<>'' AND ep.snapshot->>'ownerId'=t.owner_id AND ep.snapshot->>'taskId'=t.id AND ep.snapshot->>'budgetEpoch'=t.budget_epoch::text)";

  @Select(
      "SELECT id FROM agent_conversations c WHERE EXISTS(SELECT 1 FROM agent_tasks t WHERE t.conversation_id=c.id AND t.status='queued'"
          + CURRENT_ELIGIBLE
          + ") AND NOT EXISTS(SELECT 1 FROM agent_tasks a WHERE a.conversation_id=c.id AND a.status IN ("
          + ACTIVE
          + ")) ORDER BY updated_at,id LIMIT 1 FOR UPDATE SKIP LOCKED")
  String claimConversation();

  @Select(
      TASK
          + "WHERE t.conversation_id=#{conversation} AND t.status='queued'"
          + CURRENT_ELIGIBLE
          + " ORDER BY t.created_at,t.id LIMIT 1 FOR UPDATE OF t")
  TaskRow next(String conversation);

  @Update(
      "UPDATE agent_tasks SET status='running',fence=fence+1,current_action=NULL,updated_at=now() WHERE id=#{id} AND status='queued'")
  int start(String id);

  @Insert(
      "INSERT INTO agent_runs(id,task_id,fencing,status,lease_until,context_json,context_omitted,budget_epoch,goal_revision,previous_output) VALUES(#{run},#{task},#{fence},'running',now()+interval '30 seconds',CAST(#{context} AS jsonb),#{omitted},#{authorization},#{revision},#{previous})")
  void run(
      String run,
      String task,
      long fence,
      String context,
      int omitted,
      int authorization,
      long revision,
      String previous);

  /** Stream writes only need identifiers and the thinking budget under the task/run locks. */
  @Select(
      "SELECT t.id,t.conversation_id,t.thinking_bytes FROM agent_tasks t JOIN agent_runs r ON r.task_id=t.id WHERE t.id=#{lease.taskId} AND t.owner_id=#{lease.ownerId} AND t.conversation_id=#{lease.conversationId} AND t.session_digest=#{lease.sessionDigest} AND t.goal_revision=#{lease.goalRevision} AND r.goal_revision=#{lease.goalRevision} AND r.id=#{lease.runId} AND t.fence=#{lease.fencing} AND r.fencing=#{lease.fencing} AND t.status='running' AND r.status='running' AND r.lease_until>clock_timestamp() FOR UPDATE OF t,r")
  StreamFenceRow streamFence(@Param("lease") ExecutionLease lease);

  @Select(
      "SELECT t.status FROM agent_tasks t JOIN agent_runs r ON r.task_id=t.id WHERE r.id=#{run} AND t.fence=#{fence} AND r.fencing=#{fence} AND r.status='running' AND r.lease_until>clock_timestamp() FOR UPDATE OF r,t")
  String fence(String run, long fence);

  @Select(
      "SELECT owner_id,tool_name,input_hash FROM agent_tool_asks WHERE task_id=#{lease.taskId} AND goal_revision=#{lease.goalRevision} AND call_id=#{call}")
  ToolAskRow toolAsk(ExecutionLease lease, String call);

  @Select(
      "SELECT EXISTS(SELECT 1 FROM agent_proposals WHERE owner_id=#{lease.ownerId} AND task_id=#{lease.taskId} AND goal_revision=#{lease.goalRevision} AND call_id=#{call} AND status='applied' AND receipt IS NOT NULL)")
  boolean resolvedAsk(ExecutionLease lease, String call);

  @Insert(
      "INSERT INTO agent_tool_asks(task_id,owner_id,goal_revision,call_id,tool_name,input_hash) VALUES(#{lease.taskId},#{lease.ownerId},#{lease.goalRevision},#{call},#{tool},#{hash})")
  void insertToolAsk(ExecutionLease lease, String call, String tool, String hash);

  @Insert(
      "INSERT INTO agent_tool_attempts(id,task_id,owner_id,run_id,goal_revision,call_id,tool_name,input_hash,charged) VALUES(#{id},#{lease.taskId},#{lease.ownerId},#{lease.runId},#{lease.goalRevision},#{call},#{tool},#{hash},#{charged})")
  void insertToolAttempt(
      ExecutionLease lease, String id, String call, String tool, String hash, boolean charged);

  @Select(
      "SELECT owner_id,task_id,run_id,reserved_output,charged_output,input_tokens,cached_tokens,settled FROM agent_model_reservations WHERE operation_id=#{operation}")
  ModelReservationRow modelReservation(String operation);

  @Select(
      "SELECT COALESCE(SUM(charged_output),0) FROM agent_model_reservations WHERE task_id=#{task} AND budget_epoch=#{epoch}")
  long outputUsed(String task, int epoch);

  @Insert(
      "INSERT INTO agent_model_reservations(operation_id,owner_id,task_id,run_id,budget_epoch,reserved_output,charged_output) VALUES(#{operation},#{lease.ownerId},#{lease.taskId},#{lease.runId},#{epoch},#{output},#{output})")
  void modelReservationInsert(ExecutionLease lease, String operation, int epoch, int output);

  @Update(
      "UPDATE agent_model_reservations SET charged_output=#{output},input_tokens=#{input},cached_tokens=#{cached},settled=true WHERE operation_id=#{operation} AND owner_id=#{lease.ownerId} AND task_id=#{lease.taskId} AND run_id=#{lease.runId} AND NOT settled")
  int settleModel(ExecutionLease lease, String operation, int input, int output, int cached);

  @Select(
      "SELECT GREATEST(0,agent_budget_limit(t.id,'millis')-COALESCE((SELECT SUM(CASE WHEN r.status='running' AND r.fencing=t.fence THEN GREATEST(r.active_millis,EXTRACT(EPOCH FROM(clock_timestamp()-r.started_at))*1000)::bigint ELSE r.active_millis END) FROM agent_runs r WHERE r.task_id=t.id AND r.budget_epoch=t.budget_epoch),0)) AS active_millis, GREATEST(0,agent_budget_limit(t.id,'model')-COALESCE((SELECT SUM(r.model_requests) FROM agent_runs r WHERE r.task_id=t.id AND r.budget_epoch=t.budget_epoch),0))::integer AS model_requests FROM agent_tasks t WHERE t.id=#{task} AND t.owner_id=#{owner}")
  ExecutionBudgetRemaining remaining(String owner, String task);

  @Update(
      "UPDATE agent_runs SET lease_until=now()+interval '30 seconds',active_millis=LEAST(agent_budget_limit(agent_runs.task_id,'millis'),EXTRACT(EPOCH FROM (clock_timestamp()-started_at))*1000)::bigint,updated_at=now() WHERE id=#{run} AND status='running' AND lease_until>clock_timestamp() AND EXTRACT(EPOCH FROM(clock_timestamp()-started_at))*1000+(SELECT COALESCE(SUM(pr.active_millis),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch AND pr.id<>agent_runs.id)<agent_budget_limit(agent_runs.task_id,'millis')")
  int heartbeat(String run);

  @Update(
      "UPDATE agent_runs SET model_requests=model_requests+1 WHERE id=#{run} AND (SELECT COALESCE(SUM(pr.model_requests),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch)<agent_budget_limit(agent_runs.task_id,'model') AND EXTRACT(EPOCH FROM(clock_timestamp()-started_at))*1000+(SELECT COALESCE(SUM(pr.active_millis),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch AND pr.id<>agent_runs.id)<agent_budget_limit(agent_runs.task_id,'millis')")
  int reserve(String run);

  @Select(
      "SELECT id,ordinal,content FROM agent_stream_messages WHERE owner_id=#{owner} AND task_id=#{task} AND closed_sequence IS NOT NULL AND closed_sequence<=#{sequence} AND ordinal>#{after} ORDER BY ordinal LIMIT 9")
  List<StreamMessageRow> streamMessagePage(String owner, String task, long sequence, long after);

  @Select(
      "<script>"
          + "SELECT task_id,id,ordinal,content FROM ("
          + "SELECT task_id,id,ordinal,content,"
          + "ROW_NUMBER() OVER (PARTITION BY task_id ORDER BY ordinal) AS rn "
          + "FROM agent_stream_messages "
          + "WHERE owner_id=#{owner} "
          + "AND task_id IN <foreach collection='taskIds' item='taskId' open='(' separator=',' close=')'>#{taskId}</foreach> "
          + "AND closed_sequence IS NOT NULL AND closed_sequence&lt;=#{sequence} AND ordinal&gt;0"
          + ") ranked WHERE rn&lt;=9 ORDER BY task_id,ordinal"
          + "</script>")
  List<TaskStreamMessageRow> streamMessageFirstPages(
      @Param("owner") String owner,
      @Param("taskIds") List<String> taskIds,
      @Param("sequence") long sequence);

  @Select(
      "SELECT content FROM agent_stream_messages WHERE owner_id=#{owner} AND task_id=#{task} AND goal_revision=#{goal} ORDER BY ordinal DESC LIMIT 1")
  String latestStreamText(String owner, String task, long goal);

  @Select(
      "SELECT id FROM agent_stream_messages WHERE task_id=#{task} AND owner_id=#{owner} AND closed_sequence IS NULL ORDER BY ordinal DESC LIMIT 1")
  String openStreamMessage(String owner, String task);

  @Select(
      "SELECT id FROM agent_stream_messages WHERE task_id=#{task} AND owner_id=#{owner} AND goal_revision=#{goal} AND closed_sequence IS NULL ORDER BY ordinal DESC LIMIT 1")
  String openStreamMessageForGoal(String owner, String task, long goal);

  @Insert(
      "INSERT INTO agent_stream_messages(id,task_id,owner_id,goal_revision,ordinal) SELECT #{id},#{lease.taskId},#{lease.ownerId},#{lease.goalRevision},COALESCE(MAX(ordinal),0)+1 FROM agent_stream_messages WHERE task_id=#{lease.taskId}")
  void insertStreamMessage(@Param("lease") ExecutionLease lease, @Param("id") String id);

  @Update(
      "UPDATE agent_stream_messages SET content=content || #{text} WHERE id=#{id} AND closed_sequence IS NULL AND octet_length(content || #{text})<=65536")
  int appendStreamMessage(String id, String text);

  @Update(
      "UPDATE agent_stream_messages SET closed_sequence=#{sequence} WHERE id=#{id} AND closed_sequence IS NULL")
  int closeStreamMessage(String id, long sequence);

  @Insert(
      "INSERT INTO agent_stream_segments(batch_id,part_ordinal,message_id,kind,content) VALUES(#{batch},#{ordinal},#{message},#{kind},#{text})")
  void streamSegment(String batch, int ordinal, String message, String kind, String text);

  @Insert(
      "INSERT INTO agent_stream_batches(id,task_id,owner_id,run_id,goal_revision,ordinal,input_sha256) VALUES(#{batchId},#{lease.taskId},#{lease.ownerId},#{lease.runId},#{lease.goalRevision},#{ordinal},#{hash}) ON CONFLICT DO NOTHING")
  int insertStreamBatch(
      @Param("lease") ExecutionLease lease,
      @Param("batchId") String batchId,
      @Param("ordinal") long ordinal,
      @Param("hash") String hash);

  @Select(
      "SELECT task_id,owner_id,run_id,goal_revision,ordinal,input_sha256 FROM agent_stream_batches WHERE id=#{id}")
  StreamBatchRow streamBatch(String id);

  @Select(
      "SELECT COALESCE(MAX(ordinal),0) FROM agent_stream_batches WHERE run_id=#{run} AND ordinal<#{ordinal}")
  long previousStreamOrdinal(String run, long ordinal);

  @Update("UPDATE agent_tasks SET thinking_bytes=#{bytes} WHERE id=#{task}")
  void thinkingBytes(String task, int bytes);

  @Update(
      "UPDATE agent_tasks SET status=#{status},answer=#{answer},blocker=#{blocker},updated_at=now() WHERE id=#{task}")
  void finishTask(String task, String status, String answer, String blocker);

  @Update("UPDATE agent_tasks SET execution_outcome=CAST(#{outcome} AS jsonb) WHERE id=#{task}")
  void executionOutcome(String task, String outcome);

  @Update(
      "UPDATE agent_runs SET status=#{status},active_millis=LEAST(agent_budget_limit(agent_runs.task_id,'millis'),EXTRACT(EPOCH FROM (clock_timestamp()-started_at))*1000)::bigint,updated_at=now() WHERE id=#{run}")
  void finishRun(String run, String status);

  @Insert(
      "INSERT INTO agent_task_results(task_id,goal_revision,kind,body,completion_check) VALUES(#{task},#{revision},'answer',#{answer},CAST(#{check} AS jsonb))")
  void result(String task, long revision, String answer, String check);

  @Select(
      "UPDATE agent_conversations SET sequence=sequence+1,updated_at=now() WHERE id=#{conversation} RETURNING sequence")
  long sequence(String conversation);

  @Insert(
      "INSERT INTO agent_events(event_id,conversation_id,task_id,sequence,kind,payload,expires_at) VALUES(#{id},#{conversation},#{task},#{sequence},#{kind},CAST(#{payload} AS jsonb),CASE WHEN #{kind}='message_delta' THEN now()+interval '7 days' ELSE NULL END)")
  void event(
      String id, String conversation, String task, long sequence, String kind, String payload);

  @Select(
      "SELECT event_id,conversation_id,task_id,sequence,kind,payload::text,occurred_at FROM agent_events WHERE conversation_id=#{conversation} AND sequence>#{after} ORDER BY sequence LIMIT 200")
  List<EventRow> events(String conversation, long after);

  @Select(
      "SELECT GREATEST("
          + "COALESCE((SELECT sequence FROM agent_events WHERE conversation_id=#{conversation} ORDER BY sequence ASC LIMIT 1),"
          + "(SELECT sequence+1 FROM agent_conversations WHERE id=#{conversation})),"
          + "COALESCE((SELECT MAX(sequence) FROM agent_events WHERE conversation_id=#{conversation} AND expires_at IS NOT NULL AND expires_at<=now()),0)+1)")
  long first(String conversation);

  @Select(
      "SELECT t.id FROM agent_tasks t JOIN agent_runs r ON r.task_id=t.id AND r.fencing=t.fence WHERE r.status='running' AND r.lease_until<=clock_timestamp() LIMIT 50")
  List<String> expired();

  @Select(TASK + "WHERE t.id=#{id}")
  TaskRow findTask(String id);

  @Select(TASK + "WHERE t.id=#{id} FOR UPDATE OF t")
  TaskRow lockTask(String id);

  @Update(
      "UPDATE agent_runs SET status=#{status},active_millis=GREATEST(active_millis,LEAST(agent_budget_limit(agent_runs.task_id,'millis'),EXTRACT(EPOCH FROM (LEAST(lease_until,clock_timestamp())-started_at))*1000)::bigint) WHERE task_id=#{id} AND status='running' AND lease_until<=clock_timestamp()")
  int expire(String id, String status);

  @Update(
      "UPDATE agent_tasks SET status='stopping',updated_at=now() WHERE id=#{id} AND status='running'")
  void stopping(String id);

  @Select(
      "SELECT kind,base_revision,instruction FROM agent_task_actions WHERE task_id=#{task} AND operation_id=#{operation}")
  ActionRow action(String task, String operation);

  @Insert(
      "INSERT INTO agent_task_actions(task_id,operation_id,kind,base_revision,instruction) VALUES(#{task},#{operation},#{kind},#{revision},#{instruction})")
  void actionInsert(String task, String operation, String kind, long revision, String instruction);

  @Update(
      "UPDATE agent_tasks SET goal=#{goal},goal_revision=goal_revision+1,session_digest=#{digest},updated_at=now() WHERE id=#{task}")
  void steer(String task, String goal, String digest);

  @Update(
      "UPDATE agent_tasks SET status='queued',answer=NULL,blocker=NULL,current_action=NULL,execution_outcome=NULL,updated_at=now() WHERE id=#{task}")
  void requeue(String task);

  @Update(
      "UPDATE agent_tasks SET budget_epoch=budget_epoch+1,session_digest=#{digest},updated_at=now() WHERE id=#{task}")
  void authorize(String task, String digest);

  @Update(
      "UPDATE agent_runs SET tool_calls=tool_calls+1 WHERE id=#{run} AND (SELECT COALESCE(SUM(pr.tool_calls),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch)<agent_budget_limit(agent_runs.task_id,'tools') AND EXTRACT(EPOCH FROM(clock_timestamp()-started_at))*1000+(SELECT COALESCE(SUM(pr.active_millis),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch AND pr.id<>agent_runs.id)<agent_budget_limit(agent_runs.task_id,'millis')")
  int reserveTool(String run);

  @Update("UPDATE agent_tasks SET current_action=#{action},updated_at=now() WHERE id=#{task}")
  void activity(String task, String action);

  @Update("UPDATE agent_tasks SET plan=#{plan},updated_at=now() WHERE id=#{task}")
  void plan(String task, String plan);

  @Insert(
      "INSERT INTO agent_task_materials(id,task_id,owner_id,document_id,capture_id,external_source,title,revision,sha256,characters,byte_size,body,asset_id,card_json) VALUES(#{material.metadata.id},#{task},#{owner},#{material.metadata.documentId},#{material.metadata.captureId},#{material.metadata.externalSource},#{material.metadata.title},#{material.metadata.revision},#{material.metadata.sha256},#{material.metadata.characters},#{material.metadata.byteSize},#{material.body},#{material.assetId},CAST(#{cardJson} AS jsonb)) ON CONFLICT DO NOTHING")
  void materialInsert(String task, String owner, MaterialContent material, String cardJson);

  @Select(
      "SELECT id,task_id,owner_id,document_id,title,revision,sha256,characters,read_characters,byte_size,NULL::text AS body,NULL::text AS asset_id,capture_id,external_source,card_json::text AS card_json FROM agent_task_materials WHERE task_id=#{task} AND owner_id=#{owner} ORDER BY created_at,id LIMIT 21")
  List<MaterialRow> materialViews(String owner, String task);

  @Select(
      "SELECT id,task_id,owner_id,document_id,title,revision,sha256,characters,read_characters,byte_size,body,asset_id,capture_id,external_source,card_json::text AS card_json FROM agent_task_materials WHERE task_id=#{task} AND COALESCE(document_id,'capture:'||capture_id,'external:'||id)=#{document}")
  MaterialRow material(String task, String document);

  @Select(
      "SELECT id,task_id,owner_id,document_id,title,revision,sha256,characters,read_characters,byte_size,body,asset_id,capture_id,external_source,card_json::text AS card_json FROM agent_task_materials WHERE task_id=#{task} AND id=#{id} AND owner_id=#{owner}")
  MaterialRow materialById(String owner, String task, String id);

  @Update(
      "UPDATE agent_task_materials SET read_characters=GREATEST(read_characters,#{end}),last_touched_at=clock_timestamp() WHERE task_id=#{task} AND id=#{material} AND read_characters>=#{offset} AND #{end}<=characters")
  int recordRead(String task, String material, int offset, int end);

  @Update(
      "UPDATE agent_task_materials SET body=NULL,asset_id=#{asset} WHERE task_id=#{task} AND id=#{material} AND body IS NOT NULL")
  void materialBlob(String task, String material, String asset);
}
