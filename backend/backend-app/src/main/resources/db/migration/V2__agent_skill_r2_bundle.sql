-- 将 agent_skills 附带文件存储从内联 files_json 迁移为 R2 私有 bundle ZIP 资产 + 轻量 file_manifest 清单。

ALTER TABLE public.agent_skills
    DROP CONSTRAINT agent_skills_files_json_array,
    DROP CONSTRAINT agent_skills_files_json_size,
    DROP COLUMN files_json,
    ADD COLUMN file_manifest jsonb DEFAULT '[]'::jsonb NOT NULL,
    ADD COLUMN bundle_asset_id character varying(36) NOT NULL,
    ADD COLUMN bundle_sha256 character varying(64) NOT NULL,
    ADD COLUMN bundle_size integer NOT NULL,
    ADD CONSTRAINT agent_skills_file_manifest_array CHECK (jsonb_typeof(file_manifest) = 'array'::text),
    ADD CONSTRAINT agent_skills_file_manifest_size CHECK (octet_length(file_manifest::text) <= 262144),
    ADD CONSTRAINT agent_skills_bundle_sha256_check CHECK (bundle_sha256 ~ '^[0-9a-f]{64}$'::text),
    ADD CONSTRAINT agent_skills_bundle_size_check CHECK (bundle_size > 0 AND bundle_size <= 6291456),
    ADD CONSTRAINT agent_skills_bundle_asset_fkey FOREIGN KEY (bundle_asset_id, owner_id) REFERENCES public.assets(id, owner_id);

CREATE INDEX agent_skills_bundle_asset_idx ON public.agent_skills USING btree (owner_id, bundle_asset_id);
