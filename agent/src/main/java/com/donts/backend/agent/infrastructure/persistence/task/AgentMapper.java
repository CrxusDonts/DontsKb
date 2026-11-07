package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.infrastructure.persistence.conversation.EventRow;
import com.donts.backend.agent.infrastructure.persistence.material.MaterialRow;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface AgentMapper {
  /**
   * 权威任务读取投影，合并累计预算、材料与提案摘要。
   */
  String TASK =
      "SELECT t.*, COALESCE((SELECT SUM(model_requests) FROM agent_runs WHERE task_id=t.id),0) AS model_requests, COALESCE((SELECT SUM(active_millis) FROM agent_runs WHERE task_id=t.id),0) +(SELECT COALESCE(SUM(verification_millis),0) FROM agent_external_operations x WHERE x.task_id=t.id) AS active_millis, COALESCE((SELECT jsonb_array_length(context_json) FROM agent_runs WHERE task_id=t.id AND fencing=t.fence),0) AS history_turns, COALESCE((SELECT context_omitted FROM agent_runs WHERE task_id=t.id AND fencing=t.fence),0) AS history_omitted, COALESCE((SELECT SUM(tool_calls) FROM agent_runs WHERE task_id=t.id),0) +(SELECT COALESCE(SUM(verification_requests),0) FROM agent_external_operations x WHERE x.task_id=t.id) AS tool_calls, COALESCE((SELECT jsonb_agg(jsonb_build_object('id',m.id,'documentId',m.document_id,'captureId',m.capture_id,'externalSource',m.external_source,'title',m.title,'revision',m.revision,'sha256',m.sha256,'characters',m.characters,'readCharacters',m.read_characters,'byteSize',m.byte_size) ORDER BY m.created_at,m.id) FROM agent_task_materials m WHERE m.task_id=t.id),'[]'::jsonb)::text AS materials_json, COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'taskId',p.task_id,'kind',p.kind,'targetId',p.target_id,'baseRevision',p.base_revision,'goalRevision',p.goal_revision,'summary',p.summary,'digest',p.digest,'status',p.status,'expiresAt',p.expires_at,'receipt',p.receipt) ORDER BY p.created_at,p.id) FROM agent_proposals p WHERE p.task_id=t.id),'[]'::jsonb)::text AS proposals_json FROM agent_tasks t ";

  /**
   * 阻止同会话继续领取任务的活跃状态集合。
   */
  String ACTIVE = "'running','stopping','waiting_confirmation'";

  /**
   * 按真实账号归属汇总任务与提案计数的会话投影。
   */
  String CONVERSATION =
      "SELECT c.id,c.title,c.sequence,c.created_at,c.updated_at,"
          + "(SELECT count(*) FROM agent_tasks t WHERE t.conversation_id=c.id AND t.owner_id=c.owner_id AND t.status IN ('queued','running','stopping')) AS active_tasks,"
          + "(SELECT count(*) FROM agent_proposals p JOIN agent_tasks t ON t.id=p.task_id AND t.owner_id=p.owner_id WHERE t.conversation_id=c.id AND p.owner_id=c.owner_id AND p.status IN ('pending','executing','unknown')) AS pending_approvals,"
          + "(SELECT count(*) FROM agent_tasks t WHERE t.conversation_id=c.id AND t.owner_id=c.owner_id AND t.status='completed') AS completed_tasks FROM agent_conversations c ";

  @Insert(
      "INSERT INTO agent_conversations(id,owner_id,operation_id,title) VALUES(#{id},#{owner},#{operation},'新对话') ON CONFLICT (owner_id,operation_id) DO NOTHING")
  int createConversation(String id, String owner, String operation);

  @Select(CONVERSATION + "WHERE c.owner_id=#{owner} AND c.operation_id=#{operation}")
  ConversationView byOperation(String owner, String operation);

  @Select(CONVERSATION + "WHERE c.owner_id=#{owner} AND c.id=#{id}")
  ConversationView conversation(String owner, String id);

  @Select(CONVERSATION + "WHERE c.owner_id=#{owner} ORDER BY c.updated_at DESC,c.id LIMIT 50")
  List<ConversationView> conversations(String owner);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select("SELECT id FROM agent_conversations WHERE owner_id=#{owner} AND id=#{id} FOR UPDATE")
  String lockConversation(String owner, String id);

  @Select(TASK + "WHERE t.conversation_id=#{conversation} ORDER BY t.created_at,t.id LIMIT 101")
  List<TaskRow> tasks(String conversation);

  @Select(TASK + "WHERE t.id=#{id} AND t.owner_id=#{owner}")
  TaskRow task(String owner, String id);

  @Select(TASK + "WHERE t.conversation_id=#{conversation} AND t.operation_id=#{operation}")
  TaskRow duplicate(String conversation, String operation);

  @Insert(
      "INSERT INTO agent_tasks(id,conversation_id,owner_id,operation_id,session_digest,goal,original_goal,kind,context_ids,status,model_id,model_version) VALUES(#{id},#{conversationId},#{ownerId},#{operationId},#{sessionDigest},#{goal},#{goal},#{kind},CAST(#{contextIds} AS jsonb),'queued',#{modelId},#{modelVersion})")
  void insertTask(TaskRow row);

  @Update(
      "UPDATE agent_conversations SET title=CASE WHEN sequence=0 THEN left(#{goal},80) ELSE title END,updated_at=now() WHERE id=#{conversation}")
  void title(String conversation, String goal);

  @Select(
      "SELECT id FROM agent_conversations c WHERE EXISTS(SELECT 1 FROM agent_tasks t WHERE t.conversation_id=c.id AND t.status='queued') AND NOT EXISTS(SELECT 1 FROM agent_tasks a WHERE a.conversation_id=c.id AND a.status IN ("
          + ACTIVE
          + ")) ORDER BY updated_at,id LIMIT 1 FOR UPDATE SKIP LOCKED")
  String claimConversation();

  @Select(
      TASK
          + "WHERE t.conversation_id=#{conversation} AND t.status='queued' ORDER BY t.created_at,t.id LIMIT 1 FOR UPDATE OF t")
  TaskRow next(String conversation);

  @Update(
      "UPDATE agent_tasks SET status='running',fence=fence+1,partial_text='',current_action=NULL,updated_at=now() WHERE id=#{id} AND status='queued'")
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

  @Select(
      "SELECT t.status FROM agent_tasks t JOIN agent_runs r ON r.task_id=t.id WHERE r.id=#{run} AND t.fence=#{fence} AND r.fencing=#{fence} AND r.status='running' AND r.lease_until>clock_timestamp() FOR UPDATE OF r,t")
  String fence(String run, long fence);

  @Update(
      "UPDATE agent_runs SET lease_until=now()+interval '30 seconds',active_millis=LEAST(300000,EXTRACT(EPOCH FROM (clock_timestamp()-started_at))*1000)::bigint,updated_at=now() WHERE id=#{run} AND status='running' AND lease_until>clock_timestamp() AND EXTRACT(EPOCH FROM(clock_timestamp()-started_at))*1000+(SELECT COALESCE(SUM(pr.active_millis),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch AND pr.id<>agent_runs.id)<300000")
  int heartbeat(String run);

  @Update(
      "UPDATE agent_runs SET model_requests=model_requests+1 WHERE id=#{run} AND (SELECT COALESCE(SUM(pr.model_requests),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch)<12 AND EXTRACT(EPOCH FROM(clock_timestamp()-started_at))*1000+(SELECT COALESCE(SUM(pr.active_millis),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch AND pr.id<>agent_runs.id)<300000")
  int reserve(String run);

  @Update(
      "UPDATE agent_tasks SET partial_text=partial_text || #{text},updated_at=now() WHERE id=#{task} AND octet_length(partial_text || #{text})<=65536")
  int delta(String task, String text);

  @Update(
      "UPDATE agent_tasks SET status=#{status},answer=#{answer},blocker=#{blocker},updated_at=now() WHERE id=#{task}")
  void finishTask(String task, String status, String answer, String blocker);

  @Update(
      "UPDATE agent_runs SET status=#{status},active_millis=LEAST(300000,EXTRACT(EPOCH FROM (clock_timestamp()-started_at))*1000)::bigint,updated_at=now() WHERE id=#{run}")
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
      "SELECT GREATEST(COALESCE(MIN(sequence),(SELECT sequence+1 FROM agent_conversations WHERE id=#{conversation})),COALESCE(MAX(sequence) FILTER (WHERE expires_at<=now()),0)+1) FROM agent_events WHERE conversation_id=#{conversation}")
  long first(String conversation);

  @Select(
      "SELECT t.id FROM agent_tasks t JOIN agent_runs r ON r.task_id=t.id AND r.fencing=t.fence WHERE r.status='running' AND r.lease_until<=clock_timestamp() LIMIT 50")
  List<String> expired();

  @Select(TASK + "WHERE t.id=#{id}")
  TaskRow findTask(String id);

  @Select(TASK + "WHERE t.id=#{id} FOR UPDATE OF t")
  TaskRow lockTask(String id);

  @Update(
      "UPDATE agent_runs SET status=#{status},active_millis=GREATEST(active_millis,LEAST(300000,EXTRACT(EPOCH FROM (LEAST(lease_until,clock_timestamp())-started_at))*1000)::bigint) WHERE task_id=#{id} AND status='running' AND lease_until<=clock_timestamp()")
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
      "UPDATE agent_tasks SET goal=#{goal},goal_revision=goal_revision+1,rubric=NULL,session_digest=#{digest},updated_at=now() WHERE id=#{task}")
  void steer(String task, String goal, String digest);

  @Update(
      "UPDATE agent_tasks SET status='queued',answer=NULL,blocker=NULL,rubric=NULL,current_action=NULL,updated_at=now() WHERE id=#{task}")
  void requeue(String task);

  @Update(
      "UPDATE agent_tasks SET budget_epoch=budget_epoch+1,session_digest=#{digest},updated_at=now() WHERE id=#{task}")
  void authorize(String task, String digest);

  @Update(
      "UPDATE agent_runs SET tool_calls=tool_calls+1 WHERE id=#{run} AND (SELECT COALESCE(SUM(pr.tool_calls),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch)<32 AND EXTRACT(EPOCH FROM(clock_timestamp()-started_at))*1000+(SELECT COALESCE(SUM(pr.active_millis),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch AND pr.id<>agent_runs.id)<300000")
  int reserveTool(String run);

  @Update("UPDATE agent_tasks SET current_action=#{action},updated_at=now() WHERE id=#{task}")
  void activity(String task, String action);

  @Update("UPDATE agent_tasks SET plan=#{plan},updated_at=now() WHERE id=#{task}")
  void plan(String task, String plan);

  @Update("UPDATE agent_tasks SET rubric=CAST(#{check} AS jsonb),updated_at=now() WHERE id=#{task}")
  void rubric(String task, String check);

  @Insert(
      "INSERT INTO agent_task_materials(id,task_id,owner_id,document_id,capture_id,external_source,title,revision,sha256,characters,byte_size,body,asset_id) VALUES(#{material.metadata.id},#{task},#{owner},#{material.metadata.documentId},#{material.metadata.captureId},#{material.metadata.externalSource},#{material.metadata.title},#{material.metadata.revision},#{material.metadata.sha256},#{material.metadata.characters},#{material.metadata.byteSize},#{material.body},#{material.assetId}) ON CONFLICT DO NOTHING")
  void materialInsert(String task, String owner, MaterialContent material);

  @Select(
      "SELECT id,task_id,owner_id,document_id,title,revision,sha256,characters,read_characters,byte_size,body,asset_id,capture_id,external_source FROM agent_task_materials WHERE task_id=#{task} AND COALESCE(document_id,'capture:'||capture_id,'external:'||id)=#{document}")
  MaterialRow material(String task, String document);

  @Select(
      "SELECT id,task_id,owner_id,document_id,title,revision,sha256,characters,read_characters,byte_size,body,asset_id,capture_id,external_source FROM agent_task_materials WHERE task_id=#{task} AND id=#{id} AND owner_id=#{owner}")
  MaterialRow materialById(String owner, String task, String id);

  @Update(
      "UPDATE agent_task_materials SET read_characters=GREATEST(read_characters,#{end}) WHERE task_id=#{task} AND id=#{material} AND read_characters>=#{offset} AND #{end}<=characters")
  int recordRead(String task, String material, int offset, int end);

  @Insert(
      "INSERT INTO agent_completion_checks(id,task_id,run_id,goal_revision,rubric,draft) SELECT #{id},id,#{run},goal_revision,CAST(#{check} AS jsonb),partial_text FROM agent_tasks WHERE id=#{task}")
  void completionCheck(String id, String task, String run, String check);

  @Update("UPDATE agent_tasks SET partial_text='',updated_at=now() WHERE id=#{task}")
  void clearDraft(String task);

  @Update(
      "UPDATE agent_task_materials SET body=NULL,asset_id=#{asset} WHERE task_id=#{task} AND id=#{material} AND body IS NOT NULL")
  void materialBlob(String task, String material, String asset);
}
