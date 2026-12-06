package com.donts.backend.agent.infrastructure.persistence.settings;

import java.time.Instant;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** 统一 Agent 账号级受控 KV 配置表的类型常量与通用读写 Mapper。 */
@Mapper
public interface AgentAccountSettingsMapper {
  /** 账号默认审批模式设置类型（0 起步版本号）。 */
  String TYPE_APPROVAL = "approval";

  /** 账号执行策略设置类型（0 起步版本号）。 */
  String TYPE_EXECUTION = "execution";

  /** 账号个人长期记忆开关与水位设置类型（1 起步版本号）。 */
  String TYPE_MEMORY = "memory";

  /** 账号语义检索 Embedding 设置类型（1 起步版本号）。 */
  String TYPE_EMBEDDING = "embedding";

  /** 账号模型目录默认选型设置类型（0 起步版本号）。 */
  String TYPE_MODEL_CATALOG = "model_catalog";

  /** 账号内置技能偏好覆盖设置类型（1 起步版本号）。 */
  String TYPE_SKILL_PREFERENCES = "skill_preferences";

  @Select(
      """
      SELECT owner_id, setting_type, value::text AS value_json, revision, updated_at
      FROM agent_account_settings
      WHERE owner_id = #{ownerId} AND setting_type = #{settingType}
      """)
  AccountSettingRow find(
      @Param("ownerId") String ownerId, @Param("settingType") String settingType);

  @Insert(
      """
      INSERT INTO agent_account_settings(owner_id, setting_type, value, revision)
      VALUES(#{ownerId}, #{settingType}, CAST(#{valueJson} AS jsonb), #{initialRevision})
      ON CONFLICT (owner_id, setting_type) DO NOTHING
      """)
  void initialize(
      @Param("ownerId") String ownerId,
      @Param("settingType") String settingType,
      @Param("valueJson") String valueJson,
      @Param("initialRevision") long initialRevision);

  @Select(
      """
      SELECT revision
      FROM agent_account_settings
      WHERE owner_id = #{ownerId} AND setting_type = #{settingType}
      FOR UPDATE
      """)
  long lock(@Param("ownerId") String ownerId, @Param("settingType") String settingType);

  @Update(
      """
      UPDATE agent_account_settings
      SET value = CAST(#{valueJson} AS jsonb),
          revision = revision + 1,
          updated_at = clock_timestamp()
      WHERE owner_id = #{ownerId}
        AND setting_type = #{settingType}
        AND revision = #{expectedRevision}
      """)
  int update(
      @Param("ownerId") String ownerId,
      @Param("settingType") String settingType,
      @Param("expectedRevision") long expectedRevision,
      @Param("valueJson") String valueJson);

  /**
   * 账号配置 KV 行投影。
   *
   * @param ownerId 账号标识
   * @param settingType 配置类型标识
   * @param valueJson 强类型配置载荷 JSON 字符串
   * @param revision 乐观锁版本号
   * @param updatedAt 最近更新时间
   */
  record AccountSettingRow(
      String ownerId, String settingType, String valueJson, long revision, Instant updatedAt) {}
}
