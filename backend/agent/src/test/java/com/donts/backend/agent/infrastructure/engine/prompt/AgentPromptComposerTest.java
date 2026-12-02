package com.donts.backend.agent.infrastructure.engine.prompt;

import static com.donts.backend.agent.PromptFixtures.snapshot;
import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import java.util.*;
import org.junit.jupiter.api.Test;

class AgentPromptComposerTest {
  @Test
  void minimumCatalogOnlyDescribesAvailableCapabilities() {
    String prompt = AgentPromptComposer.compose(snapshot(Set.of(), false, false, false));
    assertThat(prompt)
        .contains(
            "## 推进任务", "## 文档候选", "replace_text", "edit_table", "## 收集", "## 结果恢复", "unavailable")
        .doesNotContain(
            "tavily_",
            "query_connection",
            "prepare_connection_action",
            "prepare_document_artifact",
            "load_skill_through_path",
            "skills/");
    assertThat(prompt.codePointCount(0, prompt.length())).isLessThanOrEqualTo(3000);
  }

  @Test
  void htmlOnlyDoesNotAskForGraphImages() {
    String prompt = AgentPromptComposer.compose(snapshot(Set.of("html"), false, false, false));
    assertThat(prompt)
        .contains("## 文档作品", "sourceMaterialId,edits", "artifactRef,edits", "## HTML 作品", "结构校验")
        .doesNotContain("## 图形检查", "mermaid", "drawio");
  }

  @Test
  void graphicsAndSkillsAreConditionalAndOrderingIsStable() {
    CapabilitySnapshot snapshot = snapshot(Set.of("drawio", "html", "mermaid"), true, true, true);
    String prompt = AgentPromptComposer.compose(snapshot);
    assertThat(prompt)
        .contains(
            "## 图形检查",
            "## 可用技能（Agent Skills）",
            "load_skill_through_path",
            "## 连接查询",
            "## 连接写入",
            "## 公开联网");
    assertThat(prompt.indexOf("## 文档作品")).isLessThan(prompt.indexOf("## 图形检查"));
    assertThat(prompt.indexOf("## 执行环境")).isLessThan(prompt.indexOf("## 可用技能（Agent Skills）"));
    assertThat(prompt.indexOf("## 可用技能（Agent Skills）")).isLessThan(prompt.indexOf("## 结果恢复"));
    assertThat(prompt.codePointCount(0, prompt.length())).isLessThanOrEqualTo(4450);
    List<String> reversed = new ArrayList<>(snapshot.toolNames());
    Collections.reverse(reversed);
    CapabilitySnapshot reordered =
        snapshot.toBuilder().toolNames(new LinkedHashSet<>(reversed)).build();
    assertThat(AgentPromptComposer.compose(reordered)).isEqualTo(prompt);
    assertThat(prompt.split("## 文档候选", -1)).hasSize(2);
  }

  @Test
  void sandboxWithoutSkillsDoesNotInviteSkillDiscovery() {
    String prompt = AgentPromptComposer.compose(snapshot(Set.of(), true, false, false));
    assertThat(prompt)
        .containsSubsequence("## 执行环境", "write_file", "edit_file", "验证", "publish_workspace_output")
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
  void graphicsOnlyDoesNotDescribeHtmlAndFullNonSandboxStaysWithinBudget() {
    String graphics = AgentPromptComposer.compose(snapshot(Set.of("mermaid"), false, false, false));
    assertThat(graphics).contains("## 图形检查", "mermaid").doesNotContain("## HTML 作品", "drawio");
    String all =
        AgentPromptComposer.compose(
            snapshot(Set.of("mermaid", "drawio", "html"), false, false, true));
    assertThat(all.codePointCount(0, all.length())).isLessThanOrEqualTo(3750);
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
