package com.donts.backend.agent.infrastructure.persistence.material;

import com.donts.backend.agent.application.material.dto.MaterialContent;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 任务冻结材料、附件卸载与跨任务材料回读溯源的专属 MyBatis Mapper。
 */
@Mapper
public interface TaskMaterialMapper {
  @Insert(
      "INSERT INTO agent_task_materials(id,task_id,owner_id,document_id,capture_id,external_source,title,revision,sha256,characters,byte_size,body,asset_id,card_json) VALUES(#{material.metadata.id},#{task},#{owner},#{material.metadata.documentId},#{material.metadata.captureId},#{material.metadata.externalSource},#{material.metadata.title},#{material.metadata.revision},#{material.metadata.sha256},#{material.metadata.characters},#{material.metadata.byteSize},#{material.body},#{material.assetId},CAST(#{cardJson} AS jsonb)) ON CONFLICT DO NOTHING")
  void insertMaterial(String task, String owner, MaterialContent material, String cardJson);

  @Select(
      "SELECT id,task_id,owner_id,document_id,title,revision,sha256,characters,read_characters,byte_size,NULL::text AS body,NULL::text AS asset_id,capture_id,external_source,card_json::text AS card_json FROM agent_task_materials WHERE task_id=#{task} AND owner_id=#{owner} ORDER BY created_at,id LIMIT 21")
  List<MaterialRow> materialViews(String owner, String task);

  @Select(
      "SELECT id,task_id,owner_id,document_id,title,revision,sha256,characters,read_characters,byte_size,body,asset_id,capture_id,external_source,card_json::text AS card_json FROM agent_task_materials WHERE task_id=#{task} AND COALESCE(document_id,'capture:'||capture_id,'external:'||id)=#{sourceId}")
  MaterialRow materialBySource(String task, String sourceId);

  @Select(
      "SELECT id,task_id,owner_id,document_id,title,revision,sha256,characters,read_characters,byte_size,body,asset_id,capture_id,external_source,card_json::text AS card_json FROM agent_task_materials WHERE task_id=#{task} AND id=#{id} AND owner_id=#{owner}")
  MaterialRow materialById(String owner, String task, String id);

  @Update(
      "UPDATE agent_task_materials SET read_characters=GREATEST(read_characters,#{end}),last_touched_at=clock_timestamp() WHERE task_id=#{task} AND id=#{material} AND read_characters>=#{offset} AND #{end}<=characters")
  int recordRead(String task, String material, int offset, int end);

  @Update(
      "UPDATE agent_task_materials SET body=NULL,asset_id=#{asset} WHERE task_id=#{task} AND id=#{material} AND body IS NOT NULL")
  void offloadMaterialBlob(String task, String material, String asset);

  @Insert(
      "INSERT INTO agent_task_material_reads(owner_id,task_id,goal_revision,source_task_id,material_id,max_read_offset,touched_at) VALUES(#{owner},#{task},#{goalRevision},#{sourceTask},#{material},#{maxReadOffset},clock_timestamp()) ON CONFLICT(task_id,goal_revision,source_task_id,material_id) DO UPDATE SET max_read_offset=GREATEST(agent_task_material_reads.max_read_offset,EXCLUDED.max_read_offset),touched_at=clock_timestamp()")
  void upsertCrossTaskRead(
      @Param("owner") String owner,
      @Param("task") String task,
      @Param("goalRevision") long goalRevision,
      @Param("sourceTask") String sourceTask,
      @Param("material") String material,
      @Param("maxReadOffset") int maxReadOffset);

  @Select(
      "SELECT id FROM agent_task_materials WHERE owner_id=#{owner} AND task_id=#{task} AND read_characters>0")
  List<String> ownReadMaterialIds(String owner, String task);

  @Select(
      "SELECT material_id FROM agent_task_material_reads WHERE owner_id=#{owner} AND task_id=#{task} AND goal_revision=#{goalRevision} AND max_read_offset>0")
  List<String> crossTaskReadMaterialIds(String owner, String task, long goalRevision);
}
