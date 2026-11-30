package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.MemorySettings;
import com.donts.backend.agent.application.memory.dto.PersonalMemory;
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
      "SELECT id,content,source_conversation_id,revision,created_at,updated_at,revoked_at,source_task_id,scope FROM agent_memories WHERE owner_id=#{owner} AND revoked_at IS NULL ORDER BY updated_at,id LIMIT 51")
  List<PersonalMemory> list(String owner);

  @Select(
      "SELECT id,content,source_conversation_id,revision,created_at,updated_at,revoked_at,source_task_id,scope FROM agent_memories WHERE owner_id=#{owner} AND id=#{id}")
  PersonalMemory get(String owner, String id);

  @Update(
      "UPDATE agent_memories SET content=#{content},revision=revision+1,updated_at=clock_timestamp() WHERE owner_id=#{owner} AND id=#{id} AND revision=#{revision} AND revoked_at IS NULL")
  int update(String owner, String id, long revision, String content);

  @Update(
      "UPDATE agent_memories SET content='',preference_topic=NULL,scope=NULL,source_task_id=NULL,revoked_at=clock_timestamp(),revision=revision+1,updated_at=clock_timestamp() WHERE owner_id=#{owner} AND id=#{id} AND revision=#{revision} AND revoked_at IS NULL")
  int revoke(String owner, String id, long revision);

  @Select(
      "SELECT result::text FROM agent_memory_operations WHERE owner_id=#{owner} AND operation_id=#{operation} AND fingerprint=#{fingerprint}")
  String result(String owner, String operation, String fingerprint);

  @Select(
      "SELECT count(*) FROM agent_memory_operations WHERE owner_id=#{owner} AND operation_id=#{operation}")
  int used(String owner, String operation);

  @Insert(
      "INSERT INTO agent_memory_operations(owner_id,operation_id,fingerprint,result) VALUES(#{owner},#{operation},#{fingerprint},CAST(#{result} AS jsonb))")
  void record(String owner, String operation, String fingerprint, String result);

  @Select("SELECT enabled,revision FROM agent_memory_settings WHERE owner_id=#{owner}")
  MemorySettings settings(String owner);

  @Insert("INSERT INTO agent_memory_settings(owner_id) VALUES(#{owner}) ON CONFLICT DO NOTHING")
  void initialize(String owner);

  @Update(
      "UPDATE agent_memory_settings SET enabled=#{enabled},revision=revision+1,updated_at=clock_timestamp() WHERE owner_id=#{owner} AND revision=#{revision}")
  int updateSettings(String owner, long revision, boolean enabled);

  @Update(
      "UPDATE agent_memory_operations SET result=CAST(#{result} AS jsonb) WHERE owner_id=#{owner} AND result->>'id'=#{id}")
  void redact(String owner, String id, String result);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      """
      SELECT message.id,message.content, message.created_at,
             (t.parent_task_id IS NULL AND t.rework_of_task_id IS NULL) AS independent,
             CASE WHEN message.action='resume' AND message.content='继续执行' THEN t.goal END AS resumed_goal
      FROM agent_tasks t
      JOIN agent_runs r ON r.task_id=t.id
      LEFT JOIN LATERAL (
        SELECT m.id,m.content,m.created_at,m.action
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
      WHERE owner_id=#{owner} AND preference_key=#{key} AND revoked_at IS NULL
      """)
  PersonalMemory activePreference(String owner, String key);

  @Select(
      """
      SELECT updated_at FROM agent_memories
      WHERE owner_id=#{owner} AND preference_key=#{key}
      ORDER BY updated_at DESC LIMIT 1
      """)
  Instant lastPreferenceChange(String owner, String key);

  @Select("SELECT preference_topic FROM agent_memories WHERE owner_id=#{owner} AND id=#{id}")
  String preferenceTopic(String owner, String id);

  @Insert(
      """
      INSERT INTO agent_memories(id,owner_id,content,source_conversation_id,source_task_id,preference_key,preference_topic,scope)
      VALUES(#{id},#{lease.ownerId},#{content},#{lease.conversationId},#{lease.taskId},#{key},#{topic},#{scope})
      """)
  void insertPreference(
      RunLease lease, String id, String content, String key, String topic, String scope);

  @Update(
      """
      UPDATE agent_memories
      SET content=#{content},source_conversation_id=#{lease.conversationId},source_task_id=#{lease.taskId},
          preference_key=#{key},preference_topic=#{topic},scope=#{scope},revision=revision+1,updated_at=clock_timestamp()
      WHERE owner_id=#{lease.ownerId} AND id=#{id} AND revision=#{revision} AND revoked_at IS NULL
      """)
  int updatePreference(
      RunLease lease,
      String id,
      long revision,
      String content,
      String key,
      String topic,
      String scope);

  @Select(
      "SELECT evidence_after,evidence_message_id FROM agent_memory_settings WHERE owner_id=#{owner}")
  MemoryEvidenceWatermark evidenceWatermark(String owner);

  @Update(
      "UPDATE agent_memory_settings SET evidence_after=clock_timestamp(),evidence_message_id=#{message} WHERE owner_id=#{owner}")
  void invalidateEvidence(String owner, String message);

  @Delete("DELETE FROM agent_preference_observations WHERE owner_id=#{owner}")
  void clearEvidence(String owner);

  @Delete(
      "DELETE FROM agent_preference_observations WHERE owner_id=#{owner} AND preference_key=#{key}")
  void clearPreferenceEvidence(String owner, String key);

  @Delete(
      """
      DELETE FROM agent_preference_observations
      WHERE owner_id=#{owner} AND observed_at<clock_timestamp()-interval '90 days'
      """)
  void pruneEvidence(String owner);

  @Select("SELECT count(*) FROM agent_preference_observations WHERE owner_id=#{owner}")
  int evidenceCount(String owner);

  @Select(
      """
      SELECT task_id,assertion_hash FROM agent_preference_observations
      WHERE owner_id=#{owner} AND preference_key=#{key}
      """)
  PendingPreference pendingPreference(String owner, String key);

  @Insert(
      """
      INSERT INTO agent_preference_observations(owner_id,preference_key,assertion_hash,task_id)
      VALUES(#{lease.ownerId},#{key},#{assertion},#{lease.taskId})
      ON CONFLICT(owner_id,preference_key) DO UPDATE
        SET assertion_hash=excluded.assertion_hash,task_id=excluded.task_id,observed_at=excluded.observed_at
      """)
  void recordEvidence(RunLease lease, String key, String assertion);
}
