-- 同一目标中可同时阅读、引用同一来源的多个修订。已有行的修订号保持不变。
ALTER TABLE agent_conversation_document_reads
    DROP CONSTRAINT agent_conversation_document_reads_pkey,
    ADD PRIMARY KEY (owner_id, task_id, goal_revision, document_id, revision);

ALTER TABLE agent_task_materials
    DROP CONSTRAINT agent_task_materials_task_id_document_id_key;
CREATE UNIQUE INDEX agent_material_document_revision
    ON agent_task_materials (task_id, document_id, revision) WHERE document_id IS NOT NULL;
DROP INDEX agent_material_capture;
CREATE UNIQUE INDEX agent_material_capture_revision
    ON agent_task_materials (task_id, capture_id, revision) WHERE capture_id IS NOT NULL;
