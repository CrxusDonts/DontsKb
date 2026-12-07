package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunLease;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 任务活跃时间、模型请求、输出 token 及工具调用预算预留与结算的专属 MyBatis Mapper。
 */
@Mapper
public interface TaskBudgetMapper {
  @Select(
      "SELECT GREATEST(0,#{maxActiveMillis}-COALESCE((SELECT SUM(CASE WHEN r.status='running' AND r.fencing=t.fence THEN GREATEST(r.active_millis,EXTRACT(EPOCH FROM(clock_timestamp()-r.started_at))*1000)::bigint ELSE r.active_millis END) FROM agent_runs r WHERE r.task_id=t.id AND r.budget_epoch=t.budget_epoch),0)) AS active_millis, GREATEST(0,#{maxModelRequests}-COALESCE((SELECT SUM(r.model_requests) FROM agent_runs r WHERE r.task_id=t.id AND r.budget_epoch=t.budget_epoch),0))::integer AS model_requests FROM agent_tasks t WHERE t.id=#{task} AND t.owner_id=#{owner}")
  ExecutionBudgetRemaining remaining(
      @Param("owner") String owner,
      @Param("task") String task,
      @Param("maxActiveMillis") long maxActiveMillis,
      @Param("maxModelRequests") int maxModelRequests);

  @Select(
      "SELECT owner_id,task_id,run_id,reserved_output,charged_output,input_tokens,cached_tokens,settled FROM agent_model_calls WHERE request_id=#{operation} AND reserved_output IS NOT NULL")
  ModelReservationRow modelReservation(String operation);

  @Select(
      "SELECT COALESCE(SUM(charged_output),0) FROM agent_model_calls WHERE task_id=#{task} AND budget_epoch=#{epoch} AND reserved_output IS NOT NULL")
  long outputUsed(String task, int epoch);

  @Insert(
      """
      INSERT INTO agent_model_calls(request_id,owner_id,task_id,run_id,budget_epoch,reserved_output,charged_output)
      VALUES(#{operation},#{lease.ownerId},#{lease.taskId},#{lease.runId},#{epoch},#{output},#{output})
      ON CONFLICT (request_id) DO UPDATE
      SET budget_epoch=EXCLUDED.budget_epoch,
          reserved_output=EXCLUDED.reserved_output,
          charged_output=EXCLUDED.charged_output
      WHERE agent_model_calls.owner_id=EXCLUDED.owner_id
        AND agent_model_calls.task_id=EXCLUDED.task_id
        AND agent_model_calls.run_id=EXCLUDED.run_id
        AND agent_model_calls.reserved_output IS NULL
      """)
  int insertModelReservation(
      @Param("lease") RunLease lease,
      @Param("operation") String operation,
      @Param("epoch") int epoch,
      @Param("output") int output);

  @Update(
      "UPDATE agent_model_calls SET charged_output=#{output},input_tokens=#{input},cached_tokens=#{cached},settled=true WHERE request_id=#{operation} AND owner_id=#{lease.ownerId} AND task_id=#{lease.taskId} AND run_id=#{lease.runId} AND reserved_output IS NOT NULL AND NOT settled")
  int settleModel(
      @Param("lease") RunLease lease,
      @Param("operation") String operation,
      @Param("input") int input,
      @Param("output") int output,
      @Param("cached") int cached);

  @Update(
      "UPDATE agent_runs SET model_requests=model_requests+1 WHERE id=#{run} AND (SELECT COALESCE(SUM(pr.model_requests),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch)<#{maxModelRequests} AND EXTRACT(EPOCH FROM(clock_timestamp()-started_at))*1000+(SELECT COALESCE(SUM(pr.active_millis),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch AND pr.id<>agent_runs.id)<#{maxActiveMillis}")
  int reserveModelRun(
      @Param("run") String run,
      @Param("maxModelRequests") int maxModelRequests,
      @Param("maxActiveMillis") long maxActiveMillis);

  @Insert(
      "INSERT INTO agent_tool_calls(id,task_id,owner_id,run_id,goal_revision,call_kind,call_id,tool_name,input_hash,charged) VALUES(#{id},#{lease.taskId},#{lease.ownerId},#{lease.runId},#{lease.goalRevision},'tool_attempt',#{call},#{tool},#{hash},#{charged})")
  void insertToolAttempt(
      @Param("lease") RunLease lease,
      @Param("id") String id,
      @Param("call") String call,
      @Param("tool") String tool,
      @Param("hash") String hash,
      @Param("charged") boolean charged);

  @Update(
      "UPDATE agent_runs SET tool_calls=tool_calls+1 WHERE id=#{run} AND (SELECT COALESCE(SUM(pr.tool_calls),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch)<#{maxToolCalls} AND EXTRACT(EPOCH FROM(clock_timestamp()-started_at))*1000+(SELECT COALESCE(SUM(pr.active_millis),0) FROM agent_runs pr WHERE pr.task_id=agent_runs.task_id AND pr.budget_epoch=agent_runs.budget_epoch AND pr.id<>agent_runs.id)<#{maxActiveMillis}")
  int reserveToolRun(
      @Param("run") String run,
      @Param("maxToolCalls") int maxToolCalls,
      @Param("maxActiveMillis") long maxActiveMillis);

  @Update("UPDATE agent_tasks SET current_action=#{action},updated_at=now() WHERE id=#{task}")
  void setActivity(String task, String action);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      """
      SELECT
        COUNT(*)::integer AS settled_requests,
        COALESCE(SUM(r.input_tokens), 0)::bigint AS input_tokens,
        COALESCE(SUM(COALESCE(r.cached_tokens, 0)), 0)::bigint AS cached_tokens,
        (
          SELECT r2.input_tokens::bigint
          FROM agent_model_calls r2
          JOIN agent_tasks t2 ON t2.id = r2.task_id
          WHERE t2.owner_id = #{owner} AND t2.conversation_id = #{conversation}
            AND r2.reserved_output IS NOT NULL
            AND r2.settled = true AND r2.input_tokens IS NOT NULL AND r2.input_tokens > 0
          ORDER BY (CASE WHEN r2.binding IS NOT NULL THEN r2.created_at END) DESC NULLS LAST,
                   r2.created_at DESC, r2.request_id DESC
          LIMIT 1
        ) AS latest_input_tokens,
        (
          SELECT COALESCE(r2.cached_tokens, 0)::bigint
          FROM agent_model_calls r2
          JOIN agent_tasks t2 ON t2.id = r2.task_id
          WHERE t2.owner_id = #{owner} AND t2.conversation_id = #{conversation}
            AND r2.reserved_output IS NOT NULL
            AND r2.settled = true AND r2.input_tokens IS NOT NULL AND r2.input_tokens > 0
          ORDER BY (CASE WHEN r2.binding IS NOT NULL THEN r2.created_at END) DESC NULLS LAST,
                   r2.created_at DESC, r2.request_id DESC
          LIMIT 1
        ) AS latest_cached_tokens
      FROM agent_model_calls r
      JOIN agent_tasks t ON t.id = r.task_id
      WHERE t.owner_id = #{owner}
        AND t.conversation_id = #{conversation}
        AND r.reserved_output IS NOT NULL
        AND r.settled = true
        AND r.input_tokens IS NOT NULL
        AND r.input_tokens > 0
      """)
  PromptCacheUsageRow promptCacheUsage(
      @Param("owner") String owner, @Param("conversation") String conversation);
}
