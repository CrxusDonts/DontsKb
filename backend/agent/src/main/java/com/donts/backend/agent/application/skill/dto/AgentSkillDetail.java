package com.donts.backend.agent.application.skill.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 技能完整详情（含完整 SKILL.md 与附带文件正文）。
 *
 * @param id 技能稳定标识（builtin:<name> 或用户 UUID）
 * @param name 技能名称
 * @param description 技能简介
 * @param builtin 是否为内置只读技能
 * @param enabled 对当前账号是否启用
 * @param sourceKind 技能来源类型编码
 * @param sourceRef 可选来源参考
 * @param fileCount 附带文件数量
 * @param skillMd 完整 SKILL.md 正文
 * @param files 附带文件完整列表
 * @param revision 乐观锁修订号
 * @param createdAt 创建时刻（内置技能为 null）
 * @param updatedAt 最近更新时刻（内置技能为 null）
 */
@Builder(toBuilder = true)
@JsonInclude(JsonInclude.Include.ALWAYS)
public record AgentSkillDetail(
    String id,
    String name,
    String description,
    boolean builtin,
    boolean enabled,
    String sourceKind,
    String sourceRef,
    int fileCount,
    String skillMd,
    List<AgentSkillFile> files,
    long revision,
    Instant createdAt,
    Instant updatedAt) {
  public AgentSkillDetail {
    files = files == null ? List.of() : List.copyOf(files);
  }

  /** 投影为列表摘要视图。 */
  public AgentSkillSummary summary() {
    List<AgentSkillFileSummary> fileSummaries =
        files.stream().map(AgentSkillFile::summary).toList();
    return AgentSkillSummary.builder()
        .id(id)
        .name(name)
        .description(description)
        .builtin(builtin)
        .enabled(enabled)
        .sourceKind(sourceKind)
        .sourceRef(sourceRef)
        .fileCount(fileCount)
        .files(fileSummaries)
        .revision(revision)
        .createdAt(createdAt)
        .updatedAt(updatedAt)
        .build();
  }
}
