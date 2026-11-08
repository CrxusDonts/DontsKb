-- 浏览器直传会话独立于内部字节上传；确认前不写入 assets。
CREATE TABLE asset_direct_uploads (
    asset_id varchar(36) PRIMARY KEY,
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
    operation_id varchar(36) NOT NULL,
    prepared jsonb NOT NULL,
    status varchar(16) NOT NULL CHECK (status IN ('pending', 'completed', 'deleting')),
    expires_at timestamptz NOT NULL,
    claimed_at timestamptz,
    UNIQUE (owner_id, operation_id),
    CHECK ((status = 'deleting') = (claimed_at IS NOT NULL))
);

CREATE INDEX asset_direct_uploads_owner_pending_idx
    ON asset_direct_uploads(owner_id, expires_at) WHERE status = 'pending';
CREATE INDEX asset_direct_uploads_cleanup_idx
    ON asset_direct_uploads(expires_at, asset_id) WHERE status <> 'completed';
