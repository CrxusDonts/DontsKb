package com.donts.backend.agent.infrastructure.persistence.skill;

import com.donts.backend.agent.application.skill.dto.AgentSkillSummary;
import com.donts.backend.agent.application.skill.dto.StoredAgentSkill;
import com.donts.backend.agent.application.skill.port.AgentSkillStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.OwnerLockApi;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Repository;

/** 用户自定义技能与内置技能偏好的 MyBatis 存储适配器。 */
@Repository
public class MybatisAgentSkillStore implements AgentSkillStore {
  /** 允许的 file_manifest 序列化 UTF-8 字节上限（256 KiB，对齐 V2 CHECK 约束）。 */
  private static final int MAX_FILE_MANIFEST_BYTES = 262_144;

  /** 账号级咨询锁作用域。 */
  private static final String LOCK_SCOPE = "agent.skill";

  /** SQL 映射器。 */
  private final AgentSkillMapper mapper;

  /** 可选账号存在性与事务级咨询锁契约。 */
  private final OwnerLockApi ownerLocks;

  public MybatisAgentSkillStore(AgentSkillMapper mapper) {
    this(mapper, null);
  }

  @Autowired
  public MybatisAgentSkillStore(AgentSkillMapper mapper, OwnerLockApi ownerLocks) {
    this.mapper = mapper;
    this.ownerLocks = ownerLocks;
  }

  @Override
  public boolean lockOwner(String ownerId) {
    if (ownerLocks == null) {
      return true;
    }
    return ownerLocks.lockOwner(LOCK_SCOPE, ownerId);
  }

  @Override
  public List<StoredAgentSkill> listByOwner(String ownerId) {
    return mapper.listByOwner(ownerId).stream().map(AgentSkillRow::toStored).toList();
  }

  @Override
  public List<AgentSkillSummary> listSummariesByOwner(String ownerId) {
    return mapper.listSummariesByOwner(ownerId).stream().map(AgentSkillRow::toSummary).toList();
  }

  @Override
  public Optional<StoredAgentSkill> findById(String ownerId, String id) {
    return Optional.ofNullable(mapper.findById(ownerId, id)).map(AgentSkillRow::toStored);
  }

  @Override
  public Optional<StoredAgentSkill> findByName(String ownerId, String name) {
    return Optional.ofNullable(mapper.findByName(ownerId, name)).map(AgentSkillRow::toStored);
  }

  @Override
  public int countByOwner(String ownerId) {
    return mapper.countByOwner(ownerId);
  }

  @Override
  public boolean insert(StoredAgentSkill skill) {
    String fileManifest = encodeBoundedManifest(skill);
    try {
      return mapper.insert(
              skill.id(),
              skill.ownerId(),
              skill.name(),
              skill.description(),
              skill.skillMd(),
              fileManifest,
              skill.bundleAssetId(),
              skill.bundleSha256(),
              skill.bundleSize(),
              skill.enabled(),
              skill.sourceKind(),
              skill.sourceRef(),
              skill.revision(),
              skill.createdAt(),
              skill.updatedAt())
          == 1;
    } catch (DuplicateKeyException duplicate) {
      return false;
    }
  }

  @Override
  public boolean update(StoredAgentSkill skill, long expectedRevision) {
    String fileManifest = encodeBoundedManifest(skill);
    try {
      return mapper.update(
              skill.ownerId(),
              skill.id(),
              skill.name(),
              skill.description(),
              skill.skillMd(),
              fileManifest,
              skill.bundleAssetId(),
              skill.bundleSha256(),
              skill.bundleSize(),
              skill.enabled(),
              skill.revision(),
              expectedRevision,
              skill.updatedAt())
          == 1;
    } catch (DuplicateKeyException duplicate) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  private static String encodeBoundedManifest(StoredAgentSkill skill) {
    String manifestJson = JsonUtils.toJson(skill.fileManifest());
    if (manifestJson.getBytes(StandardCharsets.UTF_8).length > MAX_FILE_MANIFEST_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    return manifestJson;
  }

  @Override
  public boolean updateEnabled(String ownerId, String id, boolean enabled, Instant updatedAt) {
    return mapper.updateEnabled(ownerId, id, enabled, updatedAt) == 1;
  }

  @Override
  public boolean delete(String ownerId, String id) {
    return mapper.delete(ownerId, id) == 1;
  }

  @Override
  public Map<String, Boolean> findPreferences(String ownerId) {
    Map<String, Boolean> preferences = new LinkedHashMap<>();
    for (AgentSkillPreferenceRow row : mapper.findPreferences(ownerId)) {
      preferences.put(row.skillId(), row.enabled());
    }
    return Map.copyOf(preferences);
  }

  @Override
  public void upsertPreference(String ownerId, String skillId, boolean enabled, Instant updatedAt) {
    mapper.upsertPreference(ownerId, skillId, enabled, updatedAt);
  }
}
