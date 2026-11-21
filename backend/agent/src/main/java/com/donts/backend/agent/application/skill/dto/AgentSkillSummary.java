package com.donts.backend.agent.application.skill.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 技能列表与开关响应摘要。
 *
 * @param id 技能稳定标识（builtin:<name> 或用户 UUID）
 * @param name 技能名称（匹配 ^[a-z0-9][a-z0-9_-]{0,63}$）
 * @param description 技能简介
 * @param builtin 是否为内置只读技能
 * @param enabled 对当前账号是否启用
 * @param sourceKind 技能来源类型编码
 * @param sourceRef 可选来源参考（文件名或链接）
 * @param fileCount 附带文件数量
 * @param files 附带文件摘要列表
 * @param revision 乐观锁修订号（内置技能固定为 1）
 * @param createdAt 创建时刻（内置技能为 null）
 * @param updatedAt 最近更新时刻（内置技能为 null）
 */
@Builder(toBuilder = true)
@JsonInclude(JsonInclude.Include.ALWAYS)
public record AgentSkillSummary(
    String id,
    String name,
    String description,
    boolean builtin,
    boolean enabled,
    String sourceKind,
    String sourceRef,
    int fileCount,
    List<AgentSkillFileSummary> files,
    long revision,
    Instant createdAt,
    Instant updatedAt) {
  public AgentSkillSummary {
    files = files == null ? List.of() : List.copyOf(files);
  }
}
