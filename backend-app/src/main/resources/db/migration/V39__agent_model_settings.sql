-- Immutable owner-scoped model versions; the encryption master key is outside PostgreSQL.
ALTER TABLE model_connections DROP CONSTRAINT model_connections_credential_ref_check;
ALTER TABLE model_connections ADD CONSTRAINT model_connections_credential_ref_check
 CHECK (credential_ref = 'server-primary' OR credential_ref ~ '^user-model:[0-9a-f-]{36}$');

CREATE TABLE agent_model_configuration_versions (
 id varchar(36) PRIMARY KEY REFERENCES configured_models(id),
 owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
 revision bigint NOT NULL CHECK (revision > 0),
 base_url text NOT NULL,
 model_name varchar(200) NOT NULL,
 enabled boolean NOT NULL,
 credential text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (owner_id, revision), UNIQUE (id, owner_id)
);
CREATE TABLE agent_model_settings (
 owner_id varchar(36) PRIMARY KEY REFERENCES identity_accounts(id),
 revision bigint NOT NULL CHECK (revision >= 0),
 current_id varchar(36),
 FOREIGN KEY (current_id, owner_id) REFERENCES agent_model_configuration_versions(id, owner_id)
);
CREATE TABLE agent_model_settings_operations (
 owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
 operation_id varchar(36) NOT NULL,
 receipt jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (owner_id, operation_id)
);
