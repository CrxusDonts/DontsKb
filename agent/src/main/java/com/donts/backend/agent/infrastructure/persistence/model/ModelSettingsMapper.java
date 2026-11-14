package com.donts.backend.agent.infrastructure.persistence.model;

import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import org.apache.ibatis.annotations.*;

/**
 * 配置头锁、不可变版本及原操作结果；不持有任何明文Key。
 */
@Mapper
public interface ModelSettingsMapper {
  @Insert(
      "INSERT INTO agent_model_settings(owner_id,revision) VALUES(#{owner},0) ON CONFLICT DO NOTHING")
  void initialize(String owner);

  @Select("SELECT revision FROM agent_model_settings WHERE owner_id=#{owner} FOR UPDATE")
  long lock(String owner);

  @Select(
      "SELECT v.id,v.owner_id,v.revision,v.base_url,v.model_name,v.enabled,v.credential,v.reasoning_summary FROM agent_model_configuration_versions v JOIN agent_model_settings s ON s.current_id=v.id AND s.owner_id=v.owner_id WHERE s.owner_id=#{owner}")
  ModelConfiguration current(String owner);

  @Select(
      "SELECT id,owner_id,revision,base_url,model_name,enabled,credential,reasoning_summary FROM agent_model_configuration_versions WHERE owner_id=#{owner} AND id=#{id}")
  ModelConfiguration find(@Param("owner") String owner, @Param("id") String id);

  @Select(
      "SELECT receipt::text FROM agent_model_settings_operations WHERE owner_id=#{owner} AND operation_id=#{operation}")
  String operation(@Param("owner") String owner, @Param("operation") String operation);

  @Insert(
      "INSERT INTO model_connections(id,provider,endpoint,credential_ref) VALUES(#{id},'openai-compatible',#{baseUrl},'user-model:' || #{id})")
  void connection(ModelConfiguration value);

  @Insert(
      "INSERT INTO configured_models(id,connection_id,model_name,config_version) VALUES(#{id},#{id},#{modelName},#{id})")
  void model(ModelConfiguration value);

  @Insert(
      "INSERT INTO agent_model_configuration_versions(id,owner_id,revision,base_url,model_name,enabled,credential,reasoning_summary) VALUES(#{id},#{ownerId},#{revision},#{baseUrl},#{modelName},#{enabled},#{credential},#{reasoningSummary})")
  void insert(ModelConfiguration value);

  @Update(
      "UPDATE agent_model_settings SET revision=#{revision},current_id=#{id} WHERE owner_id=#{ownerId} AND revision=#{revision}-1")
  int publish(ModelConfiguration value);

  @Insert(
      "INSERT INTO agent_model_settings_operations(owner_id,operation_id,receipt) VALUES(#{owner},#{operation},CAST(#{json} AS jsonb))")
  void record(
      @Param("owner") String owner,
      @Param("operation") String operation,
      @Param("json") String json);
}
