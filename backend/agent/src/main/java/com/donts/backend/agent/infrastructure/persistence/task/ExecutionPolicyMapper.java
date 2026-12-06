package com.donts.backend.agent.infrastructure.persistence.task;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface ExecutionPolicyMapper {
  @Insert(
      "INSERT INTO agent_execution_settings(owner_id,revision,requested) VALUES(#{owner},0,CAST(#{defaults} AS jsonb)) ON CONFLICT(owner_id) DO NOTHING")
  void initialize(String owner, String defaults);

  @Select("SELECT revision FROM agent_execution_settings WHERE owner_id=#{owner} FOR UPDATE")
  long lock(String owner);

  @Select(
      "SELECT COALESCE((SELECT revision FROM agent_execution_settings WHERE owner_id=#{owner}),0)")
  long revision(String owner);

  @Select(
      "SELECT receipt::text FROM agent_idempotency_operations WHERE owner_id=#{owner} AND scope='execution_settings' AND scope_key='' AND operation_id=#{operation}")
  String operation(String owner, String operation);

  @Update(
      "UPDATE agent_execution_settings SET revision=revision+1,requested=CAST(#{limits} AS jsonb) WHERE owner_id=#{owner} AND revision=#{revision}")
  int save(String owner, long revision, String limits);

  @Insert(
      "INSERT INTO agent_idempotency_operations(owner_id,scope,scope_key,operation_id,receipt) VALUES(#{owner},'execution_settings','',#{operation},CAST(#{receipt} AS jsonb))")
  void record(String owner, String operation, String receipt);

  @Select("SELECT requested::text FROM agent_execution_settings WHERE owner_id=#{owner}")
  String requested(String owner);

  @Insert(
      "INSERT INTO agent_execution_policies(owner_id,task_id,budget_epoch,snapshot) VALUES(#{owner},#{task},#{epoch},CAST(#{snapshot} AS jsonb))")
  void insert(String owner, String task, int epoch, String snapshot);

  @Select(
      "SELECT snapshot::text FROM agent_execution_policies WHERE owner_id=#{owner} AND task_id=#{task} AND budget_epoch=#{epoch}")
  String find(String owner, String task, int epoch);
}
