CREATE TABLE publishing_sites (
    id varchar(36) PRIMARY KEY,
    owner_id varchar(36) NOT NULL UNIQUE REFERENCES identity_accounts(id),
    site_key varchar(100) NOT NULL UNIQUE CHECK (site_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    revision bigint NOT NULL CHECK (revision > 0),
    draft jsonb NOT NULL,
    current_version_id varchar(36),
    UNIQUE (id, owner_id)
);

CREATE TABLE publishing_posts (
    id varchar(36) PRIMARY KEY,
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
    site_id varchar(36) NOT NULL,
    source_document_id varchar(36) NOT NULL,
    revision bigint NOT NULL CHECK (revision > 0),
    metadata jsonb NOT NULL,
    current_version_id varchar(36),
    fixed_slug varchar(100),
    published_at timestamptz,
    UNIQUE (owner_id, source_document_id),
    UNIQUE (site_id, fixed_slug),
    UNIQUE (id, owner_id),
    FOREIGN KEY (site_id, owner_id) REFERENCES publishing_sites(id, owner_id)
);

-- 独立预览保存真实正文/标签/资源与投影，确认后不重新从当前原文拼装快照。
CREATE TABLE publishing_previews (
    id varchar(36) PRIMARY KEY,
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
    site_id varchar(36) NOT NULL,
    post_id varchar(36),
    snapshot jsonb NOT NULL,
    expires_at timestamptz NOT NULL,
    consumed boolean NOT NULL DEFAULT false,
    UNIQUE (id, owner_id),
    FOREIGN KEY (site_id, owner_id) REFERENCES publishing_sites(id, owner_id),
    FOREIGN KEY (post_id, owner_id) REFERENCES publishing_posts(id, owner_id)
);

CREATE TABLE publishing_versions (
    id varchar(36) PRIMARY KEY,
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
    site_id varchar(36) NOT NULL,
    post_id varchar(36),
    version bigint NOT NULL CHECK (version > 0),
    snapshot jsonb NOT NULL,
    search_text text NOT NULL,
    published_at timestamptz NOT NULL,
    UNIQUE (id, owner_id),
    UNIQUE (post_id, version),
    UNIQUE (id, site_id, owner_id),
    UNIQUE (id, post_id, owner_id),
    FOREIGN KEY (site_id, owner_id) REFERENCES publishing_sites(id, owner_id),
    FOREIGN KEY (post_id, owner_id) REFERENCES publishing_posts(id, owner_id)
);
CREATE UNIQUE INDEX publishing_site_versions ON publishing_versions(site_id, version) WHERE post_id IS NULL;
CREATE INDEX publishing_public_posts ON publishing_posts(site_id, published_at, id) WHERE current_version_id IS NOT NULL;

ALTER TABLE publishing_sites ADD CONSTRAINT publishing_sites_current_version_fk
    FOREIGN KEY (current_version_id, id, owner_id) REFERENCES publishing_versions(id, site_id, owner_id);
ALTER TABLE publishing_posts ADD CONSTRAINT publishing_posts_current_version_fk
    FOREIGN KEY (current_version_id, id, owner_id) REFERENCES publishing_versions(id, post_id, owner_id);

CREATE TABLE publishing_preview_assets (
    preview_id varchar(36) NOT NULL,
    owner_id varchar(36) NOT NULL,
    asset_id varchar(36) NOT NULL,
    PRIMARY KEY (preview_id, asset_id),
    FOREIGN KEY (preview_id, owner_id) REFERENCES publishing_previews(id, owner_id),
    FOREIGN KEY (asset_id, owner_id) REFERENCES assets(id, owner_id)
);
CREATE TABLE publishing_version_assets (
    version_id varchar(36) NOT NULL,
    owner_id varchar(36) NOT NULL,
    asset_id varchar(36) NOT NULL,
    public_key varchar(36),
    PRIMARY KEY (version_id, asset_id),
    UNIQUE (version_id, public_key),
    FOREIGN KEY (version_id, owner_id) REFERENCES publishing_versions(id, owner_id),
    FOREIGN KEY (asset_id, owner_id) REFERENCES assets(id, owner_id)
);

CREATE TABLE publishing_operations (
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
    operation_id varchar(36) NOT NULL,
    request_hash varchar(64) NOT NULL,
    receipt jsonb NOT NULL,
    PRIMARY KEY (owner_id, operation_id)
);
