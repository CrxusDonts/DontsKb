package com.donts.backend.agent.infrastructure.engine.prompt;

import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.infrastructure.engine.AgentTool;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.StringJoiner;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;

/** 工具从受理目录贡献跨工具规则；枚举顺序使相同的目录始终生成相同的前缀。 */
public final class AgentPromptComposer {
  private AgentPromptComposer() {}

  public static String compose(CapabilitySnapshot snapshot) {
    EnumSet<AgentPrompt> guidance = EnumSet.noneOf(AgentPrompt.class);
    Set<String> names = TaskToolCatalog.expected(snapshot);
    for (AgentTool tool : AgentTool.values()) {
      AgentPrompt rule = tool.getGuidance();
      if (rule != null && names.contains(tool.getCode())) {
        guidance.add(rule);
      }
    }
    StringJoiner sections = new StringJoiner("\n\n");
    sections.add(AgentPrompt.CORE.text());
    sections.add(AgentPrompt.INTERACTION.text());
    if (snapshot.readOnly()) {
      sections.add(AgentPrompt.READ_ONLY.text());
    }
    for (AgentPrompt rule : guidance) {
      if (rule == AgentPrompt.SCHEDULE) {
        String zone = snapshot.executionInputs().timeZone();
        sections.add(rule.render(Map.of("device_zone", Objects.requireNonNullElse(zone, "未知"))));
      } else {
        sections.add(rule.text());
      }
    }
    if (snapshot.approvalMode() == ApprovalMode.BYPASS) {
      sections.add(AgentPrompt.APPROVAL_BYPASS.text());
    }
    String skillsSection = renderAvailableSkills(snapshot.skills());
    if (skillsSection != null) {
      sections.add(skillsSection);
    }
    return sections.toString();
  }

  private static String renderAvailableSkills(List<FrozenSkill> skills) {
    if (CollectionUtils.isEmpty(skills)) {
      return null;
    }
    StringBuilder builder = new StringBuilder();
    builder.append("<available_skills>\n");
    for (FrozenSkill skill : skills) {
      if (skill == null || StringUtils.isBlank(skill.name())) {
        continue;
      }
      String desc = StringUtils.stripToEmpty(skill.description());
      builder.append("- ").append(skill.name().strip());
      if (!desc.isEmpty()) {
        builder.append(": ").append(desc);
      }
      builder.append('\n');
    }
    builder.append("</available_skills>");
    return builder.toString();
  }
}
