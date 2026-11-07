package com.donts.backend.agent.infrastructure.persistence.model;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface ModelBindingMapper {
  @Insert(
      "INSERT INTO model_connections(id,provider,endpoint,credential_ref) VALUES(#{id},'openai-compatible',#{endpoint},'server-primary') ON CONFLICT DO NOTHING")
  void connection(String id, String endpoint);

  @Insert(
      "INSERT INTO configured_models(id,connection_id,model_name,config_version) VALUES(#{id},#{connection},#{name},#{version}) ON CONFLICT DO NOTHING")
  void model(String id, String connection, String name, String version);
}
