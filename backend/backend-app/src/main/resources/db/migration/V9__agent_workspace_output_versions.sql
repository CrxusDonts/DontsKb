LOCK TABLE public.agent_workspace_outputs IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE public.agent_workspace_output_versions (
    output_id varchar(36) NOT NULL REFERENCES public.agent_workspace_outputs (id) ON DELETE CASCADE,
    owner_id varchar(36) NOT NULL,
    version integer NOT NULL CHECK (version > 0),
    sandbox_run_id varchar(36) NOT NULL,
    relative_path varchar(256) NOT NULL,
    workspace_path varchar(256) NOT NULL,
    role varchar(16) NOT NULL CHECK (role IN ('output', 'source')),
    file_name varchar(255) NOT NULL,
    content_type varchar(127) NOT NULL,
    size bigint NOT NULL CHECK (size BETWEEN 0 AND 6291456),
    sha256 varchar(64) NOT NULL,
    asset_id varchar(36) NOT NULL,
    source_kind varchar(16) NOT NULL CHECK (source_kind IN ('auto_scan', 'explicit')),
    parent_output_id varchar(36),
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    PRIMARY KEY (output_id, version),
    FOREIGN KEY (asset_id, owner_id) REFERENCES public.assets (id, owner_id)
);

CREATE INDEX agent_workspace_output_versions_asset_idx
    ON public.agent_workspace_output_versions (asset_id, owner_id);

-- Only the current version still has a persisted asset pointer on existing installations.
INSERT INTO public.agent_workspace_output_versions (
    output_id, owner_id, version, sandbox_run_id, relative_path, workspace_path, role, file_name,
    content_type, size, sha256, asset_id, source_kind, parent_output_id, created_at, updated_at
)
SELECT id, owner_id, version, sandbox_run_id, relative_path, workspace_path, role, file_name,
       content_type, size, sha256, asset_id, source_kind, parent_output_id, created_at, updated_at
FROM public.agent_workspace_outputs;

CREATE FUNCTION public.agent_record_workspace_output_version()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.version = OLD.version THEN
            -- Explicit publish may promote the current row with the same bytes.
            IF (NEW.asset_id, NEW.sha256, NEW.size, NEW.content_type)
                IS DISTINCT FROM (OLD.asset_id, OLD.sha256, OLD.size, OLD.content_type) THEN
                RAISE EXCEPTION 'Workspace output version content cannot change'
                    USING ERRCODE = 'check_violation';
            END IF;
            RETURN NULL;
        END IF;
        IF NEW.version <> OLD.version + 1 THEN
            RAISE EXCEPTION 'Workspace output version must advance by one'
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    INSERT INTO public.agent_workspace_output_versions (
        output_id, owner_id, version, sandbox_run_id, relative_path, workspace_path, role, file_name,
        content_type, size, sha256, asset_id, source_kind, parent_output_id, created_at, updated_at
    ) VALUES (
        NEW.id, NEW.owner_id, NEW.version, NEW.sandbox_run_id, NEW.relative_path, NEW.workspace_path,
        NEW.role, NEW.file_name, NEW.content_type, NEW.size, NEW.sha256, NEW.asset_id,
        NEW.source_kind, NEW.parent_output_id, NEW.created_at, NEW.updated_at
    );
    RETURN NULL;
END;
$$;

CREATE TRIGGER agent_record_workspace_output_version
    AFTER INSERT OR UPDATE ON public.agent_workspace_outputs
    FOR EACH ROW EXECUTE FUNCTION public.agent_record_workspace_output_version();
