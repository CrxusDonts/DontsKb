-- Expand Agent Skills column and check-constraint limits for real-world multi-file GitHub skills
-- (e.g. skills with longer descriptions and hundreds of reference, template, or script files).

alter table public.agent_skills
  alter column description type varchar(2048);

alter table public.agent_skills
  drop constraint agent_skills_skill_md_size,
  add constraint agent_skills_skill_md_size check (octet_length(skill_md) <= 524288);

alter table public.agent_skills
  drop constraint agent_skills_files_json_size,
  add constraint agent_skills_files_json_size check (octet_length(files_json::text) <= 16777216);
