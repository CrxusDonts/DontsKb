package com.donts.backend.agent.infrastructure.engine.prompt;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** Task 7 TDD：验证极简 personal-agent-v3.md 与 4 份条件提示词片段满足字数预算且无旧协议冲突。 */
class AgentPromptComposerV3Test {
  @Test
  void composedPromptStaysUnderBudgetAndHasNoContradictions() {
    assertThat(AgentPrompt.PERSONAL_AGENT_V3.text().length()).isLessThanOrEqualTo(1_000);
    assertThat(AgentPrompt.APPROVAL_BYPASS.text().length()).isLessThanOrEqualTo(150);
    assertThat(AgentPrompt.SANDBOX.text().length()).isLessThanOrEqualTo(150);
    assertThat(AgentPrompt.AGENT_SKILLS.text().length()).isLessThanOrEqualTo(150);
    assertThat(AgentPrompt.SCHEDULE.render(Map.of("device_zone", "Asia/Shanghai")).length())
        .isLessThanOrEqualTo(150);

    Set<String> fullTools =
        Set.of(
            "read_doc",
            "write_doc",
            "edit_doc",
            "render_diagram",
            "read_file",
            "write_file",
            "edit_file",
            "execute",
            "publish_output",
            "search",
            "read_ref",
            "capture",
            "manage_doc",
            "manage_blog",
            "workspace",
            "web_search",
            "web_fetch",
            "ask_user",
            "delegate_tasks",
            "manage_schedule",
            "load_skill",
            "memory",
            "mcp_discover",
            "mcp_call");
    FrozenSkill skill =
        FrozenSkill.builder()
            .id("skill-1")
            .name("deep-research")
            .description("深度检索与对照验证")
            .revision(1L)
            .pinned(false)
            .hasFiles(true)
            .build();
    CapabilitySnapshot snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId("task-prompt-v3")
            .admissionGoalRevision(1L)
            .toolNames(fullTools)
            .askToolNames(AgentToolNames.approvalsFor(fullTools))
            .artifactKinds(Set.copyOf(ArtifactKind.CODES))
            .mcpScopes(List.of())
            .skills(List.of(skill))
            .sandboxEnabled(true)
            .executionInputs(new ExecutionInputs(List.of(), "Asia/Shanghai"))
            .approvalMode(ApprovalMode.BYPASS)
            .build();

    String composed = AgentPromptComposer.compose(snapshot);
    int skillsIdx = composed.indexOf("<available_skills>");
    assertThat(skillsIdx).isPositive();
    String coreWithoutDynamicSkills = composed.substring(0, skillsIdx).strip();

    assertThat(coreWithoutDynamicSkills.length()).isLessThanOrEqualTo(1_700);
    assertThat(composed)
        .contains("write_doc")
        .contains("edit_doc")
        .contains("聊天回复与文章正文同等原生渲染")
        .contains("dontskb-chart")
        .contains("dontskb-metrics")
        .contains("dontskb-timeline")
        .contains("dontskb-tabs")
        .contains("dontskb-mindmap")
        .contains("dontskb-widget")
        .contains("dontskb-ref:<handle>")
        .contains("不复述全文")
        .contains("publish_output")
        .contains("interactive-visual")
        .contains("<available_skills>")
        .contains("- deep-research: 深度检索与对照验证")
        .doesNotContain("prepare_document_create")
        .doesNotContain("apply_document_candidate")
        .doesNotContain("tavily_research")
        .doesNotContain("open_reference")
        .doesNotContain("load_skill_through_path")
        .doesNotContain("_dontskb-agent-skills-v1");
  }
}
