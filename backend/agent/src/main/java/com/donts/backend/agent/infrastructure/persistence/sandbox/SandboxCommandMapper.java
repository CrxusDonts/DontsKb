package com.donts.backend.agent.infrastructure.persistence.sandbox;

import java.util.List;
import org.apache.ibatis.annotations.*;

/**
 * 原工具调用身份与已接收退出结果，不存业务凭据。
 */
@Mapper
public interface SandboxCommandMapper {
  @Select(
      "SELECT payload::text FROM agent_tool_calls WHERE owner_id=#{owner} AND call_kind='sandbox_command' AND target_id=#{run} ORDER BY created_at,call_id LIMIT 80")
  List<String> run(String owner, String run);

  @Select(
      "SELECT payload::text FROM agent_tool_calls WHERE owner_id=#{owner} AND task_id=#{task} AND goal_revision=#{revision} AND call_kind='sandbox_command' ORDER BY created_at,call_id LIMIT 80 OFFSET #{offset}")
  List<String> goal(String owner, String task, long revision, int offset);

  @Select(
      "SELECT payload::text FROM agent_tool_calls WHERE owner_id=#{owner} AND task_id=#{task} AND goal_revision=#{revision} AND call_kind='sandbox_command' AND call_id=#{call}")
  String find(String owner, String task, long revision, String call);

  @Insert(
      "INSERT INTO agent_tool_calls(id,owner_id,task_id,goal_revision,call_kind,call_id,target_id,input_hash,status,payload) VALUES(gen_random_uuid()::text,#{owner},#{task},#{revision},'sandbox_command',#{call},#{sandbox},#{hash},#{state},CAST(#{payload} AS jsonb))")
  void insert(
      String owner,
      String task,
      long revision,
      String call,
      String sandbox,
      String hash,
      String state,
      String payload);

  @Update(
      "UPDATE agent_tool_calls SET status=#{state},payload=CAST(#{payload} AS jsonb),updated_at=clock_timestamp() WHERE owner_id=#{owner} AND task_id=#{task} AND goal_revision=#{revision} AND call_kind='sandbox_command' AND call_id=#{call} AND target_id=#{sandbox} AND input_hash=#{hash} AND status IN ('dispatched','unknown')")
  void save(
      String owner,
      String task,
      long revision,
      String call,
      String sandbox,
      String hash,
      String state,
      String payload);
}
