package com.donts.backend.agent.infrastructure.persistence.conversation;

import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** 会话元数据、会话消息、增量事件与会话级工作对象引用索引的专属 MyBatis Mapper。 */
@Mapper
public interface ConversationMapper {
  /** 按真实账号归属汇总任务与待确认提案的会话公开投影查询。 */
  String CONVERSATION_SELECT =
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

  /** 会话消息表标准投影列。 */
  String MESSAGE_SELECT =
      "SELECT"
          + " id,conversation_id,owner_id,operation_id,turn_status,role,kind,content,action,target_task_id,target_goal_revision,linked_task_id,references_json::text"
          + " AS references_json,request_fingerprint,model_id,input_tokens,output_tokens,cached_tokens,latency_millis,created_at"
          + " FROM agent_conversation_messages ";

  /** 会话工作引用索引表标准投影列。 */
  String REFERENCE_SELECT =
      "SELECT id,owner_id,conversation_id,ref_type,object_key,source_task_id,goal_revision,"
          + "version_label,title,status,ref_json::text AS ref_json,touched_at "
          + "FROM agent_conversation_references ";

  @Insert(
      "INSERT INTO agent_conversations(id,owner_id,operation_id,title)"
          + " VALUES(#{id},#{owner},#{operation},'新对话') ON CONFLICT (owner_id,operation_id) DO"
          + " NOTHING")
  int createConversation(String id, String owner, String operation);

  @Insert(
      "INSERT INTO agent_conversations(id,owner_id,operation_id,title,initial_model_selection)"
          + " VALUES(#{id},#{owner},#{operation},'新对话',CAST(#{selection} AS jsonb)) ON CONFLICT"
          + " (owner_id,operation_id) DO NOTHING")
  int createConversationWithSelection(String id, String owner, String operation, String selection);

  @Select(
      "SELECT initial_model_selection::text FROM agent_conversations WHERE owner_id=#{owner} AND"
          + " id=#{id}")
  String initialModelSelection(String owner, String id);

  @Select(CONVERSATION_SELECT + "WHERE c.owner_id=#{owner} AND c.operation_id=#{operation}")
  ConversationRow byOperation(String owner, String operation);

  @Select(CONVERSATION_SELECT + "WHERE c.owner_id=#{owner} AND c.id=#{id}")
  ConversationRow conversation(String owner, String id);

  @Select("SELECT sequence FROM agent_conversations WHERE owner_id=#{owner} AND id=#{id}")
  Long conversationSequence(String owner, String id);

  @Select(
      CONVERSATION_SELECT + "WHERE c.owner_id=#{owner} ORDER BY c.updated_at DESC,c.id LIMIT 50")
  List<ConversationRow> conversations(String owner);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select("SELECT id FROM agent_conversations WHERE owner_id=#{owner} AND id=#{id} FOR UPDATE")
  String lockConversation(String owner, String id);

  @Update(
      "UPDATE agent_conversations SET title=CASE WHEN sequence=0 THEN left(#{title},80) ELSE title"
          + " END,updated_at=now() WHERE id=#{conversation}")
  void updateTitle(String conversation, String title);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      "UPDATE agent_conversations SET sequence=sequence+1,updated_at=now() WHERE id=#{conversation}"
          + " RETURNING sequence")
  long nextSequence(String conversation);

  @Insert(
      "INSERT INTO agent_events(event_id,conversation_id,task_id,sequence,kind,payload,expires_at)"
          + " VALUES(#{id},#{conversation},#{task},#{sequence},#{kind},CAST(#{payload} AS"
          + " jsonb),CASE WHEN #{kind}='message_delta' THEN now()+interval '7 days' ELSE NULL END)")
  void insertEvent(
      String id, String conversation, String task, long sequence, String kind, String payload);

  @Select(
      "SELECT event_id,conversation_id,task_id,sequence,kind,payload::text,occurred_at FROM"
          + " agent_events WHERE conversation_id=#{conversation} AND sequence>#{after} ORDER BY"
          + " sequence LIMIT 200")
  List<EventRow> events(String conversation, long after);

  @Select(
      "SELECT GREATEST(COALESCE((SELECT sequence FROM agent_events WHERE"
          + " conversation_id=#{conversation} ORDER BY sequence ASC LIMIT 1),(SELECT sequence+1"
          + " FROM agent_conversations WHERE id=#{conversation})),COALESCE((SELECT MAX(sequence)"
          + " FROM agent_events WHERE conversation_id=#{conversation} AND expires_at IS NOT NULL"
          + " AND expires_at<=now()),0)+1)")
  long firstSequence(String conversation);

  @Select(
      MESSAGE_SELECT
          + "WHERE owner_id=#{owner} AND conversation_id=#{conversation} AND"
          + " operation_id=#{operation}")
  ConversationMessageRow findMessageByOperation(
      String owner, String conversation, String operation);

  @Update(
      "UPDATE agent_conversation_messages SET"
          + " turn_status=#{turnStatus},action=#{action},target_task_id=#{targetTaskId},target_goal_revision=#{targetGoalRevision},linked_task_id=#{linkedTaskId},model_id=#{modelId},input_tokens=#{inputTokens},output_tokens=#{outputTokens},cached_tokens=#{cachedTokens},latency_millis=#{latencyMillis}"
          + " WHERE id=#{id} AND owner_id=#{ownerId} AND conversation_id=#{conversationId} AND"
          + " role='user'")
  int finalizeUserMessage(ConversationMessageRow row);

  @Select(
      MESSAGE_SELECT + "WHERE owner_id=#{owner} AND conversation_id=#{conversation} AND id=#{id}")
  ConversationMessageRow findMessageById(String owner, String conversation, String id);

  @Select(
      MESSAGE_SELECT
          + "WHERE owner_id=#{owner} AND conversation_id=#{conversation} ORDER BY created_at ASC,id"
          + " ASC LIMIT 500")
  List<ConversationMessageRow> listMessages(String owner, String conversation);

  @Select(
      "SELECT * FROM ("
          + MESSAGE_SELECT
          + " WHERE owner_id=#{owner} AND conversation_id=#{conversation} AND id NOT IN (SELECT"
          + " message_id FROM agent_conversation_turn_queue WHERE owner_id=#{owner} AND"
          + " conversation_id=#{conversation} AND sequence>=#{sequence}) ORDER BY created_at"
          + " DESC,id DESC LIMIT 10) history ORDER BY created_at ASC,id ASC")
  List<ConversationMessageRow> listMessagesForTurn(
      String owner, String conversation, long sequence);

  @Insert(
      "INSERT INTO agent_conversation_messages("
          + "id,conversation_id,owner_id,operation_id,turn_status,role,kind,content,action,"
          + "target_task_id,target_goal_revision,linked_task_id,references_json,"
          + "request_fingerprint,model_id,input_tokens,output_tokens,cached_tokens,latency_millis)"
          + " VALUES("
          + "#{id},#{conversationId},#{ownerId},#{operationId},#{turnStatus},#{role},#{kind},#{content},#{action},#{targetTaskId},#{targetGoalRevision},#{linkedTaskId},CAST(#{referencesJson}"
          + " AS jsonb),"
          + "#{requestFingerprint},#{modelId},#{inputTokens},#{outputTokens},#{cachedTokens},#{latencyMillis})")
  void insertMessage(ConversationMessageRow row);

  @Update(
      "UPDATE agent_conversation_messages SET linked_task_id=#{taskId} "
          + "WHERE owner_id=#{owner} AND conversation_id=#{conversation} AND id=#{messageId} "
          + "AND (linked_task_id IS NULL OR linked_task_id=#{taskId})")
  int linkMessageTask(String owner, String conversation, String messageId, String taskId);

  @Insert(
      "INSERT INTO agent_conversation_references("
          + "id,owner_id,conversation_id,ref_type,object_key,source_task_id,goal_revision,version_label,title,status,ref_json,touched_at)"
          + " VALUES("
          + "#{id},#{ownerId},#{conversationId},#{refType},#{objectKey},#{sourceTaskId},#{goalRevision},#{versionLabel},#{title},#{status},CAST(#{refJson}"
          + " AS jsonb),COALESCE(#{touchedAt},clock_timestamp())) ON CONFLICT"
          + " (owner_id,conversation_id,ref_type,object_key) DO UPDATE SET "
          + "source_task_id=COALESCE(EXCLUDED.source_task_id,agent_conversation_references.source_task_id),"
          + "goal_revision=GREATEST(agent_conversation_references.goal_revision,EXCLUDED.goal_revision),"
          + "version_label=COALESCE(EXCLUDED.version_label,agent_conversation_references.version_label),"
          + "title=EXCLUDED.title,"
          + "status=COALESCE(EXCLUDED.status,agent_conversation_references.status),"
          + "ref_json=EXCLUDED.ref_json,touched_at=clock_timestamp()")
  void upsertReference(ConversationReferenceRow row);

  @Select(
      REFERENCE_SELECT
          + "WHERE owner_id=#{owner} AND conversation_id=#{conversation} AND (#{refType}::text IS"
          + " NULL OR ref_type=#{refType}) AND (#{query}::text IS NULL OR title ILIKE '%' ||"
          + " #{query} || '%' OR object_key ILIKE '%' || #{query} || '%') ORDER BY touched_at"
          + " DESC,id ASC LIMIT #{limit}")
  List<ConversationReferenceRow> listReferences(
      @Param("owner") String owner,
      @Param("conversation") String conversation,
      @Param("query") String query,
      @Param("refType") String refType,
      @Param("limit") int limit);

  @Select(
      REFERENCE_SELECT + "WHERE owner_id=#{owner} AND conversation_id=#{conversation} AND id=#{id}")
  ConversationReferenceRow findIndexedReference(
      @Param("owner") String owner,
      @Param("conversation") String conversation,
      @Param("id") String id);
}
