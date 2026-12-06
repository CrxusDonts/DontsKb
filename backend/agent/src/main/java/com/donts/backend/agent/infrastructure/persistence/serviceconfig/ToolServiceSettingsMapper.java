package com.donts.backend.agent.infrastructure.persistence.serviceconfig;

import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceVersion;
import org.apache.ibatis.annotations.*;

@Mapper
public interface ToolServiceSettingsMapper {
  @Insert(
      "INSERT INTO agent_tool_service_settings(owner_id,provider) VALUES(#{owner},#{provider}) ON CONFLICT DO NOTHING")
  void initialize(String owner, String provider);

  @Select(
      "SELECT revision FROM agent_tool_service_settings WHERE owner_id=#{owner} AND provider=#{provider} FOR UPDATE")
  long lock(String owner, String provider);

  @Select(
      "SELECT v.id,v.owner_id,v.provider,v.revision,v.enabled,v.credential,v.template_id,v.allow_internet,v.endpoint_url FROM agent_tool_service_settings s JOIN agent_tool_service_versions v ON v.id=s.current_version_id AND v.owner_id=s.owner_id AND v.provider=s.provider WHERE s.owner_id=#{owner} AND s.provider=#{provider}")
  ToolServiceVersion current(String owner, String provider);

  @Select(
      "SELECT id,owner_id,provider,revision,enabled,credential,template_id,allow_internet,endpoint_url FROM agent_tool_service_versions WHERE owner_id=#{owner} AND provider=#{provider} AND id=#{version}")
  ToolServiceVersion version(String owner, String provider, String version);

  @Insert(
      "INSERT INTO agent_tool_service_versions(id,owner_id,provider,revision,enabled,credential,template_id,allow_internet,endpoint_url) VALUES(#{id},#{ownerId},#{provider},#{revision},#{enabled},#{credential},#{templateId},#{allowInternet},#{endpointUrl})")
  void insert(ToolServiceVersion version);

  @Update(
      "UPDATE agent_tool_service_settings SET revision=#{v.revision},current_version_id=#{v.id} WHERE owner_id=#{v.ownerId} AND provider=#{v.provider} AND revision=#{baseRevision}")
  int advance(ToolServiceVersion v, long baseRevision);

  @Select(
      "SELECT receipt::text FROM agent_idempotency_operations WHERE owner_id=#{owner} AND scope='tool_service' AND scope_key=#{provider} AND operation_id=#{operation}")
  String operation(String owner, String provider, String operation);

  @Insert(
      "INSERT INTO agent_idempotency_operations(owner_id,scope,scope_key,operation_id,receipt) VALUES(#{owner},'tool_service',#{provider},#{operation},CAST(#{receipt} AS jsonb))")
  void record(String owner, String provider, String operation, String receipt);

  @Select(
      "SELECT attributes->'toolServices'->>#{provider} FROM agent_tasks WHERE owner_id=#{owner} AND id=#{task}")
  String taskVersion(String owner, String task, String provider);

  @Update(
      "UPDATE agent_tasks SET attributes=jsonb_set(attributes,'{toolServices}',COALESCE(attributes->'toolServices','{}'::jsonb)||jsonb_build_object(CAST(#{provider} AS text),to_jsonb(CAST(#{version} AS text))),true) WHERE owner_id=#{owner} AND id=#{task} AND NOT jsonb_exists(COALESCE(attributes->'toolServices','{}'::jsonb),CAST(#{provider} AS text))")
  void bind(String owner, String task, String provider, String version);
}
