package com.donts.backend.agent.infrastructure.persistence.model;

import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
public interface ModelProfileMapper {
  @Insert(
      "INSERT INTO agent_model_settings(owner_id,revision) VALUES(#{owner},0) ON CONFLICT DO NOTHING")
  void initializeSettings(String owner);

  @Select("SELECT revision FROM agent_model_settings WHERE owner_id=#{owner} FOR UPDATE")
  long lockSettings(String owner);

  @Insert("INSERT INTO agent_model_catalogs(owner_id) VALUES(#{owner}) ON CONFLICT DO NOTHING")
  void initializeCatalog(String owner);

  @Select("SELECT revision FROM agent_model_catalogs WHERE owner_id=#{owner} FOR UPDATE")
  long lockCatalog(String owner);

  @Select("SELECT count(*) FROM agent_model_profiles WHERE owner_id=#{owner} AND NOT archived")
  int activeCount(String owner);

  @Select(
      "SELECT COALESCE(MAX(revision),0)+1 FROM agent_model_configuration_versions WHERE owner_id=#{owner}")
  long nextConfigurationRevision(String owner);

  @Select(
      "SELECT default_source AS source,default_profile_id AS profile_id FROM agent_model_catalogs WHERE owner_id=#{owner}")
  com.donts.backend.agent.application.model.dto.ModelCatalogHead head(String owner);

  @Select(
      "SELECT revision,after_profile_id FROM agent_model_catalog_cursors WHERE owner_id=#{owner} AND id=#{cursor} AND expires_at>clock_timestamp()")
  com.donts.backend.agent.application.model.dto.ModelCatalogCursor cursor(
      String owner, String cursor);

  @Insert(
      "INSERT INTO agent_model_catalog_cursors(id,owner_id,revision,after_profile_id) VALUES(#{cursor},#{owner},#{revision},#{after})")
  void insertCursor(String owner, String cursor, long revision, String after);

  @Select(
      "SELECT p.id FROM agent_model_profiles p WHERE p.owner_id=#{owner} AND NOT p.archived AND (#{after}::text IS NULL OR p.id>#{after}) ORDER BY p.id LIMIT #{limit}")
  List<String> listIds(String owner, String after, int limit);

  @Select(
      "SELECT jsonb_build_object('id',p.id,'revision',p.revision,'configurationVersionId',v.id,'name',p.name,'baseUrl',v.base_url,'modelName',v.model_name,'enabled',v.enabled,'archived',p.archived,'hasApiKey',true,'reasoningSummary',v.reasoning_summary,'options',pv.options,'supportedEfforts',pv.supported_efforts,'supportsVision',pv.supports_vision)::text FROM agent_model_profiles p JOIN agent_model_configuration_versions v ON v.id=p.current_version_id AND v.owner_id=p.owner_id JOIN agent_model_profile_versions pv ON pv.version_id=v.id WHERE p.owner_id=#{owner} AND p.id=#{profile}")
  String find(String owner, String profile);

  @Select(
      "SELECT id,owner_id,revision,base_url,model_name,enabled,credential,reasoning_summary FROM agent_model_configuration_versions WHERE owner_id=#{owner} AND id=#{version}")
  ModelConfiguration configuration(String owner, String version);

  @Select(
      "SELECT receipt::text FROM agent_model_profile_operations WHERE owner_id=#{owner} AND operation_id=#{operation}")
  String operation(String owner, String operation);

  @Insert(
      "INSERT INTO model_connections(id,provider,endpoint,credential_ref) VALUES(#{id},'openai-compatible',#{baseUrl},'user-model:' || #{id})")
  void connection(ModelConfiguration configuration);

  @Insert(
      "INSERT INTO configured_models(id,connection_id,model_name,config_version) VALUES(#{id},#{id},#{modelName},#{id})")
  void model(ModelConfiguration configuration);

  @Insert(
      "INSERT INTO agent_model_configuration_versions(id,owner_id,revision,base_url,model_name,enabled,credential,reasoning_summary) VALUES(#{id},#{ownerId},#{revision},#{baseUrl},#{modelName},#{enabled},#{credential},#{reasoningSummary})")
  void version(ModelConfiguration configuration);

  @Insert(
      "INSERT INTO agent_model_profiles(id,owner_id,revision,name,current_version_id,archived) VALUES(#{profile.id},#{owner},#{profile.revision},#{profile.name},#{profile.configurationVersionId},#{profile.archived})")
  void profile(String owner, ModelProfileView profile);

  @Update(
      "UPDATE agent_model_profiles SET revision=#{profile.revision},name=#{profile.name},current_version_id=#{profile.configurationVersionId} WHERE owner_id=#{owner} AND id=#{profile.id} AND revision=#{profile.revision}-1 AND NOT archived")
  int updateProfile(String owner, ModelProfileView profile);

  @Insert(
      "INSERT INTO agent_model_profile_versions(profile_id,owner_id,version_id,profile_revision,options,supported_efforts,supports_vision) VALUES(#{profile.id},#{owner},#{profile.configurationVersionId},#{profile.revision},CAST(#{options} AS jsonb),CAST(#{efforts} AS jsonb),#{profile.supportsVision})")
  void profileVersion(String owner, ModelProfileView profile, String options, String efforts);

  @Update(
      "UPDATE agent_model_catalogs SET revision=revision+1 WHERE owner_id=#{owner} AND revision=#{revision}")
  int advance(String owner, long revision);

  @Insert(
      "INSERT INTO agent_model_profile_operations(owner_id,operation_id,receipt) VALUES(#{owner},#{operation},CAST(#{receipt} AS jsonb))")
  void record(String owner, String operation, String receipt);

  @Update(
      "UPDATE agent_model_catalogs SET default_source=#{source},default_profile_id=#{profile},revision=revision+1 WHERE owner_id=#{owner} AND revision=#{revision}")
  int selectDefault(String owner, String source, String profile, long revision);

  @Update(
      "UPDATE agent_model_profiles SET archived=true,revision=revision+1 WHERE owner_id=#{owner} AND id=#{profile.id} AND revision=#{profile.revision} AND NOT archived")
  int archive(String owner, ModelProfileView profile);
}
