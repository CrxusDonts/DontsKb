package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunLease;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 任务活跃时间、模型请求、输出 token 及工具调用预算预留与结算的专属 MyBatis Mapper。
 */
@Mapper
public interface TaskBudgetMapper {
  @Select(
      "SELECT GREATEST(0,agent_budget_limit(t.id,'millis')-COALESCE((SELECT SUM(CASE WHEN r.status='running' AND r.fencing=t.fence THEN GREATEST(r.active_millis,EXTRACT(EPOCH FROM(clock_timestamp()-r.started_at))*1000)::bigint ELSE r.active_millis END) FROM agent_runs r WHERE r.task_id=t.id AND r.budget_epoch=t.budget_epoch),0)) AS active_millis, GREATEST(0,agent_budget_limit(t.id,'model')-COALESCE((SELECT SUM(r.model_requests) FROM agent_runs r WHERE r.task_id=t.id AND r.budget_epoch=t.budget_epoch),0))::integer AS model_requests FROM agent_tasks t WHERE t.id=#{task} AND t.owner_id=#{owner}")
  ExecutionBudgetRemaining remaining(String owner, String task);

  @Select(
      "SELECT owner_id,task_id,run_id,reserved_output,charged_output,input_tokens,cached_tokens,settled FROM agent_model_reservations WHERE operation_id=#{operation}")
  ModelReservationRow modelReservation(String operation);

  @Select(
      "SELECT COALESCE(SUM(charged_output),0) FROM agent_model_reservations WHERE task_id=#{task} AND budget_epoch=#{epoch}")
  long outputUsed(String task, int epoch);

  @Insert(
      "INSERT INTO agent_model_reservations(operation_id,owner_id,task_id,run_id,budget_epoch,reserved_output,charged_output) VALUES(#{operation},#{lease.ownerId},#{lease.taskId},#{lease.runId},#{epoch},#{output},#{output})")
  void insertModelReservation(
      @Param("lease") RunLease lease,
      @Param("operation") String operation,
      @Param("epoch") int epoch,
      @Param("output") int output);

  @Update(
      "UPDATE agent_model_reservations SET charged_output=#{output},input_tokens=#{input},cached_tokens=#{cached},settled=true WHERE operation_id=#{operation} AND owner_id=#{lease.ownerId} AND task_id=#{lease.taskId} AND run_id=#{lease.runId} AND NOT settled")
  int settleModel(
      @Param("lease") RunLease lease,
      @Param("operation") String operation,
      @Param("input") int input,
      @Param("output") int output,
      @Param("cached") int cached);

  @Update(
      "UPDATE agent_runs SET model_requests=model_requests+1 WHERE id=#{run} AND (SELECT COALESCE(SUM(pr.model_requests),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch)<agent_budget_limit(agent_runs.task_id,'model') AND EXTRACT(EPOCH FROM(clock_timestamp()-started_at))*1000+(SELECT COALESCE(SUM(pr.active_millis),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch AND pr.id<>agent_runs.id)<agent_budget_limit(agent_runs.task_id,'millis')")
  int reserveModelRun(String run);

  @Select(
      "SELECT owner_id,tool_name,input_hash FROM agent_tool_asks WHERE task_id=#{lease.taskId} AND goal_revision=#{lease.goalRevision} AND call_id=#{call}")
  ToolAskRow toolAsk(@Param("lease") RunLease lease, @Param("call") String call);

  @Select(
      "SELECT EXISTS(SELECT 1 FROM agent_proposals WHERE owner_id=#{lease.ownerId} AND task_id=#{lease.taskId} AND goal_revision=#{lease.goalRevision} AND call_id=#{call} AND status='applied' AND receipt IS NOT NULL)")
  boolean resolvedAsk(@Param("lease") RunLease lease, @Param("call") String call);

  @Insert(
      "INSERT INTO agent_tool_asks(task_id,owner_id,goal_revision,call_id,tool_name,input_hash) VALUES(#{lease.taskId},#{lease.ownerId},#{lease.goalRevision},#{call},#{tool},#{hash})")
  void insertToolAsk(
      @Param("lease") RunLease lease,
      @Param("call") String call,
      @Param("tool") String tool,
      @Param("hash") String hash);

  @Insert(
      "INSERT INTO agent_tool_attempts(id,task_id,owner_id,run_id,goal_revision,call_id,tool_name,input_hash,charged) VALUES(#{id},#{lease.taskId},#{lease.ownerId},#{lease.runId},#{lease.goalRevision},#{call},#{tool},#{hash},#{charged})")
  void insertToolAttempt(
      @Param("lease") RunLease lease,
      @Param("id") String id,
      @Param("call") String call,
      @Param("tool") String tool,
      @Param("hash") String hash,
      @Param("charged") boolean charged);

  @Update(
      "UPDATE agent_runs SET tool_calls=tool_calls+1 WHERE id=#{run} AND (SELECT COALESCE(SUM(pr.tool_calls),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch)<agent_budget_limit(agent_runs.task_id,'tools') AND EXTRACT(EPOCH FROM(clock_timestamp()-started_at))*1000+(SELECT COALESCE(SUM(pr.active_millis),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch AND pr.id<>agent_runs.id)<agent_budget_limit(agent_runs.task_id,'millis')")
  int reserveToolRun(String run);

  @Update("UPDATE agent_tasks SET current_action=#{action},updated_at=now() WHERE id=#{task}")
  void setActivity(String task, String action);
}
