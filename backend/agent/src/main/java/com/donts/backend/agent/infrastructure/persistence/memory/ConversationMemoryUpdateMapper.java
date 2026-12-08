package com.donts.backend.agent.infrastructure.persistence.memory;

import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/** 会话内个人记忆变更回执事件与实时撤销态的只读查询 Mapper。 */
@Mapper
public interface ConversationMemoryUpdateMapper {
  /** 按序号升序读取指定账号与会话最近发生的 {@code memory_updated} 事件（最多返回 {@code limit} 条）。 */
  @Select(
      """
      SELECT event_id,task_id,sequence,payload_json,occurred_at
      FROM (
        SELECT e.event_id,e.task_id,e.sequence,e.payload::text AS payload_json,e.occurred_at
        FROM agent_events e
        JOIN agent_conversations c ON c.id=e.conversation_id
        LEFT JOIN agent_tasks t
          ON t.id=COALESCE(e.task_id, e.payload#>>'{memoryUpdate,taskId}')
         AND t.owner_id=c.owner_id
         AND t.conversation_id=e.conversation_id
        WHERE c.owner_id=#{ownerId}
          AND e.conversation_id=#{conversationId}
          AND e.kind='memory_updated'
          AND t.superseded_by_task_id IS NULL
        ORDER BY e.sequence DESC
        LIMIT #{limit}
      ) recent
      ORDER BY recent.sequence ASC
      """)
  List<MemoryUpdateEventRow> listRecentEvents(
      @Param("ownerId") String ownerId,
      @Param("conversationId") String conversationId,
      @Param("limit") int limit);

  /** 按账号与记忆标识集合批量读取当前状态，用于判定各回执项是否已被撤销。 */
  @Select(
      """
      <script>
      SELECT id,status,revoked_at
      FROM agent_memories
      WHERE owner_id=#{ownerId}
        AND id IN
        <foreach collection="ids" item="id" open="(" separator="," close=")">
          #{id}
        </foreach>
      </script>
      """)
  List<MemoryStatusRow> listMemoryStatuses(
      @Param("ownerId") String ownerId, @Param("ids") List<String> ids);
}
