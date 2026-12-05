package com.donts.backend.agent.infrastructure.engine.skill;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPromptComposer;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class SkillToolHandlerTest {
  private static final RunLease LEASE =
      RunLease.builder()
          .ownerId("owner-1")
          .taskId("task-1")
          .conversationId("conv-1")
          .runId("run-1")
          .goalRevision(1)
          .build();

  private static final FrozenSkill DIAGRAM_SKILL =
      FrozenSkill.builder()
          .id("builtin:diagram-design")
          .name("diagram-design")
          .description("绘制高精度架构图与流程图")
          .builtin(true)
          .revision(1)
          .hasFiles(true)
          .pinned(false)
          .build();

  @Test
  void loadsSkillMdAndFileManifestWithoutSandboxInChatMode() {
    AgentSkills skills = mock(AgentSkills.class);
    DemandSandbox sandbox = mock(DemandSandbox.class);
    when(skills.readRuntimeFile("owner-1", DIAGRAM_SKILL, "SKILL.md"))
        .thenReturn(Optional.of("# Diagram Design\n使用清晰的层级与留白。"));
    when(skills.listRuntimeFiles("owner-1", DIAGRAM_SKILL))
        .thenReturn(List.of("SKILL.md", "scripts/export_png.py", "references/palette.md"));

    SkillToolHandler handler =
        new SkillToolHandler(
            skills, LEASE, List.of(DIAGRAM_SKILL), false, sandbox, Schedulers.immediate());

    ToolResultBlock result =
        handler.callAsync(callParam("call-1", Map.of("name", "diagram-design"))).block();

    assertThat(result).isNotNull();
    assertThat(result.getState()).isEqualTo(ToolResultState.SUCCESS);
    assertThat(result.getName()).isEqualTo(AgentToolNames.LOAD_SKILL);
    String json = ((TextBlock) result.getOutput().getFirst()).getText();
    Map<?, ?> payload = JsonUtils.fromJson(json, Map.class);
    assertThat(payload.get("name")).isEqualTo("diagram-design");
    assertThat(payload.get("path")).isEqualTo("SKILL.md");
    assertThat(String.valueOf(payload.get("content"))).contains("使用清晰的层级与留白");
    assertThat(((List<?>) payload.get("files")).stream().map(String::valueOf))
        .contains("scripts/export_png.py", "references/palette.md");
    assertThat(payload.containsKey("sandboxDir")).isFalse();
    verifyNoInteractions(sandbox);
  }

  @Test
  void synchronouslyMountsViaR2AndPersistsActivatedSkillOnceInSandboxMode() {
    AgentSkills skills = mock(AgentSkills.class);
    TaskStore taskStore = mock(TaskStore.class);
    when(skills.readRuntimeFile("owner-1", DIAGRAM_SKILL, "SKILL.md"))
        .thenReturn(Optional.of("# Diagram Design\n执行导出脚本。"));
    when(skills.listRuntimeFiles("owner-1", DIAGRAM_SKILL))
        .thenReturn(List.of("SKILL.md", "scripts/export_png.py"));

    DemandSandbox sandbox =
        new DemandSandbox(
            () -> {
              throw new AssertionError("load_skill must not force-open an inactive sandbox");
            });
    sandbox.configureSkillPersistence(name -> taskStore.recordActivatedSkill(LEASE, name));

    SkillToolHandler handler =
        new SkillToolHandler(
            skills, LEASE, List.of(DIAGRAM_SKILL), true, sandbox, Schedulers.immediate());

    ToolResultBlock first =
        handler.callAsync(callParam("call-2", Map.of("name", "diagram-design"))).block();
    ToolResultBlock second =
        handler.callAsync(callParam("call-2b", Map.of("name", "diagram-design"))).block();

    assertThat(first).isNotNull();
    assertThat(first.getState()).isEqualTo(ToolResultState.SUCCESS);
    assertThat(second).isNotNull();
    assertThat(second.getState()).isEqualTo(ToolResultState.SUCCESS);
    String json = ((TextBlock) first.getOutput().getFirst()).getText();
    Map<?, ?> payload = JsonUtils.fromJson(json, Map.class);
    assertThat(payload.get("sandboxDir")).isEqualTo("/home/user/workspace/skills/diagram-design");
    assertThat(sandbox.activatedSkillNames()).containsExactly("diagram-design");
    verify(taskStore, times(1)).recordActivatedSkill(LEASE, "diagram-design");
  }

  @Test
  void loadsSubfileByRelativePathAndRejectsTraversal() {
    AgentSkills skills = mock(AgentSkills.class);
    DemandSandbox sandbox = mock(DemandSandbox.class);
    when(skills.readRuntimeFile("owner-1", DIAGRAM_SKILL, "references/palette.md"))
        .thenReturn(Optional.of("主色调 #2563EB"));
    when(skills.listRuntimeFiles("owner-1", DIAGRAM_SKILL))
        .thenReturn(List.of("SKILL.md", "references/palette.md"));

    SkillToolHandler handler =
        new SkillToolHandler(
            skills, LEASE, List.of(DIAGRAM_SKILL), false, sandbox, Schedulers.immediate());

    ToolResultBlock ok =
        handler
            .callAsync(
                callParam(
                    "call-3", Map.of("name", "diagram-design", "path", "references/palette.md")))
            .block();
    assertThat(ok.getState()).isEqualTo(ToolResultState.SUCCESS);
    assertThat(((TextBlock) ok.getOutput().getFirst()).getText()).contains("主色调 #2563EB");

    ToolResultBlock traversal =
        handler
            .callAsync(
                callParam("call-4", Map.of("name", "diagram-design", "path", "../etc/passwd")))
            .block();
    assertThat(traversal.getState()).isEqualTo(ToolResultState.ERROR);
    verify(skills, never()).readRuntimeFile(any(), any(), eq("../etc/passwd"));
  }

  @Test
  void promptComposerRendersFrozenAvailableSkillsWithoutSourceSuffix() {
    Set<String> tools = new HashSet<>(AgentToolNames.STANDARD_NAMES);
    tools.removeAll(AgentToolNames.MCP_READ_NAMES);
    tools.removeAll(AgentToolNames.MCP_ACTION_NAMES);
    tools.removeAll(AgentToolNames.DOCUMENT_ARTIFACT_NAMES);
    tools.remove(AgentToolNames.REQUEST_MCP_ACCESS);
    tools.add(AgentToolNames.LOAD_SKILL);

    FrozenSkill customSkill =
        FrozenSkill.builder()
            .id("skill-custom-1")
            .name("weekly-report")
            .description("整理团队周报并提炼风险项")
            .builtin(false)
            .revision(2)
            .hasFiles(false)
            .pinned(true)
            .build();
    CapabilitySnapshot snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId("task-1")
            .admissionGoalRevision(1)
            .toolNames(Set.copyOf(tools))
            .askToolNames(AgentToolNames.approvalsFor(tools))
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of(DIAGRAM_SKILL, customSkill))
            .sandboxEnabled(false)
            .executionInputs(ExecutionInputs.empty())
            .build();

    String prompt = AgentPromptComposer.compose(snapshot);

    assertThat(prompt)
        .contains("<available_skills>")
        .contains("</available_skills>")
        .contains("diagram-design")
        .contains("绘制高精度架构图与流程图")
        .contains("weekly-report")
        .contains("整理团队周报并提炼风险项")
        .doesNotContain("_dontskb-agent-skills-v1");
  }

  private static ToolCallParam callParam(String callId, Map<String, Object> input) {
    ToolUseBlock use =
        ToolUseBlock.builder().id(callId).name(AgentToolNames.LOAD_SKILL).input(input).build();
    return ToolCallParam.builder().toolUseBlock(use).input(input).build();
  }
}
