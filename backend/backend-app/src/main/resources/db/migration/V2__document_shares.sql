-- 文章私密链接分享表：单篇文章独立只读分享，与个人博客发布解耦，不跨模块外键至 knowledge 物理表。

CREATE TABLE public.document_shares (
    id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    document_id character varying(36) NOT NULL,
    token character varying(64) NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    expires_at timestamp with time zone,
    revision bigint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT document_shares_pkey PRIMARY KEY (id),
    CONSTRAINT document_shares_owner_document_unique UNIQUE (owner_id, document_id),
    CONSTRAINT document_shares_token_unique UNIQUE (token),
    CONSTRAINT document_shares_token_format CHECK (((token)::text ~ '^[A-Za-z0-9_-]{32,64}$'::text)),
    CONSTRAINT document_shares_revision_positive CHECK ((revision > 0)),
    CONSTRAINT document_shares_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id) ON DELETE CASCADE
);

CREATE INDEX document_shares_owner_updated_idx
    ON public.document_shares USING btree (owner_id, updated_at DESC, id ASC);
