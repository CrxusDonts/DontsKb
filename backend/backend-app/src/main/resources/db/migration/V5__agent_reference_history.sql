-- Separate the recorded versions of the same article or capture.
UPDATE public.agent_conversation_references
SET object_key = object_key || ':r' || COALESCE(ref_json ->> 'revision', '0')
WHERE ref_type IN ('document', 'capture');

CREATE FUNCTION public.agent_index_material_reference(material public.agent_task_materials)
RETURNS void
LANGUAGE sql
AS $$
    INSERT INTO public.agent_conversation_references (
        id, owner_id, conversation_id, ref_type, object_key, source_task_id,
        goal_revision, version_label, title, ref_json, touched_at
    )
    SELECT gen_random_uuid()::text, material.owner_id, task.conversation_id, 'material',
           material.task_id || ':' || material.id, material.task_id,
           0, 'r' || material.revision, COALESCE(NULLIF(left(material.title, 300), ''), material.id),
           jsonb_build_object('refType', 'material', 'sourceTaskId', material.task_id,
                              'materialId', material.id, 'sha256', material.sha256),
           material.last_touched_at
    FROM public.agent_tasks task
    WHERE task.id = material.task_id AND task.owner_id = material.owner_id
    ON CONFLICT (owner_id, conversation_id, ref_type, object_key) DO NOTHING
$$;

CREATE FUNCTION public.agent_index_output_reference(output public.agent_workspace_outputs)
RETURNS void
LANGUAGE sql
AS $$
    INSERT INTO public.agent_conversation_references (
        id, owner_id, conversation_id, ref_type, object_key, source_task_id,
        goal_revision, version_label, title, status, ref_json, touched_at
    )
    SELECT gen_random_uuid()::text, output.owner_id, output.conversation_id, 'output',
           output.id || ':v' || output.version, output.task_id, output.goal_revision,
           'v' || output.version, output.file_name, output.role,
           jsonb_build_object('refType', 'output', 'sourceTaskId', output.task_id,
                              'outputId', output.id, 'version', output.version,
                              'sha256', output.sha256, 'relativePath', output.relative_path),
           output.updated_at
    FROM public.agent_tasks task
    WHERE task.id = output.task_id AND task.owner_id = output.owner_id
      AND task.conversation_id = output.conversation_id
    ON CONFLICT (owner_id, conversation_id, ref_type, object_key) DO UPDATE
    SET title = EXCLUDED.title, status = EXCLUDED.status, ref_json = EXCLUDED.ref_json,
        touched_at = EXCLUDED.touched_at
$$;

-- Index existing rows using the same projections as future writes.
DO $$
BEGIN
    PERFORM public.agent_index_material_reference(material)
    FROM public.agent_task_materials material;
    PERFORM public.agent_index_output_reference(output)
    FROM public.agent_workspace_outputs output;
END
$$;

CREATE FUNCTION public.agent_record_material_reference()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    PERFORM public.agent_index_material_reference(NEW);
    RETURN NULL;
END;
$$;

CREATE FUNCTION public.agent_record_output_reference()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    PERFORM public.agent_index_output_reference(NEW);
    RETURN NULL;
END;
$$;

CREATE TRIGGER agent_record_material_reference
    AFTER INSERT ON public.agent_task_materials
    FOR EACH ROW EXECUTE FUNCTION public.agent_record_material_reference();

CREATE TRIGGER agent_record_output_reference
    AFTER INSERT OR UPDATE OF version, sha256, file_name, role ON public.agent_workspace_outputs
    FOR EACH ROW EXECUTE FUNCTION public.agent_record_output_reference();
