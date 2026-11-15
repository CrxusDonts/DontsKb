package com.donts.backend.agent.infrastructure.persistence.content;

import com.donts.backend.agent.application.content.dto.ModelToolCall;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import org.apache.ibatis.annotations.*;

@Mapper
public interface ModelToolCallMapper {
  @Insert(
      "INSERT INTO agent_model_tool_calls(owner_id,task_id,goal_revision,call_id,tool_name,input_hash) VALUES(#{l.ownerId},#{l.taskId},#{l.goalRevision},#{call},#{v.toolName},#{v.inputHash}) ON CONFLICT(task_id,goal_revision,call_id) DO NOTHING")
  void insert(
      @Param("l") ExecutionLease lease,
      @Param("call") String call,
      @Param("v") ModelToolCall value);

  @Select(
      "SELECT tool_name,input_hash FROM agent_model_tool_calls WHERE owner_id=#{l.ownerId} AND task_id=#{l.taskId} AND goal_revision=#{l.goalRevision} AND call_id=#{call}")
  ModelToolCall find(@Param("l") ExecutionLease lease, @Param("call") String call);
}
