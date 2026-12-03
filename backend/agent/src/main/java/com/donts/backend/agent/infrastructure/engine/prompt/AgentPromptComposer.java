package com.donts.backend.agent.infrastructure.engine.prompt;

import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.infrastructure.engine.AgentTool;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;
import java.util.StringJoiner;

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
    sections.add(AgentPrompt.PERSONAL_AGENT_V2.text());
    for (AgentPrompt rule : guidance) {
      if (rule == AgentPrompt.SCHEDULE) {
        String zone = snapshot.executionInputs().timeZone();
        sections.add(rule.render(Map.of("device_zone", zone == null ? "未知" : zone)));
      } else {
        sections.add(rule.text());
      }
    }
    if (snapshot.approvalMode() == ApprovalMode.BYPASS) {
      sections.add(AgentPrompt.APPROVAL_BYPASS.text());
    }
    return sections.toString();
  }
}
