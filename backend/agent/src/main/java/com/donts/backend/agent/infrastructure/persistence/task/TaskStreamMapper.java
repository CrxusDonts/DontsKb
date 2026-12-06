package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.RunLease;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 任务流式消息、批量片段、思考字节预算与有界消息分页的专属 MyBatis Mapper。
 */
@Mapper
public interface TaskStreamMapper {
  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      "SELECT t.id,t.conversation_id,t.thinking_bytes FROM agent_tasks t JOIN agent_runs r ON r.task_id=t.id WHERE t.id=#{lease.taskId} AND t.owner_id=#{lease.ownerId} AND t.conversation_id=#{lease.conversationId} AND t.session_digest=#{lease.sessionDigest} AND t.goal_revision=#{lease.goalRevision} AND r.goal_revision=#{lease.goalRevision} AND r.id=#{lease.runId} AND t.fence=#{lease.fencing} AND r.fencing=#{lease.fencing} AND t.status='running' AND r.status='running' AND r.lease_until>clock_timestamp() FOR UPDATE OF t,r")
  StreamFenceRow streamFence(@Param("lease") RunLease lease);

  @Select(
      "SELECT id,ordinal,content FROM agent_stream_messages WHERE owner_id=#{owner} AND task_id=#{task} AND content<>'' AND closed_sequence IS NOT NULL AND closed_sequence<=#{sequence} AND ordinal>#{after} ORDER BY ordinal LIMIT 9")
  List<StreamMessageRow> streamMessagePage(String owner, String task, long sequence, long after);

  @Select(
      "<script>"
          + "SELECT task_id,id,ordinal,content FROM ("
          + "SELECT task_id,id,ordinal,content,"
          + "ROW_NUMBER() OVER (PARTITION BY task_id ORDER BY ordinal) AS rn "
          + "FROM agent_stream_messages "
          + "WHERE owner_id=#{owner} "
          + "AND task_id IN <foreach collection='taskIds' item='taskId' open='(' separator=',' close=')'>#{taskId}</foreach> "
          + "AND content!='' AND closed_sequence IS NOT NULL AND closed_sequence&lt;=#{sequence} AND ordinal&gt;0"
          + ") ranked WHERE rn&lt;=9 ORDER BY task_id,ordinal"
          + "</script>")
  List<TaskStreamMessageRow> streamMessageFirstPages(
      @Param("owner") String owner,
      @Param("taskIds") List<String> taskIds,
      @Param("sequence") long sequence);

  @Select(
      "SELECT content FROM agent_stream_messages WHERE owner_id=#{owner} AND task_id=#{task} AND goal_revision=#{goal} AND content<>'' ORDER BY ordinal DESC LIMIT 1")
  String latestStreamText(String owner, String task, long goal);

  /** 批量查询同一账号下多个任务各目标修订的最新非空流式正文，消除领取冻结时的 N+1 查询。 */
  @Select(
      "<script>"
          + "SELECT DISTINCT ON (task_id, goal_revision) task_id, goal_revision, content "
          + "FROM agent_stream_messages "
          + "WHERE owner_id=#{owner} "
          + "AND task_id IN <foreach collection='taskIds' item='taskId' open='(' separator=',' close=')'>#{taskId}</foreach> "
          + "AND content!='' "
          + "ORDER BY task_id, goal_revision, ordinal DESC"
          + "</script>")
  List<LatestStreamTextRow> latestStreamTexts(
      @Param("owner") String owner, @Param("taskIds") List<String> taskIds);

  @Select(
      "SELECT id FROM agent_stream_messages WHERE task_id=#{task} AND owner_id=#{owner} AND closed_sequence IS NULL ORDER BY ordinal DESC LIMIT 1")
  String openStreamMessage(String owner, String task);

  @Select(
      "SELECT id FROM agent_stream_messages WHERE task_id=#{task} AND owner_id=#{owner} AND goal_revision=#{goal} AND closed_sequence IS NULL ORDER BY ordinal DESC LIMIT 1")
  String openStreamMessageForGoal(String owner, String task, long goal);

  @Insert(
      "INSERT INTO agent_stream_messages(id,task_id,owner_id,goal_revision,ordinal) SELECT #{id},#{lease.taskId},#{lease.ownerId},#{lease.goalRevision},COALESCE(MAX(ordinal),0)+1 FROM agent_stream_messages WHERE task_id=#{lease.taskId}")
  void insertStreamMessage(@Param("lease") RunLease lease, @Param("id") String id);

  @Update(
      "UPDATE agent_stream_messages SET content=content || #{text} WHERE id=#{id} AND closed_sequence IS NULL AND octet_length(content || #{text})<=65536")
  int appendStreamMessage(String id, String text);

  @Update(
      "UPDATE agent_stream_messages SET closed_sequence=#{sequence},content=CASE WHEN #{discard} THEN '' ELSE content END WHERE id=#{id} AND closed_sequence IS NULL")
  int closeStreamMessage(String id, long sequence, boolean discard);

  @Insert(
      "INSERT INTO agent_idempotency_operations(owner_id,scope,scope_key,operation_id,fingerprint,receipt) VALUES(#{lease.ownerId},'stream_batch',#{lease.runId},#{batchId},#{hash},CAST(#{receipt} AS jsonb)) ON CONFLICT(owner_id,scope,scope_key,operation_id) DO NOTHING")
  int insertStreamBatch(
      @Param("lease") RunLease lease,
      @Param("batchId") String batchId,
      @Param("hash") String hash,
      @Param("receipt") String receipt);

  @Select(
      "SELECT receipt->>'taskId' AS task_id,owner_id,scope_key AS run_id,(receipt->>'goalRevision')::bigint AS goal_revision,(receipt->>'ordinal')::bigint AS ordinal,fingerprint AS input_sha256 FROM agent_idempotency_operations WHERE owner_id=#{owner} AND scope='stream_batch' AND scope_key=#{runId} AND operation_id=#{id}")
  StreamBatchRow streamBatch(
      @Param("owner") String owner, @Param("runId") String runId, @Param("id") String id);

  @Update(
      "UPDATE agent_runs SET last_stream_ordinal=#{ordinal} WHERE id=#{run} AND last_stream_ordinal=#{ordinal}-1")
  int advanceStreamOrdinal(@Param("run") String run, @Param("ordinal") long ordinal);

  @Update("UPDATE agent_tasks SET thinking_bytes=#{bytes} WHERE id=#{task}")
  void updateThinkingBytes(String task, int bytes);
}
