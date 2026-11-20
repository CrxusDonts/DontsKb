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

CREATE UNIQUE INDEX capture_tags_owner_name_idx
    ON public.capture_tags USING btree (owner_id, lower((name)::text));

CREATE TABLE public.capture_tag_links (
    owner_id character varying(36) NOT NULL,
    capture_id character varying(36) NOT NULL,
    tag_id character varying(36) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT capture_tag_links_pkey PRIMARY KEY (owner_id, capture_id, tag_id),
    CONSTRAINT capture_tag_links_capture_fkey FOREIGN KEY (capture_id, owner_id)
        REFERENCES public.captures(id, owner_id) ON DELETE CASCADE,
    CONSTRAINT capture_tag_links_tag_fkey FOREIGN KEY (tag_id, owner_id)
        REFERENCES public.capture_tags(id, owner_id) ON DELETE CASCADE
);

CREATE INDEX capture_tag_links_owner_tag_idx
    ON public.capture_tag_links USING btree (owner_id, tag_id, capture_id);

CREATE INDEX capture_tag_links_owner_capture_idx
    ON public.capture_tag_links USING btree (owner_id, capture_id);

CREATE INDEX captures_owner_source_url_active_idx
    ON public.captures USING btree (owner_id, source_url)
    WHERE trashed_at IS NULL AND source_url IS NOT NULL;
