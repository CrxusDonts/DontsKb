-- Capture Engine v2: 彻底重塑收集箱存储模型（不保留旧收集历史数据）。
-- 不触碰 agent_capture_grants 及其他非收集模块表。

DROP TABLE IF EXISTS
    public.capture_tag_links,
    public.capture_tags,
    public.capture_workflow_receipts,
    public.capture_document_previews,
    public.capture_url_previews,
    public.capture_document_links,
    public.capture_creation_receipts,
    public.capture_assets,
    public.captures CASCADE;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1) 收集卡片主表
CREATE TABLE public.captures (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    kind character varying(16) NOT NULL,
    raw_text text NOT NULL,
    source_url text,
    source_hostname text,
    title text,
    pinned boolean DEFAULT false NOT NULL,
    archived boolean DEFAULT false NOT NULL,
    revision bigint DEFAULT 1 NOT NULL,
    trashed_at timestamp with time zone,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT captures_pkey PRIMARY KEY (id),
    CONSTRAINT captures_id_owner_id_key UNIQUE (id, owner_id),
    CONSTRAINT captures_owner_id_fkey FOREIGN KEY (owner_id)
        REFERENCES public.identity_accounts(id),
    CONSTRAINT captures_kind_check CHECK (
        (kind)::text = ANY ((ARRAY['note', 'link', 'quote', 'image'])::text[])
    ),
    CONSTRAINT captures_raw_text_check CHECK (char_length(raw_text) <= 20000),
    CONSTRAINT captures_source_url_check CHECK (
        source_url IS NULL OR char_length(source_url) <= 4096
    ),
    CONSTRAINT captures_title_check CHECK (
        title IS NULL OR char_length(title) <= 300
    ),
    CONSTRAINT captures_revision_check CHECK (revision >= 1)
);

COMMENT ON TABLE public.captures IS '收集箱卡片核心表（Capture Engine v2）';

CREATE INDEX captures_owner_active_stream_idx
    ON public.captures USING btree (owner_id, archived, pinned DESC, created_at DESC, id DESC)
    WHERE trashed_at IS NULL;

CREATE INDEX captures_owner_trashed_idx
    ON public.captures USING btree (owner_id, trashed_at DESC, id DESC)
    WHERE trashed_at IS NOT NULL;

CREATE INDEX captures_owner_source_url_active_idx
    ON public.captures USING btree (owner_id, source_url)
    WHERE trashed_at IS NULL AND source_url IS NOT NULL;

CREATE INDEX captures_owner_kind_active_idx
    ON public.captures USING btree (owner_id, kind, created_at DESC, id DESC)
    WHERE trashed_at IS NULL;

CREATE INDEX captures_raw_text_trgm_idx
    ON public.captures USING gin (lower(raw_text) gin_trgm_ops)
    WHERE trashed_at IS NULL;

CREATE INDEX captures_title_trgm_idx
    ON public.captures USING gin (lower(COALESCE(title, ''::text)) gin_trgm_ops)
    WHERE trashed_at IS NULL;

CREATE INDEX captures_source_hostname_trgm_idx
    ON public.captures USING gin (lower(COALESCE(source_hostname, ''::text)) gin_trgm_ops)
    WHERE trashed_at IS NULL;

-- 2) 收集卡片附件关联（含真实图片宽高）
CREATE TABLE public.capture_assets (
    owner_id character varying(36) NOT NULL,
    capture_id character varying(36) NOT NULL,
    asset_id character varying(36) NOT NULL,
    "position" smallint NOT NULL,
    width integer,
    height integer,
    CONSTRAINT capture_assets_pkey PRIMARY KEY (capture_id, asset_id),
    CONSTRAINT capture_assets_capture_id_position_key UNIQUE (capture_id, "position"),
    CONSTRAINT capture_assets_capture_fkey FOREIGN KEY (capture_id, owner_id)
        REFERENCES public.captures(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT capture_assets_asset_fkey FOREIGN KEY (asset_id, owner_id)
        REFERENCES public.assets(id, owner_id),
    CONSTRAINT capture_assets_position_check CHECK ("position" >= 0 AND "position" < 20),
    CONSTRAINT capture_assets_width_check CHECK (width IS NULL OR width > 0),
    CONSTRAINT capture_assets_height_check CHECK (height IS NULL OR height > 0),
    CONSTRAINT capture_assets_dimensions_check CHECK ((width IS NULL) = (height IS NULL))
);

COMMENT ON TABLE public.capture_assets IS '收集卡片附件引用及解码后的真实图片尺寸';

-- 3) 网页正文快照与封面图任务表
CREATE TABLE public.capture_snapshots (
    capture_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    status character varying(16) NOT NULL,
    origin character varying(16) NOT NULL,
    title text,
    description text,
    site_name text,
    author text,
    cover_asset_id character varying(36),
    cover_width integer,
    cover_height integer,
    cover_image_url text,
    readable_markdown text,
    error_code character varying(64),
    attempts integer DEFAULT 0 NOT NULL,
    lease_owner character varying(64),
    lease_expires_at timestamp with time zone,
    next_attempt_at timestamp with time zone,
    fetched_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT capture_snapshots_pkey PRIMARY KEY (capture_id),
    CONSTRAINT capture_snapshots_capture_fkey FOREIGN KEY (capture_id, owner_id)
        REFERENCES public.captures(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT capture_snapshots_cover_asset_fkey FOREIGN KEY (cover_asset_id, owner_id)
        REFERENCES public.assets(id, owner_id),
    CONSTRAINT capture_snapshots_status_check CHECK (
        (status)::text = ANY ((ARRAY['pending', 'ready', 'failed'])::text[])
    ),
    CONSTRAINT capture_snapshots_origin_check CHECK (
        (origin)::text = ANY ((ARRAY['server', 'extension'])::text[])
    ),
    CONSTRAINT capture_snapshots_title_check CHECK (
        title IS NULL OR char_length(title) <= 300
    ),
    CONSTRAINT capture_snapshots_description_check CHECK (
        description IS NULL OR char_length(description) <= 2000
    ),
    CONSTRAINT capture_snapshots_site_name_check CHECK (
        site_name IS NULL OR char_length(site_name) <= 200
    ),
    CONSTRAINT capture_snapshots_author_check CHECK (
        author IS NULL OR char_length(author) <= 200
    ),
    CONSTRAINT capture_snapshots_cover_url_check CHECK (
        cover_image_url IS NULL OR char_length(cover_image_url) <= 4096
    ),
    CONSTRAINT capture_snapshots_cover_dim_check CHECK (
        (cover_width IS NULL) = (cover_height IS NULL)
        AND (cover_width IS NULL OR (cover_width > 0 AND cover_height > 0))
    ),
    CONSTRAINT capture_snapshots_readable_check CHECK (
        readable_markdown IS NULL OR char_length(readable_markdown) <= 120000
    ),
    CONSTRAINT capture_snapshots_attempts_check CHECK (attempts >= 0),
    CONSTRAINT capture_snapshots_lease_check CHECK (
        (lease_owner IS NULL) = (lease_expires_at IS NULL)
    )
);

COMMENT ON TABLE public.capture_snapshots IS '网页元信息、主文 Markdown 快照与封面图任务（支持服务端抓取与扩展直传）';

CREATE INDEX capture_snapshots_pending_idx
    ON public.capture_snapshots USING btree (next_attempt_at NULLS FIRST, updated_at, capture_id)
    WHERE status = 'pending';

CREATE INDEX capture_snapshots_title_trgm_idx
    ON public.capture_snapshots USING gin (lower(COALESCE(title, ''::text)) gin_trgm_ops)
    WHERE title IS NOT NULL;

CREATE INDEX capture_snapshots_description_trgm_idx
    ON public.capture_snapshots USING gin (lower(COALESCE(description, ''::text)) gin_trgm_ops)
    WHERE description IS NOT NULL;

CREATE INDEX capture_snapshots_readable_trgm_idx
    ON public.capture_snapshots USING gin (lower(COALESCE(readable_markdown, ''::text)) gin_trgm_ops)
    WHERE readable_markdown IS NOT NULL;

-- 4) 后台 AI 理解结果与任务表
CREATE TABLE public.capture_enrichments (
    capture_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    status character varying(16) NOT NULL,
    summary text,
    image_caption text,
    model_name character varying(200),
    error_code character varying(64),
    attempts integer DEFAULT 0 NOT NULL,
    lease_owner character varying(64),
    lease_expires_at timestamp with time zone,
    next_attempt_at timestamp with time zone,
    enriched_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT capture_enrichments_pkey PRIMARY KEY (capture_id),
    CONSTRAINT capture_enrichments_capture_fkey FOREIGN KEY (capture_id, owner_id)
        REFERENCES public.captures(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT capture_enrichments_status_check CHECK (
        (status)::text = ANY ((ARRAY['pending', 'ready', 'skipped', 'failed'])::text[])
    ),
    CONSTRAINT capture_enrichments_summary_check CHECK (
        summary IS NULL OR char_length(summary) <= 2000
    ),
    CONSTRAINT capture_enrichments_image_caption_check CHECK (
        image_caption IS NULL OR char_length(image_caption) <= 2000
    ),
    CONSTRAINT capture_enrichments_attempts_check CHECK (attempts >= 0),
    CONSTRAINT capture_enrichments_lease_check CHECK (
        (lease_owner IS NULL) = (lease_expires_at IS NULL)
    )
);

COMMENT ON TABLE public.capture_enrichments IS '收集卡片异步 AI 摘要与多模态图片理解结果';

CREATE INDEX capture_enrichments_pending_idx
    ON public.capture_enrichments USING btree (next_attempt_at NULLS FIRST, updated_at, capture_id)
    WHERE status = 'pending';

CREATE INDEX capture_enrichments_summary_trgm_idx
    ON public.capture_enrichments USING gin (lower(COALESCE(summary, ''::text)) gin_trgm_ops)
    WHERE summary IS NOT NULL;

CREATE INDEX capture_enrichments_caption_trgm_idx
    ON public.capture_enrichments USING gin (lower(COALESCE(image_caption, ''::text)) gin_trgm_ops)
    WHERE image_caption IS NOT NULL;

-- 5) 标签词表与来源区分链接表
CREATE TABLE public.capture_tags (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    name character varying(50) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT capture_tags_pkey PRIMARY KEY (id),
    CONSTRAINT capture_tags_id_owner_id_key UNIQUE (id, owner_id),
    CONSTRAINT capture_tags_owner_id_fkey FOREIGN KEY (owner_id)
        REFERENCES public.identity_accounts(id),
    CONSTRAINT capture_tags_name_check CHECK (
        char_length(btrim((name)::text)) >= 1
        AND char_length((name)::text) <= 50
        AND (name)::text !~ '[[:cntrl:][:space:]]'
    )
);

COMMENT ON TABLE public.capture_tags IS '账号级收集标签词表（大小写无关唯一）';

CREATE UNIQUE INDEX capture_tags_owner_name_idx
    ON public.capture_tags USING btree (owner_id, lower((name)::text));

CREATE INDEX capture_tags_name_trgm_idx
    ON public.capture_tags USING gin (lower((name)::text) gin_trgm_ops);

CREATE TABLE public.capture_tag_links (
    owner_id character varying(36) NOT NULL,
    capture_id character varying(36) NOT NULL,
    tag_id character varying(36) NOT NULL,
    origin character varying(16) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT capture_tag_links_pkey PRIMARY KEY (owner_id, capture_id, tag_id),
    CONSTRAINT capture_tag_links_capture_fkey FOREIGN KEY (capture_id, owner_id)
        REFERENCES public.captures(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT capture_tag_links_tag_fkey FOREIGN KEY (tag_id, owner_id)
        REFERENCES public.capture_tags(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT capture_tag_links_origin_check CHECK (
        (origin)::text = ANY ((ARRAY['user', 'ai'])::text[])
    )
);

COMMENT ON TABLE public.capture_tag_links IS '收集卡片与标签关联，区分 user 手工标签与 ai 自动标签';

CREATE INDEX capture_tag_links_owner_tag_idx
    ON public.capture_tag_links USING btree (owner_id, tag_id, capture_id);

CREATE INDEX capture_tag_links_owner_capture_idx
    ON public.capture_tag_links USING btree (owner_id, capture_id, origin);

-- 6) flomo 式时间线轻追记
CREATE TABLE public.capture_entries (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    capture_id character varying(36) NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT capture_entries_pkey PRIMARY KEY (id),
    CONSTRAINT capture_entries_id_owner_id_key UNIQUE (id, owner_id),
    CONSTRAINT capture_entries_capture_fkey FOREIGN KEY (capture_id, owner_id)
        REFERENCES public.captures(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT capture_entries_body_check CHECK (
        char_length(btrim(body)) >= 1 AND char_length(body) <= 10000
    )
);

COMMENT ON TABLE public.capture_entries IS '收集卡片的有序轻追记时间线';

CREATE INDEX capture_entries_capture_order_idx
    ON public.capture_entries USING btree (owner_id, capture_id, created_at ASC, id ASC);

CREATE INDEX capture_entries_body_trgm_idx
    ON public.capture_entries USING gin (lower(body) gin_trgm_ops);

-- 7) 幂等创建回执
CREATE TABLE public.capture_creation_receipts (
    owner_id character varying(36) NOT NULL,
    client_operation_id character varying(36) NOT NULL,
    request_hash character varying(64) NOT NULL,
    capture_id character varying(36) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT capture_creation_receipts_pkey PRIMARY KEY (owner_id, client_operation_id),
    CONSTRAINT capture_creation_receipts_owner_id_fkey FOREIGN KEY (owner_id)
        REFERENCES public.identity_accounts(id),
    CONSTRAINT capture_creation_receipts_capture_fkey FOREIGN KEY (capture_id, owner_id)
        REFERENCES public.captures(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT capture_creation_receipts_request_hash_check CHECK (
        (request_hash)::text ~ '^[0-9a-f]{64}$'::text
    )
);

COMMENT ON TABLE public.capture_creation_receipts IS '收集卡片幂等创建回执';
