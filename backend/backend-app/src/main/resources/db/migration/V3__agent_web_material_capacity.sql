ALTER TABLE agent_task_materials DROP CONSTRAINT agent_task_materials_body_check;
ALTER TABLE agent_task_materials DROP CONSTRAINT agent_task_materials_byte_size_check;

ALTER TABLE agent_task_materials ADD CONSTRAINT agent_task_materials_body_check
    CHECK (octet_length(body) <= CASE
        WHEN external_source LIKE 'tavily:extract:%' OR external_source LIKE 'tavily:crawl:%'
        THEN 1048576 ELSE 65536 END);

ALTER TABLE agent_task_materials ADD CONSTRAINT agent_task_materials_byte_size_check
    CHECK (byte_size >= 0 AND byte_size <= CASE
        WHEN external_source LIKE 'tavily:extract:%' OR external_source LIKE 'tavily:crawl:%'
        THEN 1048576 ELSE 65536 END);
