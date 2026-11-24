package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.RunLease;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 同目标修订下纠错重复尝试计数的 MyBatis Mapper。
 */
@Mapper
public interface CorrectionProgressMapper {
  @Select(
      "SELECT source_hash,diagnostics_hash,consecutive FROM agent_correction_observations WHERE task_id=#{lease.taskId} AND owner_id=#{lease.ownerId} AND goal_revision=#{lease.goalRevision} AND object_kind=#{kind} AND object_id=#{id} AND attempt_key=#{attempt}")
  CorrectionObservationRow find(
      @Param("lease") RunLease lease,
      @Param("kind") String kind,
      @Param("id") String id,
      @Param("attempt") String attempt);

  @Insert(
      "INSERT INTO agent_correction_observations(task_id,owner_id,goal_revision,object_kind,object_id,attempt_key,source_hash,diagnostics_hash,consecutive) VALUES(#{lease.taskId},#{lease.ownerId},#{lease.goalRevision},#{kind},#{id},#{attempt},#{source},#{diagnostics},#{count})")
  void insert(
      @Param("lease") RunLease lease,
      @Param("kind") String kind,
      @Param("id") String id,
      @Param("attempt") String attempt,
      @Param("source") String source,
      @Param("diagnostics") String diagnostics,
      @Param("count") int count);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      "INSERT INTO agent_correction_progress(task_id,owner_id,goal_revision,object_kind,object_id,source_hash,diagnostics_hash,consecutive) VALUES(#{lease.taskId},#{lease.ownerId},#{lease.goalRevision},#{kind},#{id},#{source},#{diagnostics},1) ON CONFLICT(task_id,goal_revision,object_kind,object_id) DO UPDATE SET consecutive=CASE WHEN agent_correction_progress.source_hash=excluded.source_hash AND agent_correction_progress.diagnostics_hash=excluded.diagnostics_hash THEN LEAST(agent_correction_progress.consecutive+1,3) ELSE 1 END,source_hash=excluded.source_hash,diagnostics_hash=excluded.diagnostics_hash WHERE agent_correction_progress.owner_id=excluded.owner_id RETURNING consecutive")
  Integer observe(
      @Param("lease") RunLease lease,
      @Param("kind") String kind,
      @Param("id") String id,
      @Param("source") String source,
      @Param("diagnostics") String diagnostics);
}
