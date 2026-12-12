package com.donts.backend.agent.infrastructure.engine.prompt;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.PromptFixtures;
import com.donts.backend.agent.application.capability.TaskToolCatalog;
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

/** 验证主提示词和条件片段的长度与可用能力，防止重新引入旧工具协议。 */
class AgentPromptLayersTest {
  @Test
  void coreIsIndependentOfProductRulesAndTools() {
    String core = AgentPrompt.CORE.text();
    assertThat(core)
        .contains("简单问题直接回答", "优先遵守停止或撤销指令", "避免重复执行")
        .doesNotContain("DontsKb", "知识库", "文章", "dontskb-", "<handle>");
    for (String tool :
        AgentToolNames.union(TaskToolCatalog.NON_SANDBOX_TOOLS, AgentToolNames.SANDBOX_NAMES)) {
      assertThat(core).doesNotContain(tool);
    }
    assertThat(AgentPromptComposer.compose(PromptFixtures.snapshot(Set.of(), false, false, false)))
        .startsWith(core + "\n\n" + AgentPrompt.INTERACTION.text())
        .containsOnlyOnce(AgentPrompt.INTERACTION.text())
        .containsOnlyOnce(AgentPrompt.KNOWLEDGE.text())
        .contains("dontskb-material:<handle>", "dontskb-ref:<handle>");
  }

  @Test
  void readOnlyKeepsTheReadingPathAndDropsWritingGuidance() {
    var writable = PromptFixtures.snapshot(Set.of(), false, false, false);
    assertThat(AgentPromptComposer.compose(writable))
        .containsOnlyOnce(AgentPrompt.DOCUMENT_WRITING.text())
        .doesNotContain(AgentPrompt.READ_ONLY.text());
    assertThat(AgentPromptComposer.compose(writable.restrictToReadOnly()))
        .containsOnlyOnce(AgentPrompt.KNOWLEDGE.text())
        .containsOnlyOnce(AgentPrompt.READ_ONLY.text())
        .contains("read_ref", "read_doc", "本次任务", "新任务")
        .doesNotContain("write_doc", "edit_doc", AgentPrompt.DOCUMENT_WRITING.text());
  }

  @Test
  void skillsSupplyTheirOwnDescriptionsWithoutNameBasedInstructions() {
    var snapshot = PromptFixtures.snapshot(Set.of(), false, true, false);
    var skill =
        snapshot.skills().getFirst().toBuilder().name("interactive-visual").builtin(true).build();
    var custom = snapshot.toBuilder().skills(List.of(skill)).build();
    assertThat(AgentPromptComposer.compose(custom)).doesNotContain("dontskb-widget");
    var described = skill.toBuilder().description("交互演示 dontskb-widget").build();
    assertThat(AgentPromptComposer.compose(snapshot.toBuilder().skills(List.of(described)).build()))
        .containsOnlyOnce("dontskb-widget");
  }

  @Test
  void composedPromptStaysUnderBudgetAndHasNoContradictions() {
    assertThat(AgentPrompt.CORE.text().length()).isLessThanOrEqualTo(500);
    assertThat(AgentPrompt.INTERACTION.text().length()).isLessThanOrEqualTo(300);
    assertThat(AgentPrompt.KNOWLEDGE.text().length()).isLessThanOrEqualTo(150);
    assertThat(AgentPrompt.DOCUMENT_WRITING.text().length()).isLessThanOrEqualTo(150);
    assertThat(AgentPrompt.READ_ONLY.text().length()).isLessThanOrEqualTo(150);
    assertThat(AgentPrompt.APPROVAL_BYPASS.text().length()).isLessThanOrEqualTo(150);
    assertThat(AgentPrompt.WEB_RESEARCH.text().length()).isLessThanOrEqualTo(150);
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
            .taskId("task-prompt")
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
        .contains("web_search", "web_fetch")
        .doesNotContain(
            "dontskb-chart",
            "dontskb-metrics",
            "dontskb-timeline",
            "dontskb-tabs",
            "dontskb-mindmap")
        .doesNotContain("dontskb-widget")
        .contains("dontskb-ref:<handle>")
        .contains("不复述全文")
        .contains("publish_output")
        .doesNotContain("interactive-visual")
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
