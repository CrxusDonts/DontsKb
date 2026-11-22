package com.donts.backend.agent.application.skill.dto;

import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 持久化的用户自定义 Agent Skill 记录。
 *
 * @param id 技能 UUID
 * @param ownerId 可信账号标识
 * @param name 技能名称
 * @param description 技能简介
 * @param skillMd 完整 SKILL.md 正文
 * @param fileManifest 附带文件元数据清单（不含正文）
 * @param bundleAssetId 私有对象存储中的技能 ZIP bundle 资产 ID
 * @param bundleSha256 技能 ZIP bundle 的小写十六进制 SHA-256 摘要
 * @param bundleSize 技能 ZIP bundle 的字节大小
 * @param enabled 是否启用
 * @param sourceKind 来源类型编码
 * @param sourceRef 可选来源参考
 * @param revision 乐观锁修订号
 * @param createdAt 创建时刻
 * @param updatedAt 最近更新时刻
 */
@Builder(toBuilder = true)
public record StoredAgentSkill(
    String id,
    String ownerId,
    String name,
    String description,
    String skillMd,
    List<AgentSkillFileSummary> fileManifest,
    String bundleAssetId,
    String bundleSha256,
    int bundleSize,
    boolean enabled,
    String sourceKind,
    String sourceRef,
    long revision,
    Instant createdAt,
    Instant updatedAt) {
  public StoredAgentSkill {
    fileManifest = fileManifest == null ? List.of() : List.copyOf(fileManifest);
  }

  /** 结合解包后的附带文件列表转为公开详情视图。 */
  public AgentSkillDetail detail(List<AgentSkillFile> files) {
    List<AgentSkillFile> safeFiles = files == null ? List.of() : List.copyOf(files);
    return AgentSkillDetail.builder()
        .id(id)
        .name(name)
        .description(description)
        .builtin(false)
        .enabled(enabled)
        .sourceKind(sourceKind)
        .sourceRef(sourceRef)
        .fileCount(safeFiles.size())
        .skillMd(skillMd)
        .files(safeFiles)
        .revision(revision)
        .createdAt(createdAt)
        .updatedAt(updatedAt)
        .build();
  }

  /** 转为公开摘要视图。 */
  public AgentSkillSummary summary() {
    return AgentSkillSummary.builder()
        .id(id)
        .name(name)
        .description(description)
        .builtin(false)
        .enabled(enabled)
        .sourceKind(sourceKind)
        .sourceRef(sourceRef)
        .fileCount(fileManifest.size())
        .files(fileManifest)
        .revision(revision)
        .createdAt(createdAt)
        .updatedAt(updatedAt)
        .build();
  }
}
