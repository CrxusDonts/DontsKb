package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.conversation.dto.ConversationTurnJob;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface ConversationTurnQueueMapper {
  /** 队列行字段投影。 */
  String COLUMNS =
      "id,owner_id,conversation_id,message_id,operation_id,request_fingerprint,session_digest,content,original_selection_revision,selection_revision,binding_json,sequence,status,lease_token";

  @Insert(
      "INSERT INTO agent_conversation_turn_queue"
          + " (id,owner_id,conversation_id,message_id,operation_id,request_fingerprint,session_digest,content,original_selection_revision,selection_revision,binding_json,sequence,status)"
          + " VALUES"
          + " (#{id},#{ownerId},#{conversationId},#{messageId},#{operationId},#{requestFingerprint},#{sessionDigest},#{content},#{originalSelectionRevision},#{selectionRevision},#{bindingJson},#{sequence},'queued')")
  void insert(ConversationTurnJob job);

  @Select(
      "SELECT "
          + COLUMNS
          + " FROM agent_conversation_turn_queue WHERE owner_id=#{owner} AND"
          + " conversation_id=#{conversation} AND operation_id=#{operation}")
  ConversationTurnJob find(String owner, String conversation, String operation);

  @Select(
      """
      WITH next AS (
        SELECT q.id FROM agent_conversation_turn_queue q
        WHERE (q.status='queued' OR (q.status='running' AND q.lease_until < now()))
          AND NOT EXISTS (SELECT 1 FROM agent_conversation_turn_queue earlier
            WHERE earlier.owner_id=q.owner_id AND earlier.conversation_id=q.conversation_id
              AND earlier.sequence < q.sequence AND earlier.status IN ('queued','running'))
        ORDER BY q.created_at,q.id FOR UPDATE SKIP LOCKED LIMIT 1
      ) UPDATE agent_conversation_turn_queue q SET status='running',lease_token=#{token},
        lease_until=now()+interval '120 seconds' FROM next WHERE q.id=next.id
        RETURNING q.id,q.owner_id,q.conversation_id,q.message_id,q.operation_id,q.request_fingerprint,
          q.session_digest,q.content,q.original_selection_revision,q.selection_revision,q.binding_json,q.sequence,q.status,q.lease_token
      """)
  ConversationTurnJob claim(String token);

  @Select(
      "SELECT EXISTS (SELECT 1 FROM agent_conversation_turn_queue WHERE id=#{id} AND"
          + " status='running' AND lease_token=#{token} AND lease_until>now() FOR UPDATE)")
  boolean lockValid(String id, String token);

  @Update(
      "UPDATE agent_conversation_turn_queue SET status=#{status},lease_token=NULL,lease_until=NULL"
          + " WHERE id=#{id} AND status='running' AND lease_token=#{token}")
  int finish(String id, String token, String status);

  @Select(
      "SELECT EXISTS (SELECT 1 FROM agent_conversation_turn_queue WHERE owner_id=#{owner} AND"
          + " conversation_id=#{conversation} AND status IN ('queued','running'))")
  boolean hasPending(String owner, String conversation);
}
