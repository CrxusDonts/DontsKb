package com.donts.backend.agent.skill;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.skill.BuiltInSkillCatalog;
import com.donts.backend.agent.application.skill.dto.AgentSkillDetail;
import com.donts.backend.agent.application.skill.dto.AgentSkillFile;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileSummary;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.skill.AgentScopeSkillMarkdownParser;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.Test;

class BuiltInSkillCatalogTest {
  @Test
  void loadsAllFourBuiltInSkillsDeterministicallyWithValidContentAndFiles() {
    BuiltInSkillCatalog catalog = new BuiltInSkillCatalog(new AgentScopeSkillMarkdownParser());
    List<AgentSkillDetail> all = catalog.all();

    assertThat(all)
        .extracting(AgentSkillDetail::id)
        .containsExactly(
            "builtin:knowledge-synthesis",
            "builtin:data-analysis-chart",
            "builtin:technical-writing",
            "builtin:interactive-visual");
    assertThat(all)
        .allSatisfy(
            skill -> {
              assertThat(skill.builtin()).isTrue();
              assertThat(skill.enabled()).isTrue();
              assertThat(skill.sourceKind()).isEqualTo("builtin");
              assertThat(skill.sourceRef()).isNull();
              assertThat(skill.revision()).isEqualTo(1L);
              assertThat(skill.description()).isNotBlank();
              assertThat(skill.skillMd()).startsWith("---");
              assertThat(skill.fileCount()).isEqualTo(skill.files().size());
              assertThat(skill.skillMd())
                  .doesNotContain("get_document_capabilities")
                  .doesNotContain("read_document_blocks")
                  .doesNotContain("prepare_document_create")
                  .doesNotContain("prepare_document_edit")
                  .doesNotContain("prepare_document_artifact")
                  .doesNotContain("inspect_document_candidate")
                  .doesNotContain("apply_document_candidate")
                  .doesNotContain("search_knowledge")
                  .doesNotContain("read_document")
                  .doesNotContain("read_capture");
            });

    AgentSkillDetail chart = catalog.findById("builtin:data-analysis-chart").orElseThrow();
    assertThat(chart.files()).hasSize(1);
    AgentSkillFileSummary summaryRef = chart.files().getFirst();
    assertThat(summaryRef.path()).isEqualTo("references/chart-style.md");
    AgentSkillFile ref =
        catalog.findFile("builtin:data-analysis-chart", "references/chart-style.md").orElseThrow();
    assertThat(ref.path()).isEqualTo("references/chart-style.md");
    assertThat(ref.content()).isNotBlank();
    byte[] utf8 = ref.content().getBytes(StandardCharsets.UTF_8);
    assertThat(ref.size()).isEqualTo(utf8.length);
    assertThat(ref.sha256()).isEqualTo(ContentDigests.sha256(utf8));
    assertThat(summaryRef.size()).isEqualTo(ref.size());
    assertThat(summaryRef.sha256()).isEqualTo(ref.sha256());
    assertThat(catalog.findFile("builtin:data-analysis-chart", "references/missing.md")).isEmpty();

    AgentSkillDetail interactive = catalog.findById("builtin:interactive-visual").orElseThrow();
    assertThat(interactive.files()).isEmpty();
    assertThat(interactive.skillMd()).contains("dontskb-widget").contains("--kb-accent");

    assertThat(catalog.isReservedName("knowledge-synthesis")).isTrue();
    assertThat(catalog.isReservedName("data-analysis-chart")).isTrue();
    assertThat(catalog.isReservedName("technical-writing")).isTrue();
    assertThat(catalog.isReservedName("interactive-visual")).isTrue();
    assertThat(catalog.isReservedName("custom-skill")).isFalse();
    assertThat(BuiltInSkillCatalog.isBuiltInId("builtin:technical-writing")).isTrue();
    assertThat(BuiltInSkillCatalog.isBuiltInId("custom-id")).isFalse();
  }
}
