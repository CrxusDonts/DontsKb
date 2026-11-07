CREATE TABLE assets (
    id varchar(36) PRIMARY KEY,
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
    object_key varchar(160) NOT NULL UNIQUE,
    file_name varchar(255) NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 255),
    content_type varchar(127) NOT NULL,
    size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 0 AND 20971520),
    sha256 varchar(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    state varchar(16) NOT NULL CHECK (state = 'stored'),
    created_at timestamptz NOT NULL
);

CREATE INDEX assets_owner_created_idx ON assets(owner_id, created_at DESC, id);
