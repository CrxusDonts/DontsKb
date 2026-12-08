package com.donts.backend.agent.infrastructure.persistence.execution;

import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.task.dto.RunLease;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 工具执行记录、阶段进展与任务计划的专属 MyBatis Mapper。
 */
@Mapper
public interface ExecutionHistoryMapper {
  /** 列表只查询公开摘要；原始输入和输出仅用于详情。 */
  String EXECUTION_SELECT = "SELECT e.summary::text AS summary, ";

  /** 详情和列表共用复合归属关联；列顺序对应 ExecutionItemRow 构造器。 */
  String EXECUTION_FROM =
      ", (r.lease_until>clock_timestamp() AND r.status='running' AND t.fence=e.fencing AND t.status IN ('running','stopping')) AS live, p.status AS proposal_status, p.receipt::text AS receipt, p.auto_approved AS auto_approved FROM agent_execution_items e JOIN agent_runs r ON r.id=e.run_id JOIN agent_tasks t ON t.id=e.task_id LEFT JOIN agent_proposals p ON p.owner_id=e.owner_id AND p.task_id=e.task_id AND p.goal_revision=e.goal_revision AND p.call_id=e.call_id AND e.summary->>'name' IN ('write_doc','edit_doc','create_capture','capture','manage_doc','manage_blog','workspace','mcp_call','ask_user') ";

  /** 列表不读取原始工具正文。 */
  String EXECUTION_LIST = EXECUTION_SELECT + "NULL::text AS payload" + EXECUTION_FROM;

  /** 详情读取原始有界输入输出。 */
  String EXECUTION_DETAIL = EXECUTION_SELECT + "e.payload::text AS payload" + EXECUTION_FROM;

  @Insert(
      "INSERT INTO agent_execution_items(id,task_id,owner_id,run_id,fencing,goal_revision,call_id,kind,revision,summary,payload) VALUES(#{detail.item.id},#{lease.taskId},#{lease.ownerId},#{lease.runId},#{lease.fencing},#{lease.goalRevision},#{detail.item.callId},#{detail.item.kind},#{detail.item.revision},CAST(#{summary} AS jsonb),CAST(#{payload} AS jsonb)) ON CONFLICT(id) DO UPDATE SET revision=EXCLUDED.revision,summary=EXCLUDED.summary,payload=EXCLUDED.payload WHERE agent_execution_items.owner_id=EXCLUDED.owner_id AND agent_execution_items.task_id=EXCLUDED.task_id AND agent_execution_items.run_id=EXCLUDED.run_id AND agent_execution_items.fencing=EXCLUDED.fencing AND agent_execution_items.revision<EXCLUDED.revision")
  int upsertExecution(
      @Param("lease") RunLease lease,
      @Param("detail") ExecutionItemDetail detail,
      @Param("summary") String summary,
      @Param("payload") String payload);

  @Select(
      EXECUTION_LIST
          + "WHERE e.owner_id=#{owner} AND e.task_id=#{task} AND (#{cursor}::text IS NULL OR e.ordinal < (SELECT ordinal FROM agent_execution_items WHERE id=#{cursor} AND owner_id=#{owner} AND task_id=#{task})) ORDER BY e.ordinal DESC LIMIT 21")
  List<ExecutionItemRow> executionItems(String owner, String task, String cursor);

  @Select(EXECUTION_DETAIL + "WHERE e.owner_id=#{owner} AND e.task_id=#{task} AND e.id=#{item}")
  ExecutionItemRow executionItem(String owner, String task, String item);

  @Select(
      "SELECT id FROM agent_execution_items WHERE task_id=#{lease.taskId} AND owner_id=#{lease.ownerId} AND goal_revision=#{lease.goalRevision} AND call_id=#{call} AND kind='tool' ORDER BY ordinal DESC LIMIT 1")
  String previousExecution(@Param("lease") RunLease lease, @Param("call") String call);

  @Update("UPDATE agent_tasks SET current_action=#{action},updated_at=now() WHERE id=#{task}")
  void setActivity(String task, String action);

  @Update("UPDATE agent_tasks SET plan=#{plan},updated_at=now() WHERE id=#{task}")
  void setPlan(String task, String plan);
}
