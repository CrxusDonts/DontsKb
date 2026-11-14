-- 正式资产仍不可变；临时运行字节不进入备份的assets清单。
ALTER TABLE assets ALTER COLUMN object_key TYPE varchar(512);
CREATE TABLE asset_placements (
 asset_id varchar(36) PRIMARY KEY,
 owner_id varchar(36) NOT NULL,
 placement jsonb NOT NULL,
 FOREIGN KEY(asset_id,owner_id) REFERENCES assets(id,owner_id)
);
CREATE TABLE asset_ephemeral_objects (
 id varchar(36) PRIMARY KEY,
 owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
 operation_id varchar(36) NOT NULL,
 object_key varchar(512) NOT NULL UNIQUE,
 file_name varchar(255) NOT NULL,
 content_type varchar(127) NOT NULL,
 state varchar(16) NOT NULL CHECK(state IN ('stored','expired')),
 size_bytes bigint NOT NULL CHECK(size_bytes BETWEEN 0 AND 6291456),
 sha256 varchar(64) NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 expired_operation_id varchar(36),
 expired_at timestamptz,
 UNIQUE(owner_id,operation_id),
 UNIQUE(id,owner_id)
);
CREATE TABLE asset_ephemeral_expirations (
 owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
 operation_id varchar(36) NOT NULL,
 temporary_id varchar(36) NOT NULL REFERENCES asset_ephemeral_objects(id),
 requested_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,operation_id)
);
