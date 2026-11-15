package com.donts.backend.agent.infrastructure.persistence.material;

import com.donts.backend.agent.application.material.dto.StoredExecutionResult;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import org.apache.ibatis.annotations.*;

/** 结果记录 SQL；调用方必须先取得租约围栏。 */
@Mapper
public interface ExecutionResultMapper {
  /** 结果记录投影。 */
  String COLUMNS =
      "SELECT ref,owner_id,task_id,goal_revision,call_id,sha256,byte_length,inline_bytes,temporary_id,expires_at,chunk_hashes FROM agent_execution_results ";

  @Select(
      COLUMNS
          + "WHERE owner_id=#{lease.ownerId} AND task_id=#{lease.taskId} AND goal_revision=#{lease.goalRevision} AND call_id=#{callId}")
  StoredExecutionResult byCall(ExecutionLease lease, String callId);

  @Select(
      COLUMNS
          + "WHERE owner_id=#{lease.ownerId} AND task_id=#{lease.taskId} AND goal_revision=#{lease.goalRevision} AND ref=#{ref}")
  StoredExecutionResult find(ExecutionLease lease, String ref);

  /** 仅首次回填，并固定原始摘要与长度。 */
  @Update(
      "UPDATE agent_execution_results SET chunk_hashes=#{hashes} WHERE owner_id=#{lease.ownerId} AND task_id=#{lease.taskId} AND goal_revision=#{lease.goalRevision} AND ref=#{result.ref} AND sha256=#{result.sha256} AND byte_length=#{result.byteLength} AND chunk_hashes IS NULL")
  int initializeChunkHashes(ExecutionLease lease, StoredExecutionResult result, String hashes);

  @Insert(
      "INSERT INTO agent_execution_results(ref,owner_id,task_id,goal_revision,call_id,sha256,byte_length,inline_bytes,temporary_id,expires_at,chunk_hashes) VALUES(#{ref},#{ownerId},#{taskId},#{goalRevision},#{callId},#{sha256},#{byteLength},#{inlineBytes},#{temporaryId},#{expiresAt},#{chunkHashes})")
  void insert(StoredExecutionResult result);
}
