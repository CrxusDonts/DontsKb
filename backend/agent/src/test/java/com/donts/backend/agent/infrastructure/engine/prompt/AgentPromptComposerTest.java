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
  void sourceGuidanceDependsOnActualSearchTools() {
    String local = AgentPromptComposer.compose(snapshot(Set.of(), false, false, false));
    String web = AgentPromptComposer.compose(snapshot(Set.of(), false, false, true));
    assertThat(web).contains("web_search", "web_fetch").doesNotContain("每轮1–2块");
    assertThat(local).doesNotContain("web_search", "web_fetch", "outputs/", "每轮1–2块");
  }

  @Test
  void minimumCatalogOnlyDescribesAvailableCapabilities() {
    String prompt = AgentPromptComposer.compose(snapshot(Set.of(), false, false, false));
    assertThat(prompt)
        .contains("通用 AI Agent", "write_doc", "edit_doc", "read_doc")
        .doesNotContain(
            "## 收集",
            "## 结果恢复",
            "tavily_",
            "query_connection",
            "prepare_connection_action",
            "prepare_document_artifact",
            "load_skill",
            "skills/",
            "## 沙箱工作区");
    assertThat(prompt.codePointCount(0, prompt.length())).isLessThanOrEqualTo(1000);
  }

  @Test
  void artifactGuidanceLivesInToolSchemaWithoutBloatingSystemPrompt() {
    String prompt = AgentPromptComposer.compose(snapshot(Set.of("html"), false, false, false));
    assertThat(prompt).doesNotContain("## 文章中的作品", "## 图形检查", "drawio");
  }

  @Test
  void sandboxAndSkillsAreConditionalAndOrderingIsStable() {
    CapabilitySnapshot snapshot = snapshot(Set.of("drawio", "html", "mermaid"), true, true, true);
    String prompt = AgentPromptComposer.compose(snapshot);
    assertThat(prompt).contains("## 沙箱工作区", "## 可用技能", "load_skill", "<available_skills>");
    assertThat(prompt).doesNotContain("## 连接查询", "## 连接写入", "## 公开联网");
    assertThat(prompt.indexOf("## 沙箱工作区")).isLessThan(prompt.indexOf("## 可用技能"));
    assertThat(prompt.codePointCount(0, prompt.length())).isLessThanOrEqualTo(1500);
    List<String> reversed = new ArrayList<>(snapshot.toolNames());
    Collections.reverse(reversed);
    CapabilitySnapshot reordered =
        snapshot.toBuilder().toolNames(new LinkedHashSet<>(reversed)).build();
    assertThat(AgentPromptComposer.compose(reordered)).isEqualTo(prompt);
  }

  @Test
  void sandboxWithoutSkillsDoesNotInviteSkillDiscovery() {
    String prompt = AgentPromptComposer.compose(snapshot(Set.of(), true, false, false));
    assertThat(prompt)
        .containsSubsequence("## 沙箱工作区", "write_file", "edit_file", "execute", "publish_output")
        .doesNotContain("## 可用技能", "load_skill");
  }

  @Test
  void nonSandboxWithSkillsIncludesAgentSkillsSection() {
    String prompt = AgentPromptComposer.compose(snapshot(Set.of(), false, true, false));
    assertThat(prompt)
        .contains("## 可用技能", "load_skill", "<available_skills>")
        .doesNotContain("## 沙箱工作区", "write_file", "edit_file", "_dontskb-agent-skills-v1");
  }

  @Test
  void admittedFormatsLiveInTheToolSchemaAndKeepSystemPromptCompact() {
    String graphics = AgentPromptComposer.compose(snapshot(Set.of("mermaid"), false, false, false));
    assertThat(graphics)
        .isEqualTo(AgentPromptComposer.compose(snapshot(Set.of("html"), false, false, false)));
    String all =
        AgentPromptComposer.compose(
            snapshot(Set.of("mermaid", "drawio", "html"), false, false, true));
    assertThat(all.codePointCount(0, all.length())).isLessThanOrEqualTo(1000);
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
  void deviceTimeGuidanceIsOnlyAddedWhenManageScheduleIsAvailable() {
    var base = snapshot(Set.of(), false, false, false);
    var names = new HashSet<>(base.toolNames());
    names.add(AgentToolNames.MEMORY);
    names.add(AgentToolNames.MANAGE_SCHEDULE);
    var inputs = new ExecutionInputs(List.of(), "Asia/Shanghai");
    var enabled =
        base.toBuilder()
            .toolNames(names)
            .askToolNames(AgentToolNames.approvalsFor(names))
            .executionInputs(inputs)
            .build();
    assertThat(AgentPromptComposer.compose(enabled)).contains("## 定时计划", "Asia/Shanghai");
    assertThat(AgentPromptComposer.compose(base)).doesNotContain("## 定时计划", "Asia/Shanghai");
  }

  @Test
  void malformedFrozenCatalogIsRejectedInsteadOfSilentlyAddingCapabilities() {
    CapabilitySnapshot valid = snapshot(Set.of(), false, false, false);
    for (String missing :
        List.of(AgentToolNames.READ_REF, AgentToolNames.CAPTURE, AgentToolNames.WRITE_DOC)) {
      Set<String> names = new HashSet<>(valid.toolNames());
      names.remove(missing);
      Set<String> asks = new HashSet<>(valid.askToolNames());
      asks.remove(missing);
      CapabilitySnapshot broken = valid.toBuilder().toolNames(names).askToolNames(asks).build();
      assertThatThrownBy(() -> AgentPromptComposer.compose(broken))
          .isInstanceOf(IllegalStateException.class);
    }
    Set<String> names = new HashSet<>(valid.toolNames());
    names.remove(AgentToolNames.TOOL_SEARCH);
    CapabilitySnapshot missingDiscovery = valid.toBuilder().toolNames(names).build();
    assertThatThrownBy(() -> AgentPromptComposer.compose(missingDiscovery))
        .isInstanceOf(IllegalStateException.class);
  }
}
