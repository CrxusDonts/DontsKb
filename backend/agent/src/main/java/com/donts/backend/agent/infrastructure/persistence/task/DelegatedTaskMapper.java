package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.RunLease;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** 受父任务租约保护的派生任务持久化。 */
@Mapper
public interface DelegatedTaskMapper {
  /** 派生任务的权威列。 */
  String COLUMNS = "SELECT id,goal,status,summary,fingerprint,run_id FROM agent_delegated_tasks ";

  @Select(
      COLUMNS
          + """
      WHERE parent_task_id=#{lease.taskId} AND owner_id=#{lease.ownerId}
        AND goal_revision=#{lease.goalRevision} ORDER BY ordinal
      """)
  List<DelegatedTaskRow> current(@Param("lease") RunLease lease);

  @Select(
      COLUMNS
          + """
      WHERE parent_task_id=#{lease.taskId} AND owner_id=#{lease.ownerId}
        AND goal_revision=#{lease.goalRevision} AND id=#{id}
      """)
  DelegatedTaskRow get(RunLease lease, String id);

  @Select(
      """
      SELECT count(*) FROM agent_delegated_tasks
      WHERE parent_task_id=#{lease.taskId} AND owner_id=#{lease.ownerId}
      """)
  int count(@Param("lease") RunLease lease);

  @Select(
      """
      SELECT fingerprint,child_ids::text AS child_ids FROM agent_delegation_calls
      WHERE parent_task_id=#{lease.taskId} AND owner_id=#{lease.ownerId}
        AND goal_revision=#{lease.goalRevision} AND call_id=#{callId}
      """)
  DelegationCall call(RunLease lease, String callId);

  @Insert(
      """
      INSERT INTO agent_delegated_tasks(id,parent_task_id,owner_id,goal_revision,run_id,
          ordinal,goal,fingerprint,status)
      VALUES(#{row.id},#{lease.taskId},#{lease.ownerId},#{lease.goalRevision},#{lease.runId},
          #{ordinal},#{row.goal},#{row.fingerprint},'running')
      """)
  void insert(RunLease lease, int ordinal, DelegatedTaskRow row);

  @Insert(
      """
      INSERT INTO agent_delegation_calls(parent_task_id,owner_id,goal_revision,call_id,fingerprint,child_ids)
      VALUES(#{lease.taskId},#{lease.ownerId},#{lease.goalRevision},#{callId},#{fingerprint},
          CAST(#{childIds} AS jsonb))
      """)
  void record(RunLease lease, String callId, String fingerprint, String childIds);

  @Update(
      """
      UPDATE agent_delegated_tasks SET status=#{status},summary=#{summary}
      WHERE id=#{id} AND parent_task_id=#{lease.taskId} AND owner_id=#{lease.ownerId}
        AND goal_revision=#{lease.goalRevision} AND run_id=#{lease.runId} AND status='running'
      """)
  int finish(RunLease lease, String id, String status, String summary);
}
