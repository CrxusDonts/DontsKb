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
}
