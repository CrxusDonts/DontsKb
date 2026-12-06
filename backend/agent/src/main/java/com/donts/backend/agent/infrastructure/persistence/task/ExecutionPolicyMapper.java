package com.donts.backend.agent.infrastructure.persistence.task;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface ExecutionPolicyMapper {
  @Insert(
      "INSERT INTO agent_account_settings(owner_id,setting_type,value,revision) VALUES(#{owner},'execution',CAST(#{defaults} AS jsonb),0) ON CONFLICT(owner_id,setting_type) DO NOTHING")
  void initialize(String owner, String defaults);

  @Select(
      "SELECT revision FROM agent_account_settings WHERE owner_id=#{owner} AND setting_type='execution' FOR UPDATE")
  long lock(String owner);

  @Select(
      "SELECT COALESCE((SELECT revision FROM agent_account_settings WHERE owner_id=#{owner} AND setting_type='execution'),0)")
  long revision(String owner);

  @Select(
      "SELECT receipt::text FROM agent_idempotency_operations WHERE owner_id=#{owner} AND scope='execution_settings' AND scope_key='' AND operation_id=#{operation}")
  String operation(String owner, String operation);

  @Update(
      "UPDATE agent_account_settings SET revision=revision+1,value=CAST(#{limits} AS jsonb),updated_at=clock_timestamp() WHERE owner_id=#{owner} AND setting_type='execution' AND revision=#{revision}")
  int save(String owner, long revision, String limits);

  @Insert(
      "INSERT INTO agent_idempotency_operations(owner_id,scope,scope_key,operation_id,receipt) VALUES(#{owner},'execution_settings','',#{operation},CAST(#{receipt} AS jsonb))")
  void record(String owner, String operation, String receipt);

  @Select(
      "SELECT value::text FROM agent_account_settings WHERE owner_id=#{owner} AND setting_type='execution'")
  String requested(String owner);

  @Update(
      "UPDATE agent_tasks SET attributes=jsonb_set(attributes,'{executionPolicies}',COALESCE(attributes->'executionPolicies','{}'::jsonb)||jsonb_build_object(CAST(#{epoch} AS text),CAST(#{snapshot} AS jsonb)),true) WHERE owner_id=#{owner} AND id=#{task} AND NOT jsonb_exists(COALESCE(attributes->'executionPolicies','{}'::jsonb),CAST(#{epoch} AS text))")
  int insert(String owner, String task, int epoch, String snapshot);

  @Select(
      "SELECT (attributes->'executionPolicies'->CAST(#{epoch} AS text))::text FROM agent_tasks WHERE owner_id=#{owner} AND id=#{task}")
  String find(String owner, String task, int epoch);
}
