package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.conversation.dto.ForkAnchor;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Select;

/** 会话 Mapper 的分支查询。所有文本边界均使用来源会话的提交序号。 */
public interface ConversationForkStatements {
  @Insert(
      """
      INSERT INTO agent_conversations(id,owner_id,operation_id,title,title_manually_set,approval_mode,reasoning_effort,fork_origin)
      SELECT #{id},owner_id,#{operation},left(title,75) || ' · 分支',true,approval_mode,reasoning_effort,CAST(#{origin} AS jsonb)
      FROM agent_conversations WHERE id=#{source} AND owner_id=#{owner}
      ON CONFLICT (owner_id,operation_id) DO NOTHING
      """)
  int createFork(String id, String owner, String source, String operation, String origin);

  @Select(
      """
      SELECT id FROM agent_conversations WHERE owner_id=#{owner} AND operation_id=#{operation}
        AND fork_origin=CAST(#{origin} AS jsonb)
      """)
  String sameFork(String owner, String operation, String origin);

  @Select(
      """
      SELECT id,conversation_id,owner_id,NULL AS operation_id,role,
        COALESCE(message_kind,'fork_history') AS kind,
        content,NULL AS action,NULL AS target_task_id,NULL AS target_goal_revision,
        NULL AS linked_task_id,NULL AS references_json,NULL AS sent_references_json,
        NULL AS request_fingerprint,created_at,
        NULL AS compacted_turns,NULL AS source_chars,NULL AS summary_chars,
        NULL AS compaction_instruction
      FROM agent_fork_messages WHERE owner_id=#{owner} AND conversation_id=#{source}
      ORDER BY ordinal
      """)
  List<ConversationMessageRow> forkHistory(String owner, String source);

  @Select(
      """
      SELECT ordinal FROM agent_fork_messages
      WHERE owner_id=#{owner} AND conversation_id=#{source} AND id=#{id}
      """)
  Long inheritedOrdinal(String owner, String source, String id);

  @Select(
      """
      SELECT MIN(e.sequence) FROM agent_events e
      WHERE e.conversation_id=#{source} AND CASE #{anchor.kind}
        WHEN 'message' THEN e.kind='message' AND e.payload#>>'{message,id}'=#{anchor.id}
          AND NOT EXISTS (SELECT 1 FROM agent_tasks st WHERE st.owner_id=#{owner}
            AND st.conversation_id=#{source} AND st.superseded_by_task_id IS NOT NULL
            AND (st.trigger_message_id=e.payload#>>'{message,id}' OR st.id=e.payload#>>'{message,linkedTaskId}'))
        WHEN 'task_message' THEN e.kind='message_closed' AND e.payload->>'messageId'=#{anchor.id}
          AND EXISTS (SELECT 1 FROM agent_tasks t WHERE t.id=e.task_id
            AND t.owner_id=#{owner} AND t.conversation_id=e.conversation_id AND t.superseded_by_task_id IS NULL)
          AND EXISTS (SELECT 1 FROM agent_stream_messages m WHERE m.id=#{anchor.id}
            AND m.owner_id=#{owner} AND m.task_id=e.task_id AND m.closed_sequence=e.sequence AND m.content<>'')
        WHEN 'task_goal' THEN e.task_id=#{anchor.id}
          AND EXISTS (SELECT 1 FROM agent_tasks t WHERE t.id=e.task_id
            AND t.owner_id=#{owner} AND t.conversation_id=e.conversation_id AND t.superseded_by_task_id IS NULL)
          AND e.payload#>>'{task,goalRevision}'=CAST(#{anchor.goalRevision} AS text)
          AND e.payload#>>'{task,goal}'<>''
        WHEN 'task_answer' THEN e.task_id=#{anchor.id}
          AND EXISTS (SELECT 1 FROM agent_tasks t WHERE t.id=e.task_id
            AND t.owner_id=#{owner} AND t.conversation_id=e.conversation_id AND t.superseded_by_task_id IS NULL)
          AND e.payload#>>'{task,goalRevision}'=CAST(#{anchor.goalRevision} AS text)
          AND e.payload#>>'{task,answer}'<>''
        ELSE false END
      """)
  Long anchorSequence(String owner, String source, ForkAnchor anchor);

  @Insert(
      """
      INSERT INTO agent_fork_messages(conversation_id,owner_id,ordinal,role,message_kind,content,created_at)
      SELECT #{destination},owner_id,ordinal,role,message_kind,content,created_at FROM agent_fork_messages
      WHERE owner_id=#{owner} AND conversation_id=#{source}
        AND (CAST(#{through} AS bigint) IS NULL OR ordinal<=#{through})
      """)
  int copyInherited(String owner, String source, String destination, Long through);

  /**
   * 用截止序号还原目标修订与排队处置，再按客户端的任务/独立消息位置截取前缀。
   * 同任务内先展示目标，再展示闭合模型消息和最终回答；排除重复触发消息与终稿。
   */
  @Insert(
      """
      WITH task_states AS (
        SELECT e.task_id,e.sequence,e.occurred_at,t.created_at AS entry_time,
          min(e.sequence) OVER (PARTITION BY e.task_id) AS entry_sequence,
          e.payload#>>'{task,goalRevision}' AS revision,
          e.payload#>>'{task,goal}' AS goal,e.payload#>>'{task,answer}' AS answer,
          e.payload#>>'{task,triggerMessageId}' AS trigger_id,
          e.payload#>>'{task,queueDisposition}' AS disposition,
          e.payload#>>'{task,supersededByTaskId}' AS superseded_by
        FROM agent_events e JOIN agent_tasks t ON t.id=e.task_id AND t.owner_id=#{owner}
          AND t.conversation_id=e.conversation_id
          AND t.superseded_by_task_id IS NULL
        WHERE e.conversation_id=#{source} AND e.sequence<=#{cutoff}
          AND e.kind IN ('task','result','activity','delivery','approval','error')
          AND e.payload#>>'{task,goal}' IS NOT NULL
      ), latest AS (
        SELECT DISTINCT ON (task_id) * FROM task_states ORDER BY task_id,sequence DESC
      ), goals AS (
        SELECT DISTINCT ON (e.task_id) e.* FROM task_states e
        JOIN latest l ON e.task_id=l.task_id AND e.revision=l.revision
        WHERE l.disposition IS NULL AND l.superseded_by IS NULL ORDER BY e.task_id,e.sequence
      ), answers AS (
        SELECT DISTINCT ON (e.task_id) e.* FROM task_states e
        JOIN goals g ON e.task_id=g.task_id AND e.revision=g.revision
        WHERE e.answer<>'' ORDER BY e.task_id,e.sequence
      ), closed AS (
        SELECT m.task_id,m.closed_sequence AS sequence,e.occurred_at,m.content,
          g.entry_time,g.entry_sequence,
          row_number() OVER (PARTITION BY m.task_id ORDER BY m.closed_sequence DESC) AS recency
        FROM agent_events e JOIN agent_stream_messages m
          ON m.id=e.payload->>'messageId' AND m.closed_sequence=e.sequence AND m.task_id=e.task_id
        JOIN goals g ON g.task_id=m.task_id
        WHERE e.conversation_id=#{source} AND e.sequence<=#{cutoff} AND e.kind='message_closed'
          AND m.owner_id=#{owner} AND m.content<>''
      ), visible AS (
        SELECT 'message' AS kind,m.created_at AS entry_time,e.sequence AS entry_sequence,
          0 AS part,e.sequence,m.created_at AS occurred_at,m.role,
          CASE WHEN m.kind='compaction_summary' THEN 'compaction_summary' ELSE NULL END AS message_kind,
          m.content
        FROM agent_events e JOIN agent_conversation_messages m ON m.id=e.payload#>>'{message,id}'
          AND m.owner_id=#{owner} AND m.conversation_id=e.conversation_id
        WHERE e.conversation_id=#{source} AND e.sequence<=#{cutoff} AND e.kind='message'
          AND NOT EXISTS (SELECT 1 FROM latest t
            WHERE t.trigger_id=m.id OR t.task_id=e.payload#>>'{message,linkedTaskId}')
          AND NOT EXISTS (SELECT 1 FROM agent_tasks st
            WHERE st.owner_id=#{owner} AND st.conversation_id=#{source}
              AND st.superseded_by_task_id IS NOT NULL
              AND (st.trigger_message_id=m.id OR st.id=m.linked_task_id))
        UNION ALL SELECT 'task_goal',g.entry_time,g.entry_sequence,0,g.sequence,g.occurred_at,
          CASE WHEN s.id IS NULL THEN 'user' ELSE 'system' END,
          NULL,
          CASE WHEN s.id IS NULL THEN g.goal ELSE t.original_goal END
          FROM goals g JOIN agent_tasks t ON t.id=g.task_id
          LEFT JOIN agent_schedules s ON s.id=t.schedule_id AND s.owner_id=t.owner_id AND s.conversation_id=t.conversation_id
        UNION ALL SELECT 'task_message',entry_time,entry_sequence,1,sequence,occurred_at,'assistant',NULL,content
          FROM closed c WHERE c.recency<>1 OR NOT EXISTS (SELECT 1 FROM answers a
            WHERE a.task_id=c.task_id AND a.answer=c.content AND a.sequence>=c.sequence)
        UNION ALL SELECT 'task_answer',entry_time,entry_sequence,2,sequence,occurred_at,'assistant',NULL,answer
          FROM answers
      ), ordered AS (
        SELECT kind,sequence,role,message_kind,content,occurred_at,
          row_number() OVER (ORDER BY entry_time,entry_sequence,part,sequence) AS ordinal
        FROM visible
      )
      INSERT INTO agent_fork_messages(conversation_id,owner_id,ordinal,role,message_kind,content,created_at)
      SELECT #{destination},#{owner},#{inheritedCount} + ordinal,role,message_kind,content,occurred_at
      FROM ordered WHERE ordinal<=(
        SELECT ordinal FROM ordered WHERE kind=#{anchorKind} AND sequence=#{cutoff}
      )
      """)
  int copyVisible(
      String owner,
      String source,
      String destination,
      long cutoff,
      String anchorKind,
      int inheritedCount);
}
