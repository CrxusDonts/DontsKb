package com.donts.backend.agent.infrastructure.engine.prompt;

import static com.donts.backend.agent.PromptFixtures.snapshot;
import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.AgentTool;
import java.util.*;
import org.junit.jupiter.api.Test;

class AgentPromptComposerTest {
  @Test
  void minimumCatalogOnlyDescribesAvailableCapabilities() {
    String prompt = AgentPromptComposer.compose(snapshot(Set.of(), false, false, false));
    assertThat(prompt)
        .contains(
            "分清举例、咨询和执行请求", "## 文档编辑", "replace_text", "edit_table", "get_document_capabilities")
        .doesNotContain(
            "horizontal-bar",
            "## 收集",
            "## 结果恢复",
            "tavily_",
            "query_connection",
            "prepare_connection_action",
            "prepare_document_artifact",
            "load_skill_through_path",
            "skills/");
    assertThat(prompt.codePointCount(0, prompt.length())).isLessThanOrEqualTo(900);
  }

  @Test
  void artifactGuidanceUsesActualPreviewWithoutAssumingAParticularFormat() {
    String prompt = AgentPromptComposer.compose(snapshot(Set.of("html"), false, false, false));
    assertThat(prompt)
        .contains("## 文章中的作品", "每份原件分别准备", "有可读预览", "结构校验")
        .doesNotContain("## 图形检查", "mermaid", "drawio");
  }

  @Test
  void graphicsAndSkillsAreConditionalAndOrderingIsStable() {
    CapabilitySnapshot snapshot = snapshot(Set.of("drawio", "html", "mermaid"), true, true, true);
    String prompt = AgentPromptComposer.compose(snapshot);
    assertThat(prompt)
        .contains("## 文章中的作品", "## 可用技能（Agent Skills）", "load_skill_through_path", "## 公开联网");
    assertThat(prompt).doesNotContain("## 连接查询", "## 连接写入");
    assertThat(prompt.indexOf("## 执行环境")).isLessThan(prompt.indexOf("## 可用技能（Agent Skills）"));
    assertThat(prompt.codePointCount(0, prompt.length())).isLessThanOrEqualTo(1850);
    List<String> reversed = new ArrayList<>(snapshot.toolNames());
    Collections.reverse(reversed);
    CapabilitySnapshot reordered =
        snapshot.toBuilder().toolNames(new LinkedHashSet<>(reversed)).build();
    assertThat(AgentPromptComposer.compose(reordered)).isEqualTo(prompt);
    assertThat(prompt.split("## 文档编辑", -1)).hasSize(2);
  }

  @Test
  void sandboxWithoutSkillsDoesNotInviteSkillDiscovery() {
    String prompt = AgentPromptComposer.compose(snapshot(Set.of(), true, false, false));
    assertThat(prompt)
        .containsSubsequence(
            "## 执行环境", "edit_file", "write_file 只建新文件", "另存新路径", "验证", "publish_workspace_output")
        .doesNotContain("## 可用技能（Agent Skills）", "load_skill_through_path");
  }

  @Test
  void nonSandboxWithSkillsIncludesAgentSkillsSection() {
    String prompt = AgentPromptComposer.compose(snapshot(Set.of(), false, true, false));
    assertThat(prompt)
        .contains("## 可用技能（Agent Skills）", "load_skill_through_path")
        .doesNotContain("## 执行环境", "write_file", "edit_file");
  }

  @Test
  void admittedFormatsLiveInTheToolSchemaAndShareOneReviewPolicy() {
    String graphics = AgentPromptComposer.compose(snapshot(Set.of("mermaid"), false, false, false));
    assertThat(graphics)
        .isEqualTo(AgentPromptComposer.compose(snapshot(Set.of("html"), false, false, false)));
    String all =
        AgentPromptComposer.compose(
            snapshot(Set.of("mermaid", "drawio", "html"), false, false, true));
    assertThat(all.codePointCount(0, all.length())).isLessThanOrEqualTo(1250);
  }

  @Test
  void toolReferencesInTheSystemPrefixAlwaysBelongToTheAdmittedCatalog() {
    for (boolean sandbox : List.of(false, true)) {
      for (boolean skills : List.of(false, true)) {
        for (boolean external : List.of(false, true)) {
          for (Set<String> formats : List.of(Set.<String>of(), Set.of("html"))) {
            var current = snapshot(formats, sandbox, skills, external);
            String prompt = AgentPromptComposer.compose(current);
            for (AgentTool tool : AgentTool.values()) {
              if (!current.toolNames().contains(tool.getCode())) {
                assertThat(prompt)
                    .as("disabled tool %s", tool.getCode())
                    .doesNotContain(tool.getCode());
              }
            }
          }
        }
      }
    }
  }

  @Test
  void memoryAndDeviceTimeAreOnlyAddedWhenTheirToolsAreAvailable() {
    var base = snapshot(Set.of(), false, false, false);
    var names = new HashSet<>(base.toolNames());
    names.addAll(AgentToolNames.MEMORY_NAMES);
    names.add(AgentToolNames.MANAGE_SCHEDULE);
    var inputs = new ExecutionInputs(List.of(), "Asia/Shanghai");
    var enabled =
        base.toBuilder()
            .toolNames(names)
            .askToolNames(AgentToolNames.approvalsFor(names))
            .executionInputs(inputs)
            .build();
    assertThat(AgentPromptComposer.compose(enabled))
        .contains("Asia/Shanghai", "memory_correct", "recall_episodes");
    assertThat(AgentPromptComposer.compose(base))
        .doesNotContain("Asia/Shanghai", "memory_correct", "recall_episodes");
  }

  @Test
  void delegateTasksGuidanceIsOnlyAddedWhenDelegateTasksIsAdmitted() {
    var base = snapshot(Set.of(), false, false, false);
    var names = new HashSet<>(base.toolNames());
    names.add(AgentToolNames.DELEGATE_TASKS);
    var enabled =
        base.toBuilder().toolNames(names).askToolNames(AgentToolNames.approvalsFor(names)).build();
    assertThat(AgentPromptComposer.compose(enabled))
        .contains("## 并行子任务", "delegate_tasks", "fullResultRef");
    assertThat(AgentPromptComposer.compose(base)).doesNotContain("## 并行子任务", "delegate_tasks");
  }

  @Test
  void malformedFrozenCatalogIsRejectedInsteadOfSilentlyAddingCapabilities() {
    CapabilitySnapshot valid = snapshot(Set.of(), false, false, false);
    for (String missing :
        List.of("read_capture", "create_capture_note", "discard_document_candidate")) {
      Set<String> names = new HashSet<>(valid.toolNames());
      names.remove(missing);
      Set<String> asks = new HashSet<>(valid.askToolNames());
      asks.remove(missing);
      CapabilitySnapshot broken = valid.toBuilder().toolNames(names).askToolNames(asks).build();
      assertThatThrownBy(() -> AgentPromptComposer.compose(broken))
          .isInstanceOf(IllegalStateException.class);
    }
    Set<String> names = new HashSet<>(valid.toolNames());
    names.add("query_connection");
    CapabilitySnapshot halfGroup = valid.toBuilder().toolNames(names).build();
    assertThatThrownBy(() -> AgentPromptComposer.compose(halfGroup))
        .isInstanceOf(IllegalStateException.class);
  }
}
