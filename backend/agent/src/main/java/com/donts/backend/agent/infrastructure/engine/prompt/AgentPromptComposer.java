package com.donts.backend.agent.infrastructure.engine.prompt;

import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.infrastructure.engine.AgentTool;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 按受理快照确定性选择内置规则；只描述已有能力，不注册工具或授予权限。 */
public final class AgentPromptComposer {
  private AgentPromptComposer() {}

  public static String compose(CapabilitySnapshot snapshot) {
    Set<String> names = TaskToolCatalog.expected(snapshot);
    List<String> sections = new ArrayList<>();
    sections.add(AgentPrompt.PERSONAL_AGENT_V2.text());
    sections.add(AgentPrompt.KNOWLEDGE.text());
    sections.add(AgentPrompt.DOCUMENT.text());
    if (!snapshot.artifactKinds().isEmpty()) {
      String kinds = String.join("、", snapshot.artifactKinds().stream().sorted().toList());
      sections.add(AgentPrompt.DOCUMENT_ARTIFACT.render(Map.of("artifact_kinds", kinds)));
      if (snapshot.artifactKinds().contains("html")) {
        sections.add(AgentPrompt.DOCUMENT_ARTIFACT_HTML.text());
      }
      List<String> graphics =
          snapshot.artifactKinds().stream().filter(kind -> !"html".equals(kind)).sorted().toList();
      if (!graphics.isEmpty()) {
        sections.add(
            AgentPrompt.DOCUMENT_ARTIFACT_VISUAL.render(
                Map.of("graphic_kinds", String.join("、", graphics))));
      }
    }
    sections.add(AgentPrompt.CAPTURE_CAPABILITY.text());
    if (names.contains(AgentTool.REQUEST_MCP_ACCESS.getCode())) {
      sections.add(AgentPrompt.CONNECTION_ACCESS.text());
    }
    if (names.contains(AgentTool.QUERY_CONNECTION.getCode())) {
      sections.add(AgentPrompt.CONNECTION_READ.text());
    }
    if (names.contains(AgentTool.PREPARE_CONNECTION_ACTION.getCode())) {
      sections.add(AgentPrompt.CONNECTION_WRITE.text());
    }
    if (names.contains(AgentTool.TAVILY_SEARCH.getCode())) {
      sections.add(AgentPrompt.TAVILY.text());
    }
    if (snapshot.sandboxEnabled()) {
      sections.add(AgentPrompt.SANDBOX.text());
    }
    if (!snapshot.skills().isEmpty()) {
      sections.add(AgentPrompt.AGENT_SKILLS.text());
    }
    if (names.contains(AgentTool.ASK_USER.getCode())) {
      sections.add(AgentPrompt.USER_INPUT.text());
    }
    if (names.contains(AgentTool.MEMORY_SAVE.getCode())) {
      sections.add(AgentPrompt.LAYERED_MEMORY.text());
    }
    if (names.contains(AgentTool.MANAGE_SCHEDULE.getCode())) {
      String zone = snapshot.executionInputs().timeZone();
      sections.add(AgentPrompt.SCHEDULE.render(Map.of("device_zone", zone == null ? "未知" : zone)));
    }
    if (names.contains(AgentTool.DELEGATE_TASKS.getCode())) {
      sections.add(AgentPrompt.DELEGATION.text());
    }
    sections.add(AgentPrompt.RESULT_RECOVERY.text());
    return String.join("\n\n", sections);
  }
}
