package com.donts.backend.agent.infrastructure.persistence.material;

import com.donts.backend.agent.application.material.dto.StoredExecutionResult;
import com.donts.backend.agent.application.task.dto.RunLease;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 不可变执行结果记录 SQL；调用方必须先通过 TaskFence 取得会话锁与租约围栏。
 */
@Mapper
public interface ExecutionResultMapper {
  /** 结果记录标准投影列。 */
  String COLUMNS =
      "SELECT ref,owner_id,task_id,goal_revision,call_id,sha256,byte_length,inline_bytes,temporary_id,expires_at,chunk_hashes FROM agent_execution_results ";

  @Select(
      COLUMNS
          + "WHERE owner_id=#{lease.ownerId} AND task_id=#{lease.taskId} AND goal_revision=#{lease.goalRevision} AND call_id=#{callId}")
  StoredExecutionResult byCall(@Param("lease") RunLease lease, @Param("callId") String callId);

  @Select(
      COLUMNS
          + "WHERE owner_id=#{lease.ownerId} AND task_id=#{lease.taskId} AND goal_revision=#{lease.goalRevision} AND ref=#{ref}")
  StoredExecutionResult find(@Param("lease") RunLease lease, @Param("ref") String ref);

  /** 仅首次回填分块摘要，并固定校验原始摘要与字节长度。 */
  @Update(
      "UPDATE agent_execution_results SET chunk_hashes=#{hashes} WHERE owner_id=#{lease.ownerId} AND task_id=#{lease.taskId} AND goal_revision=#{lease.goalRevision} AND ref=#{result.ref} AND sha256=#{result.sha256} AND byte_length=#{result.byteLength} AND chunk_hashes IS NULL")
  int initializeChunkHashes(
      @Param("lease") RunLease lease,
      @Param("result") StoredExecutionResult result,
      @Param("hashes") String hashes);

  @Insert(
      "INSERT INTO agent_execution_results(ref,owner_id,task_id,goal_revision,call_id,sha256,byte_length,inline_bytes,temporary_id,expires_at,chunk_hashes) VALUES(#{ref},#{ownerId},#{taskId},#{goalRevision},#{callId},#{sha256},#{byteLength},#{inlineBytes},#{temporaryId},#{expiresAt},#{chunkHashes})")
  void insert(StoredExecutionResult result);
}
