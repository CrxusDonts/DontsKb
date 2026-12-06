package com.donts.backend.agent.infrastructure.persistence.skill;

import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** 用户自定义技能与内置技能偏好的 MyBatis SQL 映射器。 */
@Mapper
public interface AgentSkillMapper {
  /** 标准读取列投影。 */
  String COLUMNS =
      "id, owner_id, name, description, skill_md, file_manifest::text AS file_manifest, "
          + "bundle_asset_id, bundle_sha256, bundle_size, "
          + "enabled, source_kind, source_ref, revision, created_at, updated_at";

  /** 列表与任务冻结使用的轻量摘要列投影（直接读取 file_manifest，不读取 skill_md 与包正文）。 */
  String SUMMARY_COLUMNS =
      "id, owner_id, name, description, file_manifest::text AS file_manifest, "
          + "enabled, source_kind, source_ref, revision, created_at, updated_at";

  @Select(
      "SELECT "
          + COLUMNS
          + " FROM agent_skills WHERE owner_id=#{ownerId} ORDER BY updated_at DESC, id ASC")
  List<AgentSkillRow> listByOwner(String ownerId);

  @Select(
      "SELECT "
          + SUMMARY_COLUMNS
          + " FROM agent_skills WHERE owner_id=#{ownerId} ORDER BY updated_at DESC, id ASC")
  List<AgentSkillRow> listSummariesByOwner(String ownerId);

  @Select("SELECT " + COLUMNS + " FROM agent_skills WHERE owner_id=#{ownerId} AND id=#{id}")
  AgentSkillRow findById(String ownerId, String id);

  @Select("SELECT " + COLUMNS + " FROM agent_skills WHERE owner_id=#{ownerId} AND name=#{name}")
  AgentSkillRow findByName(String ownerId, String name);

  @Select("SELECT count(*) FROM agent_skills WHERE owner_id=#{ownerId}")
  int countByOwner(String ownerId);

  @Insert(
      "INSERT INTO agent_skills("
          + "id, owner_id, name, description, skill_md, file_manifest, "
          + "bundle_asset_id, bundle_sha256, bundle_size, "
          + "enabled, source_kind, source_ref, revision, created_at, updated_at"
          + ") VALUES("
          + "#{id}, #{ownerId}, #{name}, #{description}, #{skillMd}, CAST(#{fileManifest} AS jsonb), "
          + "#{bundleAssetId}, #{bundleSha256}, #{bundleSize}, "
          + "#{enabled}, #{sourceKind}, #{sourceRef}, #{revision}, #{createdAt}, #{updatedAt}"
          + ")")
  int insert(
      String id,
      String ownerId,
      String name,
      String description,
      String skillMd,
      String fileManifest,
      String bundleAssetId,
      String bundleSha256,
      Integer bundleSize,
      boolean enabled,
      String sourceKind,
      String sourceRef,
      long revision,
      Instant createdAt,
      Instant updatedAt);

  @Update(
      "UPDATE agent_skills SET "
          + "name=#{name}, description=#{description}, skill_md=#{skillMd}, "
          + "file_manifest=CAST(#{fileManifest} AS jsonb), "
          + "bundle_asset_id=#{bundleAssetId}, bundle_sha256=#{bundleSha256}, bundle_size=#{bundleSize}, "
          + "enabled=#{enabled}, revision=#{nextRevision}, updated_at=#{updatedAt} "
          + "WHERE owner_id=#{ownerId} AND id=#{id} AND revision=#{expectedRevision}")
  int update(
      String ownerId,
      String id,
      String name,
      String description,
      String skillMd,
      String fileManifest,
      String bundleAssetId,
      String bundleSha256,
      Integer bundleSize,
      boolean enabled,
      long nextRevision,
      long expectedRevision,
      Instant updatedAt);

  @Update(
      "UPDATE agent_skills SET enabled=#{enabled}, updated_at=#{updatedAt} "
          + "WHERE owner_id=#{ownerId} AND id=#{id}")
  int updateEnabled(String ownerId, String id, boolean enabled, Instant updatedAt);

  @Delete("DELETE FROM agent_skills WHERE owner_id=#{ownerId} AND id=#{id}")
  int delete(String ownerId, String id);

  @Select(
      "SELECT value::text FROM agent_account_settings WHERE owner_id=#{ownerId} AND setting_type='skill_preferences'")
  String findPreferencesJson(String ownerId);

  @Insert(
      """
      INSERT INTO agent_account_settings(owner_id, setting_type, value, revision, updated_at)
      VALUES(
        #{ownerId},
        'skill_preferences',
        jsonb_build_object('overrides', jsonb_build_object(CAST(#{skillId} AS text), CAST(#{enabled} AS boolean))),
        1,
        #{updatedAt}
      )
      ON CONFLICT (owner_id, setting_type) DO UPDATE
      SET value = jsonb_set(
            CASE WHEN jsonb_typeof(agent_account_settings.value->'overrides') = 'object'
                 THEN agent_account_settings.value
                 ELSE '{"overrides":{}}'::jsonb END,
            ARRAY['overrides', CAST(#{skillId} AS text)],
            to_jsonb(CAST(#{enabled} AS boolean)),
            true
          ),
          revision = agent_account_settings.revision + 1,
          updated_at = EXCLUDED.updated_at
      """)
  void upsertPreference(String ownerId, String skillId, boolean enabled, Instant updatedAt);
}
