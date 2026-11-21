package com.donts.backend.agent.application.skill.port;

import com.donts.backend.agent.application.skill.dto.AgentSkillSummary;
import com.donts.backend.agent.application.skill.dto.StoredAgentSkill;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/** 用户自定义技能与内置技能启用偏好的持久化端口。 */
public interface AgentSkillStore {
  List<StoredAgentSkill> listByOwner(String ownerId);

  /** 仅投影用户自定义技能的元数据与附带文件摘要（不含 skill_md 与附带文件正文）。 */
  List<AgentSkillSummary> listSummariesByOwner(String ownerId);

  Optional<StoredAgentSkill> findById(String ownerId, String id);

  Optional<StoredAgentSkill> findByName(String ownerId, String name);

  int countByOwner(String ownerId);

  /** 在当前事务内获取账号级技能写入锁；账号不存在或不可用时返回 false。 */
  default boolean lockOwner(String ownerId) {
    return true;
  }

  /** 插入新用户技能；同账号重名冲突时返回 false。 */
  boolean insert(StoredAgentSkill skill);

  /** 按乐观锁修订号更新用户技能；修订号不匹配或记录不存在时返回 false。 */
  boolean update(StoredAgentSkill skill, long expectedRevision);

  /** 切换用户技能的启用状态；记录不存在时返回 false。 */
  boolean updateEnabled(String ownerId, String id, boolean enabled, Instant updatedAt);

  /** 删除用户技能；记录不存在时返回 false。 */
  boolean delete(String ownerId, String id);

  /** 查询当前账号全部内置技能的启用覆盖偏好（skillId -> enabled）。 */
  Map<String, Boolean> findPreferences(String ownerId);

  /** 写入或更新当前账号对指定内置技能的启用偏好。 */
  void upsertPreference(String ownerId, String skillId, boolean enabled, Instant updatedAt);
}
