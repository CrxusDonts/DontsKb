CREATE TABLE agent_model_providers (
  id varchar(36) PRIMARY KEY,
  owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
  name varchar(80) NOT NULL,
  current_version_id varchar(36) NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  archived boolean NOT NULL DEFAULT false,
  UNIQUE (id, owner_id)
);
CREATE TABLE agent_model_provider_versions (
  id varchar(36) PRIMARY KEY,
  owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
  provider_id varchar(36) NOT NULL,
  api_style varchar(16) NOT NULL CHECK (api_style IN ('responses', 'gemini')),
  base_url varchar(2048) NOT NULL,
  credential text NOT NULL,
  credential_binding varchar(36) NOT NULL,
  use_proxy boolean NOT NULL,
  UNIQUE (id, owner_id),
  UNIQUE (id, owner_id, provider_id),
  FOREIGN KEY (provider_id, owner_id) REFERENCES agent_model_providers(id, owner_id)
);
CREATE TEMPORARY TABLE model_provider_migration ON COMMIT DROP AS
SELECT v.id AS version_id, v.owner_id, COALESCE(pv.profile_id, gen_random_uuid()::text) AS provider_id,
       pv.profile_id IS NULL AS orphan
FROM agent_model_configuration_versions v
LEFT JOIN agent_model_profile_versions pv ON pv.version_id=v.id AND pv.owner_id=v.owner_id;
INSERT INTO agent_model_providers(id,owner_id,name,current_version_id,revision,archived)
SELECT p.id,p.owner_id,p.name,p.current_version_id,1,p.archived FROM agent_model_profiles p;
INSERT INTO agent_model_providers(id,owner_id,name,current_version_id,revision,archived)
SELECT m.provider_id,m.owner_id,'历史模型',m.version_id,1,true FROM model_provider_migration m WHERE m.orphan;
INSERT INTO agent_model_provider_versions(id,owner_id,provider_id,api_style,base_url,credential,credential_binding,use_proxy)
SELECT v.id,v.owner_id,m.provider_id,'responses',v.base_url,v.credential,v.id,false
FROM agent_model_configuration_versions v JOIN model_provider_migration m ON m.version_id=v.id AND m.owner_id=v.owner_id;
ALTER TABLE agent_model_providers ADD CONSTRAINT agent_model_provider_current_fk FOREIGN KEY (current_version_id,owner_id,id) REFERENCES agent_model_provider_versions(id,owner_id,provider_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE agent_model_configuration_versions ADD COLUMN provider_version_id varchar(36);
UPDATE agent_model_configuration_versions SET provider_version_id=id;
ALTER TABLE agent_model_configuration_versions ALTER COLUMN provider_version_id SET NOT NULL;
ALTER TABLE agent_model_configuration_versions ADD CONSTRAINT model_provider_version_fk FOREIGN KEY (provider_version_id,owner_id) REFERENCES agent_model_provider_versions(id,owner_id);
ALTER TABLE agent_model_configuration_versions DROP COLUMN base_url, DROP COLUMN credential;
ALTER TABLE agent_model_profiles ADD COLUMN provider_id varchar(36);
UPDATE agent_model_profiles SET provider_id=id;
ALTER TABLE agent_model_profiles ALTER COLUMN provider_id SET NOT NULL;
ALTER TABLE agent_model_profiles ADD CONSTRAINT agent_model_profiles_provider_fk FOREIGN KEY (provider_id,owner_id) REFERENCES agent_model_providers(id,owner_id);
ALTER TABLE model_connections DROP CONSTRAINT model_connections_provider_check;
ALTER TABLE model_connections ADD CONSTRAINT model_connections_provider_check CHECK (provider IN ('openai-compatible','gemini'));
CREATE TABLE agent_model_provider_operations (
 owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id), operation_id varchar(36) NOT NULL,
 request_hash text NOT NULL, receipt jsonb NOT NULL, PRIMARY KEY(owner_id,operation_id)
);

-- 旧回执保留原指纹和可重放结果，删除不再属于模型视图的连接字段。
UPDATE agent_model_profile_operations
SET receipt = (receipt #- '{result,baseUrl}') #- '{result,hasApiKey}'
WHERE jsonb_typeof(receipt->'result') = 'object';
UPDATE agent_model_profile_operations o
SET receipt = jsonb_set(o.receipt, '{result,providerId}', to_jsonb(p.provider_id), true)
FROM agent_model_profiles p
WHERE p.owner_id=o.owner_id AND p.id=o.receipt->'result'->>'id';
