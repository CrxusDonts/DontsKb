package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import org.junit.jupiter.api.Test;

class ResearchPolicyTest {
  @Test
  void currentCitationsValidateOnlyActualMarkdownLinks() {
    var allowed = java.util.Set.of("one");
    assertThat(ResearchPolicy.missingCitations("普通回答", allowed)).isEmpty();
    assertThat(ResearchPolicy.missingCitations("[来源](dontskb-material:one)", allowed)).isEmpty();
    assertThat(
            ResearchPolicy.missingCitations("[来源][ref]\n\n[ref]: dontskb-material:other", allowed))
        .containsExactly("other");
    assertThat(ResearchPolicy.missingCitations("<dontskb-material:other>", allowed))
        .containsExactly("other");
    assertThat(
            ResearchPolicy.missingCitations(
                "`[例子](dontskb-material:other)`\n\n```\n[d](dontskb-material:other)\n```", allowed))
        .isEmpty();
  }
}
