package com.donts.backend.agent.infrastructure.persistence.skill;

import com.donts.backend.agent.application.skill.dto.AgentSkillFileSummary;
import com.donts.backend.agent.application.skill.dto.AgentSkillSummary;
import com.donts.backend.agent.application.skill.dto.StoredAgentSkill;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import java.util.List;
import lombok.Getter;
import lombok.Setter;

/** agent_skills 表的 MyBatis 持久化行映射。 */
@Getter
@Setter
public class AgentSkillRow {
  /** 技能 UUID。 */
  private String id;

  /** 可信账号标识。 */
  private String ownerId;

  /** 技能名称。 */
  private String name;

  /** 技能简介。 */
  private String description;

  /** 完整 SKILL.md 文本。 */
  private String skillMd;

  /** 附带文件元数据清单 JSON 数组文本。 */
  private String fileManifest;

  /** 私有对象存储中的伴生文件 ZIP bundle 资产 ID（0 附带文件时为 null）。 */
  private String bundleAssetId;

  /** 伴生文件 ZIP bundle 的 SHA-256 摘要（0 附带文件时为 null）。 */
  private String bundleSha256;

  /** 伴生文件 ZIP bundle 的字节大小（0 附带文件时为 null）。 */
  private Integer bundleSize;

  /** 是否启用。 */
  private boolean enabled;

  /** 来源类型编码。 */
  private String sourceKind;

  /** 可选来源参考。 */
  private String sourceRef;

  /** 乐观锁修订号。 */
  private long revision;

  /** 创建时刻。 */
  private Instant createdAt;

  /** 最近更新时刻。 */
  private Instant updatedAt;

  /** 投影为应用层不可变技能记录。 */
  public StoredAgentSkill toStored() {
    List<AgentSkillFileSummary> manifest = parseManifest();
    return StoredAgentSkill.builder()
        .id(id)
        .ownerId(ownerId)
        .name(name)
        .description(description)
        .skillMd(skillMd)
        .fileManifest(manifest)
        .bundleAssetId(bundleAssetId)
        .bundleSha256(bundleSha256)
        .bundleSize(bundleSize)
        .enabled(enabled)
        .sourceKind(sourceKind)
        .sourceRef(sourceRef)
        .revision(revision)
        .createdAt(createdAt)
        .updatedAt(updatedAt)
        .build();
  }

  /** 投影为不含 SKILL.md 与附带文件正文的应用层摘要视图。 */
  public AgentSkillSummary toSummary() {
    List<AgentSkillFileSummary> fileSummaries = parseManifest();
    return AgentSkillSummary.builder()
        .id(id)
        .name(name)
        .description(description)
        .builtin(false)
        .enabled(enabled)
        .sourceKind(sourceKind)
        .sourceRef(sourceRef)
        .fileCount(fileSummaries.size())
        .files(fileSummaries)
        .revision(revision)
        .createdAt(createdAt)
        .updatedAt(updatedAt)
        .build();
  }

  private List<AgentSkillFileSummary> parseManifest() {
    return fileManifest == null || fileManifest.isBlank()
        ? List.of()
        : List.of(JsonUtils.fromJson(fileManifest, AgentSkillFileSummary[].class));
  }
}
