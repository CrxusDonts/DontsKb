-- 账号级 Embedding 语义检索配置与解耦的个人记忆/情景任务 pgvector 向量索引。
-- 生产库若应用角色为非 superuser，需由 admin 预先执行 CREATE EXTENSION IF NOT EXISTS vector;。
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
        CREATE EXTENSION vector;
    END IF;
END $$;

CREATE TABLE public.agent_embedding_settings (
    owner_id character varying(36) NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    provider_id character varying(36),
    model_name character varying(200),
    dimensions integer,
    revision bigint DEFAULT 1 NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT agent_embedding_settings_pkey PRIMARY KEY (owner_id),
    CONSTRAINT agent_embedding_settings_owner_id_fkey
        FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id),
    CONSTRAINT agent_embedding_settings_provider_owner_fkey
        FOREIGN KEY (provider_id, owner_id) REFERENCES public.agent_model_providers(id, owner_id)
        ON DELETE SET NULL (provider_id),
    CONSTRAINT agent_embedding_settings_dimensions_check
        CHECK (dimensions IS NULL OR (dimensions >= 64 AND dimensions <= 4000)),
    CONSTRAINT agent_embedding_settings_revision_check
        CHECK (revision > 0)
);

CREATE TABLE public.agent_embedding_operations (
    owner_id character varying(36) NOT NULL,
    operation_id character varying(36) NOT NULL,
    fingerprint character varying(64) NOT NULL,
    receipt jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT agent_embedding_operations_pkey PRIMARY KEY (owner_id, operation_id),
    CONSTRAINT agent_embedding_operations_owner_id_fkey
        FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id)
);

CREATE TABLE public.agent_memory_embeddings (
    memory_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    content_hash character varying(64) NOT NULL,
    embedding_fingerprint character varying(64) NOT NULL,
    embedding_dim integer NOT NULL,
    embedding vector NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT agent_memory_embeddings_pkey PRIMARY KEY (memory_id),
    CONSTRAINT agent_memory_embeddings_memory_owner_fkey
        FOREIGN KEY (memory_id, owner_id) REFERENCES public.agent_memories(id, owner_id)
        ON DELETE CASCADE,
    CONSTRAINT agent_memory_embeddings_dim_check
        CHECK (embedding_dim >= 64 AND embedding_dim <= 4000)
);

CREATE INDEX agent_memory_embeddings_owner_fp_dim_idx
    ON public.agent_memory_embeddings (owner_id, embedding_fingerprint, embedding_dim);

CREATE INDEX agent_memory_embeddings_hnsw_768_idx
    ON public.agent_memory_embeddings
    USING hnsw ((embedding::halfvec(768)) halfvec_cosine_ops)
    WHERE embedding_dim = 768;

CREATE INDEX agent_memory_embeddings_hnsw_1024_idx
    ON public.agent_memory_embeddings
    USING hnsw ((embedding::halfvec(1024)) halfvec_cosine_ops)
    WHERE embedding_dim = 1024;

CREATE INDEX agent_memory_embeddings_hnsw_1536_idx
    ON public.agent_memory_embeddings
    USING hnsw ((embedding::halfvec(1536)) halfvec_cosine_ops)
    WHERE embedding_dim = 1536;

CREATE INDEX agent_memory_embeddings_hnsw_3072_idx
    ON public.agent_memory_embeddings
    USING hnsw ((embedding::halfvec(3072)) halfvec_cosine_ops)
    WHERE embedding_dim = 3072;

CREATE TABLE public.agent_episode_embeddings (
    task_id character varying(36) NOT NULL,
    owner_id character varying(36) NOT NULL,
    conversation_id character varying(36) NOT NULL,
    content_hash character varying(64) NOT NULL,
    embedding_fingerprint character varying(64) NOT NULL,
    embedding_dim integer NOT NULL,
    embedding vector NOT NULL,
    task_updated_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT agent_episode_embeddings_pkey PRIMARY KEY (task_id),
    CONSTRAINT agent_episode_embeddings_task_owner_fkey
        FOREIGN KEY (task_id, owner_id) REFERENCES public.agent_tasks(id, owner_id)
        ON DELETE CASCADE,
    CONSTRAINT agent_episode_embeddings_dim_check
        CHECK (embedding_dim >= 64 AND embedding_dim <= 4000)
);

CREATE INDEX agent_episode_embeddings_owner_fp_dim_updated_idx
    ON public.agent_episode_embeddings (owner_id, embedding_fingerprint, embedding_dim, task_updated_at DESC);

CREATE INDEX agent_episode_embeddings_hnsw_768_idx
    ON public.agent_episode_embeddings
    USING hnsw ((embedding::halfvec(768)) halfvec_cosine_ops)
    WHERE embedding_dim = 768;

CREATE INDEX agent_episode_embeddings_hnsw_1024_idx
    ON public.agent_episode_embeddings
    USING hnsw ((embedding::halfvec(1024)) halfvec_cosine_ops)
    WHERE embedding_dim = 1024;

CREATE INDEX agent_episode_embeddings_hnsw_1536_idx
    ON public.agent_episode_embeddings
    USING hnsw ((embedding::halfvec(1536)) halfvec_cosine_ops)
    WHERE embedding_dim = 1536;

CREATE INDEX agent_episode_embeddings_hnsw_3072_idx
    ON public.agent_episode_embeddings
    USING hnsw ((embedding::halfvec(3072)) halfvec_cosine_ops)
    WHERE embedding_dim = 3072;
