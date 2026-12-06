package com.donts.backend.agent.infrastructure.persistence.model;

import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.dto.ModelProviderRecord;
import java.util.List;
import org.apache.ibatis.annotations.*;

@Mapper
public interface ModelProfileMapper {
  @Insert(
      "INSERT INTO agent_account_settings(owner_id,setting_type,value,revision) VALUES(#{owner},'model_catalog','{\"defaultSource\":null,\"defaultProfileId\":null}'::jsonb,0) ON CONFLICT(owner_id,setting_type) DO NOTHING")
  void initializeCatalog(String owner);

  @Select(
      "SELECT revision FROM agent_account_settings WHERE owner_id=#{owner} AND setting_type='model_catalog' FOR UPDATE")
  long lockCatalog(String owner);

  @Select("SELECT count(*) FROM agent_model_profiles WHERE owner_id=#{owner} AND NOT archived")
  int activeCount(String owner);

  @Select(
      "SELECT COALESCE(MAX(configuration_revision),0)+1 FROM agent_model_profile_versions WHERE owner_id=#{owner}")
  long nextConfigurationRevision(String owner);

  @Select(
      "SELECT value::text FROM agent_account_settings WHERE owner_id=#{owner} AND setting_type='model_catalog'")
  String headJson(String owner);

  @Select(
      "SELECT receipt::text FROM agent_idempotency_operations WHERE owner_id=#{owner} AND scope='model_catalog_cursor' AND scope_key='' AND operation_id=#{cursor} AND (receipt->>'expiresAt')::timestamptz>clock_timestamp()")
  String cursorJson(String owner, String cursor);

  @Insert(
      "INSERT INTO agent_idempotency_operations(owner_id,scope,scope_key,operation_id,receipt) VALUES(#{owner},'model_catalog_cursor','',#{cursor},CAST(#{receipt} AS jsonb))")
  void insertCursor(String owner, String cursor, String receipt);

  @Select(
      "SELECT p.id FROM agent_model_profiles p WHERE p.owner_id=#{owner} AND NOT p.archived AND (#{after}::text IS NULL OR p.id>#{after}) ORDER BY p.id LIMIT #{limit}")
  List<String> listIds(String owner, String after, int limit);

  @Select(
      "SELECT jsonb_build_object('id',p.id,'revision',p.revision,'configurationVersionId',v.version_id,'name',p.name,'providerId',p.provider_id,'modelName',v.model_name,'enabled',v.enabled,'archived',p.archived,'reasoningSummary',v.reasoning_summary,'options',v.options,'supportedEfforts',v.supported_efforts,'supportsVision',v.supports_vision)::text FROM agent_model_profiles p JOIN agent_model_profile_versions v ON v.version_id=p.current_version_id AND v.owner_id=p.owner_id WHERE p.owner_id=#{owner} AND p.id=#{profile}")
  String find(String owner, String profile);

  @Select(
      "SELECT pv_provider.api_style FROM agent_model_profiles p JOIN agent_model_profile_versions v ON v.version_id=p.current_version_id AND v.owner_id=p.owner_id JOIN agent_model_provider_versions pv_provider ON pv_provider.id=v.provider_version_id AND pv_provider.owner_id=v.owner_id WHERE p.owner_id=#{owner} AND p.id=#{profile}")
  String findApiStyle(String owner, String profile);

  @Select(
      "SELECT v.version_id AS id,v.owner_id,v.configuration_revision AS revision,p.base_url,v.model_name,v.enabled,p.credential,v.reasoning_summary,p.api_style,p.use_proxy,v.provider_version_id,p.credential_binding FROM agent_model_profile_versions v JOIN agent_model_provider_versions p ON p.id=v.provider_version_id AND p.owner_id=v.owner_id WHERE v.owner_id=#{owner} AND v.version_id=#{version}")
  ModelConfiguration configuration(String owner, String version);

  @Select(
      "SELECT receipt::text FROM agent_idempotency_operations WHERE owner_id=#{owner} AND scope='model_profile' AND scope_key='' AND operation_id=#{operation}")
  String operation(String owner, String operation);

  @Insert(
      "INSERT INTO agent_model_profiles(id,owner_id,revision,name,current_version_id,archived,provider_id) VALUES(#{profile.id},#{owner},#{profile.revision},#{profile.name},#{profile.configurationVersionId},#{profile.archived},#{profile.providerId})")
  void profile(String owner, ModelProfileView profile);

  @Update(
      "UPDATE agent_model_profiles SET revision=#{profile.revision},name=#{profile.name},current_version_id=#{profile.configurationVersionId} WHERE owner_id=#{owner} AND id=#{profile.id} AND revision=#{profile.revision}-1 AND NOT archived")
  int updateProfile(String owner, ModelProfileView profile);

  @Insert(
      "INSERT INTO agent_model_profile_versions(version_id,owner_id,profile_id,profile_revision,configuration_revision,model_name,enabled,reasoning_summary,provider_version_id,options,supported_efforts,supports_vision) VALUES(#{configuration.id},#{owner},#{profile.id},#{profile.revision},#{configuration.revision},#{configuration.modelName},#{configuration.enabled},#{configuration.reasoningSummary},#{configuration.providerVersionId},CAST(#{options} AS jsonb),CAST(#{efforts} AS jsonb),CAST(#{profile.supportsVision} AS boolean))")
  void profileVersion(
      String owner,
      ModelProfileView profile,
      ModelConfiguration configuration,
      String options,
      String efforts);

  @Update(
      "UPDATE agent_account_settings SET revision=revision+1,updated_at=clock_timestamp() WHERE owner_id=#{owner} AND setting_type='model_catalog' AND revision=#{revision}")
  int advance(String owner, long revision);

  @Insert(
      "INSERT INTO agent_idempotency_operations(owner_id,scope,scope_key,operation_id,receipt) VALUES(#{owner},'model_profile','',#{operation},CAST(#{receipt} AS jsonb))")
  void record(String owner, String operation, String receipt);

  @Update(
      "UPDATE agent_account_settings SET value=CAST(#{valueJson} AS jsonb),revision=revision+1,updated_at=clock_timestamp() WHERE owner_id=#{owner} AND setting_type='model_catalog' AND revision=#{revision}")
  int selectDefault(String owner, String valueJson, long revision);

  @Update(
      "UPDATE agent_model_profiles SET archived=true,revision=revision+1 WHERE owner_id=#{owner} AND id=#{profile.id} AND revision=#{profile.revision} AND NOT archived")
  int archive(String owner, ModelProfileView profile);

  @Select(
      "SELECT p.id,p.owner_id,p.name,v.api_style,v.base_url,v.credential,v.credential_binding,p.current_version_id,p.revision,v.use_proxy,p.archived FROM agent_model_providers p JOIN agent_model_provider_versions v ON v.id=p.current_version_id AND v.owner_id=p.owner_id WHERE p.owner_id=#{owner} AND p.id=#{id}")
  ModelProviderRecord provider(String owner, String id);

  @Select(
      "SELECT id FROM agent_model_providers WHERE owner_id=#{owner} AND NOT archived ORDER BY id")
  List<String> providerIds(String owner);

  @Select(
      "SELECT id FROM agent_model_profiles WHERE owner_id=#{owner} AND provider_id=#{provider} AND NOT archived ORDER BY id")
  List<String> providerProfileIds(String owner, String provider);

  @Insert(
      "INSERT INTO agent_model_provider_versions(id,owner_id,provider_id,api_style,base_url,credential,credential_binding,use_proxy) VALUES(#{currentVersionId},#{ownerId},#{id},#{apiStyle},#{baseUrl},#{credential},#{credentialBinding},#{useProxy})")
  void insertProviderVersion(ModelProviderRecord provider);

  @Insert(
      "INSERT INTO agent_model_providers(id,owner_id,name,current_version_id,revision,archived) VALUES(#{id},#{ownerId},#{name},#{currentVersionId},#{revision},#{archived})")
  void insertProvider(ModelProviderRecord provider);

  @Update(
      "UPDATE agent_model_providers SET name=#{name},current_version_id=#{currentVersionId},revision=#{revision},archived=#{archived} WHERE owner_id=#{ownerId} AND id=#{id} AND revision=#{revision}-1 AND NOT archived")
  int updateProvider(ModelProviderRecord provider);

  @Select(
      "SELECT fingerprint FROM agent_idempotency_operations WHERE owner_id=#{owner} AND scope='model_provider' AND scope_key='' AND operation_id=#{operation}")
  String providerOperationHash(String owner, String operation);

  @Select(
      "SELECT receipt::text FROM agent_idempotency_operations WHERE owner_id=#{owner} AND scope='model_provider' AND scope_key='' AND operation_id=#{operation}")
  String providerOperationReceipt(String owner, String operation);

  @Insert(
      "INSERT INTO agent_idempotency_operations(owner_id,scope,scope_key,operation_id,fingerprint,receipt) VALUES(#{owner},'model_provider','',#{operation},#{hash},CAST(#{receipt} AS jsonb))")
  void recordProviderOperation(String owner, String operation, String hash, String receipt);
}
