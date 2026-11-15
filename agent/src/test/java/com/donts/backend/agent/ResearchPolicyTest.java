package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import org.junit.jupiter.api.Test;

class ResearchPolicyTest {
  @Test
  void citationsMustResolveToFrozenMaterialAndRubricMustCoverAllCriteria() {
    assertThat(
            ResearchPolicy.citationsValid("分析 [来源](dontskb-material:one)", java.util.Set.of("one")))
        .isTrue();
    assertThat(
            ResearchPolicy.citationsValid(
                "分析 [来源](dontskb-material:other)", java.util.Set.of("one")))
        .isFalse();
    assertThat(ResearchPolicy.passed(true, true, true, java.util.List.of())).isTrue();
    assertThat(ResearchPolicy.passed(true, false, true, java.util.List.of())).isFalse();
    assertThat(ResearchPolicy.passed(true, true, true, java.util.List.of("缺少对比"))).isFalse();
  }

  @Test
  void currentCitationsValidateOnlyActualMarkdownLinks() {
    var allowed = java.util.Set.of("one");
    assertThat(ResearchPolicy.currentCitationsValid("普通回答", allowed)).isTrue();
    assertThat(ResearchPolicy.currentCitationsValid("[来源](dontskb-material:one)", allowed))
        .isTrue();
    assertThat(
            ResearchPolicy.currentCitationsValid(
                "[来源][ref]\n\n[ref]: dontskb-material:other", allowed))
        .isFalse();
    assertThat(ResearchPolicy.currentCitationsValid("<dontskb-material:other>", allowed)).isFalse();
    assertThat(
            ResearchPolicy.currentCitationsValid(
                "`[例子](dontskb-material:other)`\n\n```\n[d](dontskb-material:other)\n```", allowed))
        .isTrue();
  }
}
