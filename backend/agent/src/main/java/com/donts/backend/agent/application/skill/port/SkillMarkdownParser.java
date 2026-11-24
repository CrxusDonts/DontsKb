package com.donts.backend.agent.application.skill.port;

import java.util.Map;

/**
 * 技能 SKILL.md frontmatter 解析端口，将具体第三方 Markdown/YAML 解析实现隔离在基础设施适配层。
 */
public interface SkillMarkdownParser {
  /**
   * 解析 SKILL.md 原始文本并返回中立的前置元数据与正文结果。
   *
   * @param markdown SKILL.md 原始文本
   * @return 中立解析结果
   */
  ParsedFrontmatter parse(String markdown);

  /**
   * 不含任何框架依赖的 SKILL.md 解析结果。
   *
   * @param hasFrontmatter 是否包含合法 frontmatter 元数据块
   * @param metadata 解析出的键值对映射
   * @param body 去除 frontmatter 后的正文文本
   */
  record ParsedFrontmatter(boolean hasFrontmatter, Map<String, Object> metadata, String body) {
    public ParsedFrontmatter {
      metadata = metadata == null ? Map.of() : Map.copyOf(metadata);
    }
  }
}
