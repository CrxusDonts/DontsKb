package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.MemorySettings;
import com.donts.backend.agent.application.memory.dto.PersonalMemory;
import com.donts.backend.agent.application.memory.dto.PreferenceCandidate;
import com.donts.backend.agent.application.task.dto.RunLease;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface PersonalMemoryMapper {
  @Select(
      "SELECT id,content,source_conversation_id,revision,created_at,updated_at,revoked_at,source_task_id,scope FROM agent_memories WHERE owner_id=#{owner} AND status='active' AND revoked_at IS NULL ORDER BY updated_at DESC,id LIMIT 500")
  List<PersonalMemory> list(String owner);

  @Select(
      "SELECT id,revision,preference_topic AS topic,scope,content FROM agent_memories WHERE owner_id=#{owner} AND status='active' AND revoked_at IS NULL ORDER BY updated_at DESC,id LIMIT 500")
  List<PreferenceCandidate> listCandidates(String owner);

  @Select(
      "SELECT id,revision,preference_topic AS topic,scope,content,updated_at FROM agent_memories WHERE owner_id=#{owner} AND status='active' AND revoked_at IS NULL ORDER BY updated_at DESC,id LIMIT 500")
  List<PersonalMemoryCandidateRow> listCandidateRows(String owner);

  /** 按标识集合批量读取生效个人记忆摘要（含 {@code preference_key}），供写时语义去重判断使用。 */
  @Select(
      """
      <script>
      SELECT id,revision,preference_key,preference_topic AS topic,scope,content
      FROM agent_memories
      WHERE owner_id=#{owner} AND status='active' AND revoked_at IS NULL
        AND id IN
        <foreach collection="ids" item="id" open="(" separator="," close=")">
          #{id}
        </foreach>
      </script>
      """)
  List<ActiveMemoryMatchRow> activeMatchesByIds(
      @Param("owner") String owner, @Param("ids") List<String> ids);

  @Select(
      "SELECT count(*) FROM agent_memories WHERE owner_id=#{owner} AND status='active' AND revoked_at IS NULL")
  int countActive(String owner);

  @Select(
      "SELECT id,content,source_conversation_id,revision,created_at,updated_at,revoked_at,source_task_id,scope FROM agent_memories WHERE owner_id=#{owner} AND id=#{id} AND status<>'pending'")
  PersonalMemory get(String owner, String id);

  @Update(
      "UPDATE agent_memories SET content=#{content},evidence_at=NULL,revision=revision+1,updated_at=clock_timestamp() WHERE owner_id=#{owner} AND id=#{id} AND revision=#{revision} AND status='active' AND revoked_at IS NULL")
  int update(String owner, String id, long revision, String content);

  @Update(
      "UPDATE agent_memories SET status='revoked',content='',evidence_at=#{evidenceAt},preference_topic=NULL,scope=NULL,source_task_id=NULL,source_message_id=NULL,assertion_hash=NULL,quote_start=NULL,quote_length=NULL,revoked_at=clock_timestamp(),revision=revision+1,updated_at=clock_timestamp() WHERE owner_id=#{owner} AND id=#{id} AND revision=#{revision} AND status='active' AND revoked_at IS NULL")
  int revoke(String owner, String id, long revision, Instant evidenceAt);

  @Select(
      "SELECT receipt::text FROM agent_idempotency_operations WHERE owner_id=#{owner} AND scope='memory' AND scope_key='' AND operation_id=#{operation} AND fingerprint=#{fingerprint}")
  String result(String owner, String operation, String fingerprint);

  @Select(
      "SELECT count(*) FROM agent_idempotency_operations WHERE owner_id=#{owner} AND scope='memory' AND scope_key='' AND operation_id=#{operation}")
  int used(String owner, String operation);

  @Insert(
      "INSERT INTO agent_idempotency_operations(owner_id,scope,scope_key,operation_id,fingerprint,receipt) VALUES(#{owner},'memory','',#{operation},#{fingerprint},CAST(#{result} AS jsonb))")
  void record(String owner, String operation, String fingerprint, String result);

  @Select(
      "SELECT COALESCE((value->>'enabled')::boolean,true) AS enabled,revision FROM agent_account_settings WHERE owner_id=#{owner} AND setting_type='memory'")
  MemorySettings settings(String owner);

  @Insert(
      "INSERT INTO agent_account_settings(owner_id,setting_type,value,revision) VALUES(#{owner},'memory','{\"enabled\":true,\"evidenceAfter\":null,\"evidenceMessageId\":null}'::jsonb,1) ON CONFLICT(owner_id,setting_type) DO NOTHING")
  void initialize(String owner);

  @Update(
      "UPDATE agent_account_settings SET value=jsonb_set(value,'{enabled}',to_jsonb(CAST(#{enabled} AS boolean)),true),revision=revision+1,updated_at=clock_timestamp() WHERE owner_id=#{owner} AND setting_type='memory' AND revision=#{revision}")
  int updateSettings(String owner, long revision, boolean enabled);

  @Update(
      "UPDATE agent_idempotency_operations SET receipt=CAST(#{result} AS jsonb) WHERE owner_id=#{owner} AND scope='memory' AND scope_key='' AND receipt->>'id'=#{id}")
  void redact(String owner, String id, String result);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      """
      SELECT message.id,message.content, message.created_at,
             (t.parent_task_id IS NULL AND t.rework_of_task_id IS NULL) AS independent,
             t.owner_id,t.conversation_id,t.id AS task_id,
             (message.request_fingerprint IS NOT NULL AND t.schedule_id IS NULL) AS user_authored
      FROM agent_tasks t
      JOIN agent_runs r ON r.task_id=t.id
      LEFT JOIN LATERAL (
        SELECT m.id,m.content,m.created_at,m.action,m.request_fingerprint
        FROM agent_conversation_messages m
        WHERE m.owner_id=t.owner_id AND m.conversation_id=t.conversation_id
          AND m.role='user' AND m.kind='user_input'
          AND ((t.goal_revision=1 AND m.id=t.trigger_message_id AND m.action='new_task')
            OR (m.linked_task_id=t.id AND m.target_task_id=t.id
                AND m.target_goal_revision=t.goal_revision-1 AND m.action='steer'
                AND m.content=t.goal)
            OR (m.linked_task_id=t.id AND m.target_task_id=t.id
                AND m.target_goal_revision=t.goal_revision AND m.action='resume'
                AND EXISTS (SELECT 1 FROM agent_task_actions a
                    WHERE a.task_id=t.id AND a.operation_id=m.operation_id
                      AND a.kind='resume' AND a.base_revision=t.goal_revision)))
        ORDER BY m.created_at DESC,m.id DESC LIMIT 1
      ) message ON true
      WHERE t.id=#{lease.taskId} AND t.owner_id=#{lease.ownerId}
        AND t.conversation_id=#{lease.conversationId} AND t.session_digest=#{lease.sessionDigest}
        AND t.goal_revision=#{lease.goalRevision} AND r.goal_revision=#{lease.goalRevision}
        AND r.id=#{lease.runId} AND t.fence=#{lease.fencing} AND r.fencing=#{lease.fencing}
        AND t.status='running' AND r.status='running' AND r.lease_until>clock_timestamp()
      FOR UPDATE OF t,r
      """)
  MemoryEvidenceSource lockActiveSource(@Param("lease") RunLease lease);

  @Select(
      """
      SELECT id,content,source_conversation_id,revision,created_at,updated_at,revoked_at,source_task_id,scope
      FROM agent_memories
      WHERE owner_id=#{owner} AND preference_key=#{key} AND status='active' AND revoked_at IS NULL
      """)
  PersonalMemory activePreference(String owner, String key);

  @Select(
      """
      SELECT max(coalesce(evidence_at,updated_at)) FROM agent_memories
      WHERE owner_id=#{owner} AND preference_key=#{key} AND status<>'pending'
      """)
  Instant lastPreferenceChange(String owner, String key);

  @Select(
      "SELECT coalesce(evidence_at,updated_at) FROM agent_memories WHERE owner_id=#{owner} AND id=#{id} AND status<>'pending'")
  Instant evidenceAt(String owner, String id);

  @Select(
      """
      SELECT EXISTS(SELECT 1 FROM agent_memories WHERE owner_id=#{owner} AND status='active' AND revoked_at IS NULL
        AND scope IS NOT DISTINCT FROM CAST(#{scope} AS varchar)
        AND rtrim(btrim(content),'。！!；;.')=#{content})
      """)
  boolean hasSameQuote(String owner, String scope, String content);

  @Delete(
      "DELETE FROM agent_memories WHERE owner_id=#{owner} AND status='pending' AND preference_key=#{key} AND source_task_id=#{task}")
  void clearTaskEvidence(String owner, String key, String task);

  @Select(
      "SELECT preference_topic FROM agent_memories WHERE owner_id=#{owner} AND id=#{id} AND status<>'pending'")
  String preferenceTopic(String owner, String id);

  @Insert(
      """
      INSERT INTO agent_memories(id,owner_id,status,content,source_conversation_id,source_task_id,preference_key,preference_topic,scope,evidence_at)
      VALUES(#{id},#{source.ownerId},'active',#{content},#{source.conversationId},#{source.taskId},#{key},#{topic},#{scope},#{source.createdAt})
      """)
  void insertPreference(
      MemoryEvidenceSource source,
      String id,
      String content,
      String key,
      String topic,
      String scope);

  @Update(
      """
      UPDATE agent_memories
      SET content=#{content},evidence_at=#{source.createdAt},source_conversation_id=#{source.conversationId},source_task_id=#{source.taskId},
          preference_key=#{key},preference_topic=#{topic},scope=#{scope},revision=revision+1,updated_at=clock_timestamp()
      WHERE owner_id=#{source.ownerId} AND id=#{id} AND revision=#{revision} AND status='active' AND revoked_at IS NULL
      """)
  int updatePreference(
      MemoryEvidenceSource source,
      String id,
      long revision,
      String content,
      String key,
      String topic,
      String scope);

  @Select(
      "SELECT (value->>'evidenceAfter')::timestamptz AS evidence_after,value->>'evidenceMessageId' AS evidence_message_id FROM agent_account_settings WHERE owner_id=#{owner} AND setting_type='memory'")
  MemoryEvidenceWatermark evidenceWatermark(String owner);

  @Update(
      """
      UPDATE agent_account_settings
      SET value=value || jsonb_build_object(
            'evidenceAfter', coalesce(CAST(#{after} AS timestamptz), clock_timestamp()),
            'evidenceMessageId', CAST(#{message} AS text)),
          updated_at=clock_timestamp()
      WHERE owner_id=#{owner} AND setting_type='memory'
      """)
  void invalidateEvidence(String owner, String message, Instant after);

  @Delete(
      "DELETE FROM agent_memories WHERE owner_id=#{owner} AND status='pending' AND coalesce(evidence_at,created_at) <= coalesce(#{after},clock_timestamp())")
  void clearEvidence(String owner, Instant after);

  @Delete(
      "DELETE FROM agent_memories WHERE owner_id=#{owner} AND status='pending' AND preference_key=#{key}")
  void clearPreferenceEvidence(String owner, String key);

  @Delete(
      """
      DELETE FROM agent_memories
      WHERE owner_id=#{owner} AND status='pending'
        AND coalesce(evidence_at,created_at)<clock_timestamp()-interval '90 days'
      """)
  void pruneEvidence(String owner);

  @Select("SELECT count(*) FROM agent_memories WHERE owner_id=#{owner} AND status='pending'")
  int evidenceCount(String owner);

  @Select(
      """
      SELECT source_task_id AS task_id,assertion_hash,coalesce(evidence_at,created_at) AS observed_at
      FROM agent_memories
      WHERE owner_id=#{owner} AND status='pending' AND preference_key=#{key}
      """)
  PendingPreference pendingPreference(String owner, String key);

  @Insert(
      """
      INSERT INTO agent_memories(
          id,owner_id,status,content,source_conversation_id,source_task_id,
          preference_key,preference_topic,scope,evidence_at,created_at,updated_at,
          assertion_hash,source_message_id,quote_start,quote_length)
      VALUES(
          gen_random_uuid()::text,#{source.ownerId},'pending',COALESCE(#{assertion},''),
          #{source.conversationId},#{source.taskId},
          #{key},#{topic},#{scope},#{source.createdAt},#{source.createdAt},#{source.createdAt},
          #{assertionHash},#{source.id},
          CASE WHEN NULLIF(CAST(#{quote} AS text), '') IS NOT NULL
                AND strpos(coalesce(CAST(#{source.content} AS text), ''), CAST(#{quote} AS text)) > 0
               THEN strpos(coalesce(CAST(#{source.content} AS text), ''), CAST(#{quote} AS text))
               ELSE NULL END,
          CASE WHEN NULLIF(CAST(#{quote} AS text), '') IS NOT NULL
                AND strpos(coalesce(CAST(#{source.content} AS text), ''), CAST(#{quote} AS text)) > 0
               THEN char_length(CAST(#{quote} AS text))
               ELSE NULL END)
      ON CONFLICT(owner_id,preference_key) WHERE status='pending' DO UPDATE
        SET assertion_hash=excluded.assertion_hash,
            source_conversation_id=excluded.source_conversation_id,
            source_task_id=excluded.source_task_id,
            evidence_at=excluded.evidence_at,
            updated_at=excluded.updated_at,
            source_message_id=excluded.source_message_id,
            preference_topic=excluded.preference_topic,
            scope=excluded.scope,
            content=excluded.content,
            quote_start=excluded.quote_start,
            quote_length=excluded.quote_length
        WHERE excluded.evidence_at >= coalesce(agent_memories.evidence_at, agent_memories.created_at)
      """)
  void recordEvidence(
      MemoryEvidenceSource source,
      String key,
      String assertionHash,
      String topic,
      String scope,
      String assertion,
      String quote);
}
