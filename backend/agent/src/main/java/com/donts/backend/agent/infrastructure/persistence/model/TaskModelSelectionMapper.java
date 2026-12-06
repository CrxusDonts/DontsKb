package com.donts.backend.agent.infrastructure.persistence.model;

import org.apache.ibatis.annotations.*;

/** 会话选择按会话行串行化。 */
@Mapper
public interface TaskModelSelectionMapper {
  @Select(
      "SELECT id FROM agent_conversations WHERE owner_id=#{owner} AND id=#{conversation} FOR UPDATE")
  String lock(String owner, String conversation);

  @Select(
      "SELECT jsonb_build_object('revision',revision,'selection',selection)::text FROM agent_conversation_model_selections WHERE owner_id=#{owner} AND conversation_id=#{conversation}")
  String current(String owner, String conversation);

  @Select(
      """
      SELECT s.selection::text
      FROM agent_conversation_model_selections s
      JOIN agent_memory_review_sources src ON src.owner_id=s.owner_id AND src.conversation_id=s.conversation_id
      WHERE s.owner_id=#{owner} AND s.conversation_id=#{conversation}
        AND src.task_id=#{task} AND src.message_id=#{message}
        AND EXISTS (
          SELECT 1 FROM agent_model_reservations r
          JOIN agent_model_request_bindings b ON b.request_id=r.operation_id AND b.task_id=r.task_id AND b.owner_id=r.owner_id
          WHERE r.task_id=src.task_id AND r.owner_id=src.owner_id AND b.created_at>=src.created_at
            AND b.binding#>>'{model,id}'=s.selection->>'profileId'
            AND b.binding#>>'{model,version}'=s.selection->>'expectedModelVersion'
        )
      """)
  String usedSelection(String owner, String conversation, String task, String message);

  @Select(
      "SELECT receipt::text FROM agent_idempotency_operations WHERE owner_id=#{owner} AND scope='conversation_model' AND scope_key=#{conversation} AND operation_id=#{operation}")
  String operation(String owner, String conversation, String operation);

  @Insert(
      "INSERT INTO agent_conversation_model_selections(owner_id,conversation_id,revision,selection) VALUES(#{owner},#{conversation},#{revision},CAST(#{selection} AS jsonb)) ON CONFLICT(conversation_id) DO UPDATE SET revision=EXCLUDED.revision,selection=EXCLUDED.selection WHERE agent_conversation_model_selections.owner_id=EXCLUDED.owner_id")
  int save(String owner, String conversation, long revision, String selection);

  @Insert(
      "INSERT INTO agent_idempotency_operations(owner_id,scope,scope_key,operation_id,receipt) VALUES(#{owner},'conversation_model',#{conversation},#{operation},CAST(#{receipt} AS jsonb))")
  void record(String owner, String conversation, String operation, String receipt);

  @Select("SELECT binding::text FROM agent_model_request_bindings WHERE request_id=#{request}")
  String binding(String request);

  @Insert(
      "INSERT INTO agent_model_request_bindings(request_id,owner_id,task_id,run_id,selection_revision,binding) VALUES(#{requestId},#{ownerId},#{taskId},#{runId},#{selectionRevision},CAST(#{json} AS jsonb))")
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
