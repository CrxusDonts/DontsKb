package com.donts.backend.agent.application.skill.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/**
 * 远程链接或 GitHub 仓库解析预览结果。
 *
 * @param sourceType 来源识别类型（github_repo、zip_url 或 direct_url）
 * @param canonicalUrl 规范化后的源地址
 * @param skills 发现的技能候选列表
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record AgentSkillUrlInspection(
    String sourceType, String canonicalUrl, List<AgentSkillUrlCandidate> skills) {
  public AgentSkillUrlInspection {
    skills = skills == null ? List.of() : List.copyOf(skills);
  }
}
