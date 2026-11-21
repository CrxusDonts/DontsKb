package com.donts.backend.agent.application.skill.dto;

import java.util.List;

/**
 * 经校验与摘要计算后的规范化技能包内容。
 *
 * @param name YAML frontmatter 中的技能名称
 * @param description YAML frontmatter 中的技能简介
 * @param skillMd 原始 SKILL.md 正文
 * @param files 校验并计算摘要后的附带文件列表
 */
public record ParsedSkillDocument(
    String name, String description, String skillMd, List<AgentSkillFile> files) {
  public ParsedSkillDocument {
    files = files == null ? List.of() : List.copyOf(files);
  }
}
