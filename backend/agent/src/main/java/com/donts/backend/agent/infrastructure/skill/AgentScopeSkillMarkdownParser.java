package com.donts.backend.agent.infrastructure.skill;

import com.donts.backend.agent.application.skill.port.SkillMarkdownParser;
import io.agentscope.core.skill.util.MarkdownSkillParser;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.stereotype.Component;

/**
 * 基于 AgentScope 官方 MarkdownSkillParser 的技能 frontmatter 解析适配器。
 */
@Component
public class AgentScopeSkillMarkdownParser implements SkillMarkdownParser {
  @Override
  public ParsedFrontmatter parse(String markdown) {
    // 1. 委派给官方 AgentScope 解析器，不修改或重打包第三方解析规则。
    MarkdownSkillParser.ParsedMarkdown parsed = MarkdownSkillParser.parse(markdown);
    if (parsed == null || !parsed.hasFrontmatter()) {
      return new ParsedFrontmatter(false, Map.of(), parsed == null ? "" : parsed.getContent());
    }
    // 2. 过滤空键或空值后转为不可变中立 Map，避免 Map.copyOf 因 null 值抛出异常。
    Map<String, Object> raw = parsed.getMetadata();
    Map<String, Object> sanitized = new LinkedHashMap<>();
    if (raw != null) {
      for (Map.Entry<String, Object> entry : raw.entrySet()) {
        if (entry.getKey() != null && entry.getValue() != null) {
          sanitized.put(entry.getKey(), entry.getValue());
        }
      }
    }
    return new ParsedFrontmatter(true, Collections.unmodifiableMap(sanitized), parsed.getContent());
  }
}
