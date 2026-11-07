-- 原始设备挑战与访问凭据永不存PG；挑战仅存摘要，实际会话使用官方Sa-Token Redis存储。
CREATE TABLE identity_device_authorizations (
    id varchar(36) PRIMARY KEY,
    device_hash char(64) NOT NULL UNIQUE CHECK (device_hash ~ '^[a-f0-9]{64}$'),
    user_hash char(64) NOT NULL UNIQUE CHECK (user_hash ~ '^[a-f0-9]{64}$'),
    display_name varchar(200) NOT NULL,
    state varchar(10) NOT NULL CHECK (state IN ('pending', 'approved', 'denied', 'consumed')),
    owner_id varchar(36) REFERENCES identity_accounts(id),
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
    last_polled_at timestamptz,
    CHECK ((state = 'pending' AND owner_id IS NULL) OR (state <> 'pending' AND owner_id IS NOT NULL))
);
CREATE INDEX identity_device_authorizations_expiry ON identity_device_authorizations(expires_at);

CREATE TABLE identity_device_sessions (
    id varchar(36) PRIMARY KEY,
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
    client_name varchar(200) NOT NULL,
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
    revoked_at timestamptz
);
CREATE INDEX identity_device_sessions_owner_time ON identity_device_sessions(owner_id, created_at DESC, id);
