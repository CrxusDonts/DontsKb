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
public interface ConversationMapper extends ConversationForkStatements {
  /** 按真实账号归属汇总任务与待确认提案的会话公开投影查询。 */
  String CONVERSATION_SELECT =
      """
      SELECT c.id,c.title,c.sequence,c.created_at,c.updated_at,c.approval_mode,c.reasoning_effort,
        COALESCE((SELECT jsonb_agg(a.item ORDER BY a.priority,a.created_at,a.id) FROM (
          SELECT jsonb_build_object('kind','task','taskId',t.id,'proposalId',NULL,
            'title',left(t.goal,160),'status',t.status) AS item,
            CASE t.status WHEN 'running' THEN 0 WHEN 'stopping' THEN 1 ELSE 2 END AS priority,
            t.created_at,t.id
          FROM agent_tasks t WHERE t.conversation_id=c.id AND t.owner_id=c.owner_id
            AND t.superseded_by_task_id IS NULL
            AND t.status IN ('queued','running','stopping')
          UNION ALL
          SELECT jsonb_build_object('kind','approval','taskId',t.id,'proposalId',p.id,
            'title',p.summary,'status',p.status),3,p.created_at,p.id
          FROM agent_proposals p JOIN agent_tasks t ON t.id=p.task_id AND t.owner_id=p.owner_id
          WHERE t.conversation_id=c.id AND p.owner_id=c.owner_id
            AND t.superseded_by_task_id IS NULL
            AND p.status='pending' AND p.goal_revision=t.goal_revision AND p.expires_at>now()
            AND t.status='waiting_confirmation'
        ) a),'[]'::jsonb)::text AS attention_json FROM agent_conversations c
      """;

  /** 会话消息表标准投影列（左联会话压缩表以填充 compactionMeta）。 */
  String MESSAGE_SELECT =
      "SELECT"
          + " m.id,m.conversation_id,m.owner_id,m.operation_id,m.role,m.kind,m.content,m.action,"
          + "m.target_task_id,m.target_goal_revision,m.linked_task_id,m.references_json::text"
          + " AS references_json,m.sent_references::text AS sent_references_json,"
          + "m.request_fingerprint,m.created_at,"
          + "c.compacted_turns,c.source_chars,c.summary_chars,c.instruction AS compaction_instruction"
          + " FROM agent_conversation_messages m"
          + " LEFT JOIN agent_conversation_compactions c ON c.message_id=m.id AND c.owner_id=m.owner_id ";

  /** 会话工作引用索引表标准投影列。 */
  String REFERENCE_SELECT =
      "SELECT id,owner_id,conversation_id,ref_type,object_key,source_task_id,goal_revision,"
          + "version_label,title,status,ref_json::text AS ref_json,touched_at,short_handle "
          + "FROM agent_conversation_references ";

  @Insert(
      "INSERT INTO agent_conversations(id,owner_id,operation_id,title,initial_model_selection,approval_mode,initial_approval_mode,reasoning_effort,initial_reasoning_effort)"
          + " VALUES(#{id},#{owner},#{operation},'新对话',CAST(#{selection} AS jsonb),#{approvalMode},#{initialApprovalMode},#{reasoningEffort},#{initialReasoningEffort}) ON CONFLICT"
          + " (owner_id,operation_id) DO NOTHING")
  int createConversationWithSelection(
      String id,
      String owner,
      String operation,
      String selection,
      String approvalMode,
      String initialApprovalMode,
      String reasoningEffort,
      String initialReasoningEffort);

  @Select(
      "SELECT initial_model_selection::text FROM agent_conversations WHERE owner_id=#{owner} AND"
          + " id=#{id}")
  String initialModelSelection(String owner, String id);

  @Select(
      "SELECT initial_approval_mode FROM agent_conversations WHERE owner_id=#{owner} AND id=#{id}")
  String initialApprovalMode(String owner, String id);

  @Select("SELECT approval_mode FROM agent_conversations WHERE owner_id=#{owner} AND id=#{id}")
  String approvalMode(String owner, String id);

  @Update(
      "UPDATE agent_conversations SET approval_mode=#{mode}, updated_at=clock_timestamp() WHERE owner_id=#{owner} AND id=#{id}")
  int updateApprovalMode(String owner, String id, String mode);

  @Select(
      "SELECT initial_reasoning_effort FROM agent_conversations WHERE owner_id=#{owner} AND id=#{id}")
  String initialReasoningEffort(String owner, String id);

  @Select("SELECT reasoning_effort FROM agent_conversations WHERE owner_id=#{owner} AND id=#{id}")
  String reasoningEffort(String owner, String id);

  @Update(
      "UPDATE agent_conversations SET reasoning_effort=#{effort}, updated_at=clock_timestamp() WHERE owner_id=#{owner} AND id=#{id}")
  int updateReasoningEffort(String owner, String id, String effort);

  @Select(
      CONVERSATION_SELECT
          + "WHERE c.owner_id=#{owner} AND c.operation_id=#{operation} AND c.fork_origin IS NULL")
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

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select("SELECT title FROM agent_conversations WHERE owner_id=#{owner} AND id=#{id} FOR UPDATE")
  String lockConversationTitle(String owner, String id);

  @Update(
      """
      UPDATE agent_conversations
      SET title=#{title}, title_manually_set=true,
          updated_at=CASE WHEN title_manually_set AND title=#{title} THEN updated_at ELSE clock_timestamp() END
      WHERE owner_id=#{owner} AND id=#{conversation}
      """)
  int renameConversation(String owner, String conversation, String title);

  @Select(
      """
      SELECT EXISTS (
        SELECT 1
        FROM agent_conversations c
        WHERE c.owner_id = #{ownerId}
          AND c.id = #{conversationId}
          AND c.fork_origin IS NULL
          AND NOT c.title_manually_set
          AND c.auto_titled_task_id IS NULL
          AND (
            SELECT COUNT(*)
            FROM agent_tasks t
            WHERE t.owner_id = c.owner_id
              AND t.conversation_id = c.id
              AND t.superseded_by_task_id IS NULL
              AND t.status = 'completed'
          ) <= 1
      )
      """)
  boolean isEligibleForAutoTitle(
      @Param("ownerId") String ownerId, @Param("conversationId") String conversationId);

  @Update(
      """
      UPDATE agent_conversations
      SET title = #{title},
          auto_titled_task_id = #{taskId},
          updated_at = clock_timestamp()
      WHERE id = #{conversationId}
        AND owner_id = #{ownerId}
        AND fork_origin IS NULL
        AND NOT title_manually_set
        AND auto_titled_task_id IS NULL
        AND EXISTS (
          SELECT 1
          FROM agent_tasks t
          WHERE t.id = #{taskId}
            AND t.owner_id = #{ownerId}
            AND t.conversation_id = #{conversationId}
            AND t.superseded_by_task_id IS NULL
        )
      """)
  int updateAutoTitle(
      @Param("ownerId") String ownerId,
      @Param("conversationId") String conversationId,
      @Param("taskId") String taskId,
      @Param("title") String title);

  @Update(
      """
      UPDATE agent_conversations
      SET title = left(#{title}, 80),
          auto_titled_task_id = NULL,
          updated_at = clock_timestamp()
      WHERE owner_id = #{ownerId}
        AND id = #{conversationId}
        AND fork_origin IS NULL
        AND NOT title_manually_set
      """)
  int resetPlaceholderTitle(
      @Param("ownerId") String ownerId,
      @Param("conversationId") String conversationId,
      @Param("title") String title);

  @Select(
      """
      SELECT EXISTS (
        SELECT 1
        FROM agent_tasks target
        JOIN agent_conversation_messages m
          ON m.owner_id = target.owner_id
         AND m.conversation_id = target.conversation_id
        WHERE target.owner_id = #{ownerId}
          AND target.conversation_id = #{conversationId}
          AND target.id = #{taskId}
          AND m.linked_task_id IS NULL
          AND (target.trigger_message_id IS NULL OR m.id <> target.trigger_message_id)
          AND NOT EXISTS (
            SELECT 1
            FROM agent_tasks st
            WHERE st.owner_id = m.owner_id
              AND st.conversation_id = m.conversation_id
              AND st.superseded_by_task_id IS NOT NULL
              AND (st.trigger_message_id = m.id OR st.id = m.linked_task_id)
          )
          AND (
            m.created_at > target.created_at
            OR (
              m.created_at = target.created_at
              AND COALESCE(
                (SELECT MIN(e.sequence) FROM agent_events e
                  WHERE e.conversation_id = m.conversation_id AND e.kind = 'message'
                    AND e.payload#>>'{message,id}' = m.id),
                0
              ) > COALESCE(
                (SELECT MIN(e.sequence) FROM agent_events e
                  WHERE e.conversation_id = target.conversation_id AND e.task_id = target.id),
                0
              )
            )
          )
      )
      """)
  boolean hasStandaloneMessageAfterTask(
      @Param("ownerId") String ownerId,
      @Param("conversationId") String conversationId,
      @Param("taskId") String taskId);

  @Update(
      """
      UPDATE agent_conversations
      SET title=CASE WHEN sequence=0 AND NOT title_manually_set THEN left(#{title},80) ELSE title END,
          updated_at=GREATEST(updated_at,now())
      WHERE id=#{conversation}
      """)
  void updateTitle(String conversation, String title);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      "UPDATE agent_conversations SET sequence=sequence+1,updated_at=GREATEST(updated_at,now()) WHERE id=#{conversation}"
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
          + "WHERE m.owner_id=#{owner} AND m.conversation_id=#{conversation} AND"
          + " m.operation_id=#{operation}")
  ConversationMessageRow findMessageByOperation(
      String owner, String conversation, String operation);

  @Select(
      MESSAGE_SELECT
          + "WHERE m.owner_id=#{owner} AND m.conversation_id=#{conversation} AND m.id=#{id}")
  ConversationMessageRow findMessageById(String owner, String conversation, String id);

  @Select(
      MESSAGE_SELECT
          + "WHERE m.owner_id=#{owner} AND m.conversation_id=#{conversation}"
          + " AND NOT EXISTS ("
          + "   SELECT 1 FROM agent_tasks st"
          + "   WHERE st.owner_id=m.owner_id AND st.conversation_id=m.conversation_id"
          + "     AND st.superseded_by_task_id IS NOT NULL"
          + "     AND (st.trigger_message_id=m.id OR st.id=m.linked_task_id)"
          + " )"
          + " ORDER BY m.created_at ASC,m.id ASC LIMIT 500")
  List<ConversationMessageRow> listMessages(String owner, String conversation);

  @Insert(
      "INSERT INTO agent_conversation_messages("
          + "id,conversation_id,owner_id,operation_id,role,kind,content,action,"
          + "target_task_id,target_goal_revision,linked_task_id,references_json,sent_references,"
          + "request_fingerprint)"
          + " VALUES("
          + "#{id},#{conversationId},#{ownerId},#{operationId},#{role},#{kind},#{content},#{action},#{targetTaskId},#{targetGoalRevision},#{linkedTaskId},CAST(#{referencesJson}"
          + " AS jsonb),CAST(#{sentReferencesJson} AS jsonb),#{requestFingerprint})")
  void insertMessage(ConversationMessageRow row);

  @Update(
      "UPDATE agent_conversation_messages SET linked_task_id=#{taskId} "
          + "WHERE owner_id=#{owner} AND conversation_id=#{conversation} AND id=#{messageId} "
          + "AND (linked_task_id IS NULL OR linked_task_id=#{taskId})")
  int linkMessageTask(String owner, String conversation, String messageId, String taskId);

  @Insert(
      "INSERT INTO agent_conversation_references("
          + "id,owner_id,conversation_id,ref_type,object_key,source_task_id,goal_revision,version_label,title,status,ref_json,touched_at,short_handle)"
          + " VALUES("
          + "#{id},#{ownerId},#{conversationId},#{refType},#{objectKey},#{sourceTaskId},#{goalRevision},#{versionLabel},#{title},#{status},CAST(#{refJson}"
          + " AS jsonb),COALESCE(#{touchedAt},clock_timestamp()),#{shortHandle}) ON CONFLICT"
          + " (owner_id,conversation_id,ref_type,object_key) DO UPDATE SET "
          + "source_task_id=COALESCE(EXCLUDED.source_task_id,agent_conversation_references.source_task_id),"
          + "goal_revision=GREATEST(agent_conversation_references.goal_revision,EXCLUDED.goal_revision),"
          + "version_label=COALESCE(EXCLUDED.version_label,agent_conversation_references.version_label),"
          + "title=EXCLUDED.title,"
          + "status=COALESCE(EXCLUDED.status,agent_conversation_references.status),"
          + "ref_json=EXCLUDED.ref_json,touched_at=clock_timestamp(),"
          + "short_handle=COALESCE(agent_conversation_references.short_handle,EXCLUDED.short_handle)")
  void upsertReference(ConversationReferenceRow row);

  /**
   * 仅在同会话同类型对象键不存在时插入引用索引（用于冻结材料索引，保持幂等且不覆盖已有句柄）。
   *
   * @param row 待写入的会话工作对象引用行
   */
  @Insert(
      "INSERT INTO agent_conversation_references("
          + "id,owner_id,conversation_id,ref_type,object_key,source_task_id,goal_revision,version_label,title,status,ref_json,touched_at,short_handle)"
          + " VALUES("
          + "#{id},#{ownerId},#{conversationId},#{refType},#{objectKey},#{sourceTaskId},#{goalRevision},#{versionLabel},#{title},#{status},CAST(#{refJson}"
          + " AS jsonb),COALESCE(#{touchedAt},clock_timestamp()),#{shortHandle}) ON CONFLICT"
          + " (owner_id,conversation_id,ref_type,object_key) DO NOTHING")
  void insertReferenceIfAbsent(ConversationReferenceRow row);

  /**
   * 写入或刷新工作区产物版本引用索引，冲突时仅更新标题、角色状态、引用 JSON 与产物更新时间并保留既有短句柄。
   *
   * @param row 待写入的工作区产物引用行
   */
  @Insert(
      "INSERT INTO agent_conversation_references("
          + "id,owner_id,conversation_id,ref_type,object_key,source_task_id,goal_revision,version_label,title,status,ref_json,touched_at,short_handle)"
          + " VALUES("
          + "#{id},#{ownerId},#{conversationId},#{refType},#{objectKey},#{sourceTaskId},#{goalRevision},#{versionLabel},#{title},#{status},CAST(#{refJson}"
          + " AS jsonb),COALESCE(#{touchedAt},clock_timestamp()),#{shortHandle}) ON CONFLICT"
          + " (owner_id,conversation_id,ref_type,object_key) DO UPDATE SET "
          + "title=EXCLUDED.title,status=EXCLUDED.status,ref_json=EXCLUDED.ref_json,"
          + "touched_at=EXCLUDED.touched_at,"
          + "short_handle=COALESCE(agent_conversation_references.short_handle,EXCLUDED.short_handle)")
  void upsertOutputReference(ConversationReferenceRow row);

  /**
   * 获取同会话同引用类型短句柄分配的事务级咨询锁，串行化单调序号生成。
   *
   * @param owner 可信账号标识
   * @param conversation 所属会话标识
   * @param refType 工作对象类型编码
   * @return 固定返回 1 表示咨询锁已获取
   */
  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      """
      WITH locked AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(
          hashtext('agent.ref.handle:' || #{owner} || ':' || #{conversation}),
          hashtext(#{refType})
        )
      )
      SELECT 1 FROM locked
      """)
  int lockReferenceHandleScope(
      @Param("owner") String owner,
      @Param("conversation") String conversation,
      @Param("refType") String refType);

  /**
   * 查询同会话同类型下符合前缀规则的最大短句柄数字序号；不存在时返回 0。
   *
   * @param owner 可信账号标识
   * @param conversation 所属会话标识
   * @param refType 工作对象类型编码
   * @param handlePattern 正则匹配模式（如 {@code ^m[0-9]+$}）
   * @return 当前最大正整数序号，无记录时返回 0
   */
  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      "SELECT COALESCE(MAX(substring(short_handle FROM 2)::integer), 0) "
          + "FROM agent_conversation_references "
          + "WHERE owner_id=#{owner} AND conversation_id=#{conversation} "
          + "AND ref_type=#{refType} AND short_handle ~ #{handlePattern}")
  int maxReferenceHandleNumber(
      @Param("owner") String owner,
      @Param("conversation") String conversation,
      @Param("refType") String refType,
      @Param("handlePattern") String handlePattern);

  @Select(
      REFERENCE_SELECT
          + "WHERE owner_id=#{owner} AND conversation_id=#{conversation}"
          + " AND (source_task_id IS NULL OR NOT EXISTS ("
          + "   SELECT 1 FROM agent_tasks st"
          + "   WHERE st.id=agent_conversation_references.source_task_id"
          + "     AND st.owner_id=agent_conversation_references.owner_id"
          + "     AND st.superseded_by_task_id IS NOT NULL"
          + " ))"
          + " AND (#{refType}::text IS NULL OR ref_type=#{refType})"
          + " AND (#{query}::text IS NULL OR title ILIKE '%' || #{query} || '%'"
          + "   OR object_key ILIKE '%' || #{query} || '%')"
          + " ORDER BY touched_at DESC,id ASC LIMIT #{limit}")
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

  @Select(
      REFERENCE_SELECT
          + "WHERE owner_id=#{owner} AND conversation_id=#{conversation} AND short_handle=#{handle}")
  ConversationReferenceRow findReferenceByHandle(
      @Param("owner") String owner,
      @Param("conversation") String conversation,
      @Param("handle") String handle);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      "SELECT short_handle FROM agent_conversation_references "
          + "WHERE owner_id=#{owner} AND conversation_id=#{conversation} "
          + "AND ref_type=#{refType} AND object_key=#{objectKey}")
  String findReferenceHandle(
      @Param("owner") String owner,
      @Param("conversation") String conversation,
      @Param("refType") String refType,
      @Param("objectKey") String objectKey);

  @Select(
      REFERENCE_SELECT
          + "WHERE owner_id=#{owner} AND conversation_id=#{conversation} AND ref_type='material' "
          + "AND ref_json->>'materialId'=#{materialId} ORDER BY touched_at DESC, id ASC LIMIT 1")
  ConversationReferenceRow findReferenceByMaterialId(
      @Param("owner") String owner,
      @Param("conversation") String conversation,
      @Param("materialId") String materialId);

  @Select(
      "SELECT short_handle AS handle, ref_json->>'materialId' AS material_id "
          + "FROM agent_conversation_references "
          + "WHERE owner_id=#{owner} AND conversation_id=#{conversation} AND ref_type='material' "
          + "AND short_handle IS NOT NULL AND ref_json->>'materialId' IS NOT NULL "
          + "AND (source_task_id IS NULL OR NOT EXISTS ("
          + "  SELECT 1 FROM agent_tasks st "
          + "  WHERE st.id=agent_conversation_references.source_task_id "
          + "    AND st.owner_id=agent_conversation_references.owner_id "
          + "    AND st.superseded_by_task_id IS NOT NULL"
          + ")) "
          + "ORDER BY touched_at ASC, id ASC")
  List<MaterialHandleRow> listMaterialHandles(
      @Param("owner") String owner, @Param("conversation") String conversation);

  /** 在同一分配锁下批量查找同修订的搜索候选。 */
  @Select(
      "<script>"
          + REFERENCE_SELECT
          + "WHERE owner_id=#{owner} AND conversation_id=#{conversation} AND ref_type=#{type} AND object_key IN "
          + "<foreach collection='keys' item='key' open='(' close=')' separator=','>#{key}</foreach></script>")
  List<ConversationReferenceRow> matchSearchReferences(
      @Param("owner") String owner,
      @Param("conversation") String conversation,
      @Param("type") String type,
      @Param("keys") List<String> keys);

  /** 只写入新的定位信息，不修改阅读记录。 */
  @Insert(
      """
      <script>
      INSERT INTO agent_conversation_references
        (id,owner_id,conversation_id,ref_type,object_key,source_task_id,goal_revision,title,ref_json,touched_at,short_handle)
      VALUES
      <foreach collection="rows" item="r" separator=",">
        (#{r.id},#{r.ownerId},#{r.conversationId},#{r.refType},#{r.objectKey},#{r.sourceTaskId},
         #{r.goalRevision},#{r.title},CAST(#{r.refJson} AS jsonb),clock_timestamp(),#{r.shortHandle})
      </foreach>
      </script>
      """)
  void insertSearchReferences(@Param("rows") List<ConversationReferenceRow> rows);
}
