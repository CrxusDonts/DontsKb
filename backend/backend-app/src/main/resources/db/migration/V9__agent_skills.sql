-- Agent Skills: user-owned SKILL.md bundles and per-account built-in skill enablement overrides.
-- Legacy agent_code_* tables from V1 are intentionally preserved untouched.

create table public.agent_skills (
  id varchar(36) primary key,
  owner_id varchar(36) not null references public.identity_accounts(id),
  name varchar(64) not null,
  description varchar(512) not null,
  skill_md text not null,
  files_json jsonb not null default '[]'::jsonb,
  enabled boolean not null default true,
  source_kind varchar(24) not null,
  source_ref varchar(512),
  revision bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agent_skills_owner_name_unique unique (owner_id, name),
  constraint agent_skills_name_format check (name ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  constraint agent_skills_description_nonblank check (char_length(btrim(description)) > 0),
  constraint agent_skills_skill_md_size check (octet_length(skill_md) <= 131072),
  constraint agent_skills_files_json_array check (jsonb_typeof(files_json) = 'array'),
  constraint agent_skills_files_json_size check (octet_length(files_json::text) <= 1048576),
  constraint agent_skills_source_kind_valid check (source_kind in ('manual', 'upload_md', 'upload_zip', 'url')),
  constraint agent_skills_revision_positive check (revision > 0)
);

create index agent_skills_owner_updated_idx
  on public.agent_skills (owner_id, updated_at desc);

create table public.agent_skill_preferences (
  owner_id varchar(36) not null references public.identity_accounts(id),
  skill_id varchar(128) not null,
  enabled boolean not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, skill_id)
);
