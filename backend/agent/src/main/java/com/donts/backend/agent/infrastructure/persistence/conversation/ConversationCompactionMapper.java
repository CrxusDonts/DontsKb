package com.donts.backend.agent.infrastructure.persistence.conversation;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/** 会话级手动上下文压缩表 {@code agent_conversation_compactions} 的专属 MyBatis Mapper。 */
@Mapper
public interface ConversationCompactionMapper {
  /** 标准投影列。 */
  String COMPACTION_SELECT =
      "SELECT id,conversation_id,owner_id,operation_id,request_hash,anchor_task_id,"
          + "anchor_created_at,compacted_turns,source_chars,summary_chars,instruction,"
          + "summary_text,message_id,created_at FROM agent_conversation_compactions ";

  @Select(
      COMPACTION_SELECT
          + "WHERE owner_id=#{ownerId} AND conversation_id=#{conversationId} "
          + "AND operation_id=#{operationId}")
  ConversationCompactionRow findByOperation(
      @Param("ownerId") String ownerId,
      @Param("conversationId") String conversationId,
      @Param("operationId") String operationId);

  @Select(
      COMPACTION_SELECT
          + "WHERE owner_id=#{ownerId} AND conversation_id=#{conversationId} "
          + "ORDER BY created_at DESC, id DESC LIMIT 1")
  ConversationCompactionRow findLatest(
      @Param("ownerId") String ownerId, @Param("conversationId") String conversationId);

  @Select(
      COMPACTION_SELECT
          + "WHERE owner_id=#{ownerId} AND conversation_id=#{conversationId} AND id=#{id}")
  ConversationCompactionRow findById(
      @Param("ownerId") String ownerId,
      @Param("conversationId") String conversationId,
      @Param("id") String id);

  @Insert(
      "INSERT INTO agent_conversation_compactions("
          + "id,conversation_id,owner_id,operation_id,request_hash,anchor_task_id,"
          + "anchor_created_at,compacted_turns,source_chars,summary_chars,instruction,"
          + "summary_text,message_id,created_at) VALUES("
          + "#{id},#{conversationId},#{ownerId},#{operationId},#{requestHash},#{anchorTaskId},"
          + "#{anchorCreatedAt},#{compactedTurns},#{sourceChars},#{summaryChars},#{instruction},"
          + "#{summaryText},#{messageId},clock_timestamp())")
  int insert(ConversationCompactionRow row);
}
