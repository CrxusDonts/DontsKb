package com.donts.backend.agent.infrastructure.persistence.model;

import com.donts.backend.agent.infrastructure.persistence.memory.MemoryReviewMapper;
import org.apache.ibatis.annotations.*;

/** 会话选择按会话行串行化。 */
@Mapper
public interface TaskModelSelectionMapper {
  @Select(
      "SELECT id FROM agent_conversations WHERE owner_id=#{owner} AND id=#{conversation} FOR UPDATE")
  String lock(String owner, String conversation);

  @Select(
      "SELECT jsonb_build_object('revision',model_selection_revision,'selection',attributes->'modelSelection')::text FROM agent_conversations WHERE owner_id=#{owner} AND id=#{conversation} AND jsonb_exists(attributes,'modelSelection')")
  String current(String owner, String conversation);

  @Select(
      """
      SELECT (c.attributes->'modelSelection')::text
      FROM agent_conversations c
      JOIN (
      """
          + MemoryReviewMapper.REVIEW_SOURCES_SQL
          + """
      ) src ON src.owner_id=c.owner_id AND src.conversation_id=c.id
      WHERE c.owner_id=#{owner} AND c.id=#{conversation}
        AND jsonb_exists(c.attributes,'modelSelection')
        AND src.task_id=#{task} AND src.message_id=#{message}
        AND EXISTS (
          SELECT 1 FROM agent_model_calls mc
          WHERE mc.task_id=src.task_id AND mc.owner_id=src.owner_id
            AND mc.binding IS NOT NULL AND mc.reserved_output IS NOT NULL
            AND mc.created_at>=src.created_at
            AND mc.binding#>>'{model,id}'=c.attributes->'modelSelection'->>'profileId'
            AND mc.binding#>>'{model,version}'=c.attributes->'modelSelection'->>'expectedModelVersion'
        )
      """)
  String usedSelection(String owner, String conversation, String task, String message);

  @Select(
      "SELECT receipt::text FROM agent_idempotency_operations WHERE owner_id=#{owner} AND scope='conversation_model' AND scope_key=#{conversation} AND operation_id=#{operation}")
  String operation(String owner, String conversation, String operation);

  @Update(
      "UPDATE agent_conversations SET model_selection_revision=#{revision},attributes=attributes || jsonb_build_object('modelSelection',CAST(#{selection} AS jsonb)) WHERE owner_id=#{owner} AND id=#{conversation}")
  int save(String owner, String conversation, long revision, String selection);

  @Insert(
      "INSERT INTO agent_idempotency_operations(owner_id,scope,scope_key,operation_id,receipt) VALUES(#{owner},'conversation_model',#{conversation},#{operation},CAST(#{receipt} AS jsonb))")
  void record(String owner, String conversation, String operation, String receipt);

  @Select(
      "SELECT binding::text FROM agent_model_calls WHERE request_id=#{request} AND binding IS NOT NULL")
  String binding(String request);

  @Insert(
      "INSERT INTO agent_model_calls(request_id,owner_id,task_id,run_id,selection_revision,binding) VALUES(#{requestId},#{ownerId},#{taskId},#{runId},#{selectionRevision},CAST(#{json} AS jsonb))")
  void insertBinding(
      String requestId,
      String ownerId,
      String taskId,
      String runId,
      long selectionRevision,
      String json);

  @Select(
      "SELECT EXISTS(SELECT 1 FROM agent_model_private_context WHERE owner_id=#{owner} AND conversation_id=#{conversation} AND kind=#{kind} AND content_hash=#{hash} AND model_version=#{version})")
  boolean hasPrivateContext(
      String owner, String conversation, String kind, String hash, String version);

  @Insert(
      "INSERT INTO agent_model_private_context(owner_id,conversation_id,kind,content_hash,model_version) VALUES(#{owner},#{conversation},#{kind},#{hash},#{version}) ON CONFLICT DO NOTHING")
  void rememberPrivateContext(
      String owner, String conversation, String kind, String hash, String version);

  @Update(
      "UPDATE agent_tasks SET in_flight_model_request=CAST(#{value} AS jsonb) WHERE owner_id=#{owner} AND id=#{task} AND status='running'")
  int setInFlight(String owner, String task, String value);

  @Update(
      "UPDATE agent_tasks SET in_flight_model_request=NULL WHERE owner_id=#{owner} AND id=#{task} AND in_flight_model_request->>'requestId'=#{request}")
  int clearInFlight(String owner, String task, String request);

  @Select(
      "SELECT reasoning_effort FROM agent_conversations WHERE owner_id=#{owner} AND id=#{conversation}")
  String reasoningEffort(String owner, String conversation);

  @Update(
      "UPDATE agent_conversations SET reasoning_effort=NULL, updated_at=clock_timestamp() WHERE owner_id=#{owner} AND id=#{conversation}")
  int clearReasoningEffort(String owner, String conversation);
}
