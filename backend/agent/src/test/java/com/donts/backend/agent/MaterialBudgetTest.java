package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import org.junit.jupiter.api.Test;

class MaterialBudgetTest {
  @Test
  void countsUtf8BytesAndRejectsOversizedSingleOrTotalMaterials() {
    assertThat(ResearchPolicy.materialBytes("中".repeat(20000))).isEqualTo(60000);
    assertThatThrownBy(() -> ResearchPolicy.materialBytes("中".repeat(22000)))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(() -> ResearchPolicy.materialBudget(17, 17 * 65536L))
        .isInstanceOf(RuntimeException.class);
    ResearchPolicy.materialBudget(20, 1048576L);
  }

  @Test
  void wholeWebBodiesHaveTheirOwnLimitWithoutIncreasingOrdinaryMaterialOrTaskBudgets() {
    String body = "中文😀".repeat(10000);
    assertThat(ResearchPolicy.webMaterialBytes(body)).isEqualTo(100000);
    assertThatThrownBy(() -> ResearchPolicy.materialBytes(body))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(() -> ResearchPolicy.webMaterialBytes("x".repeat(1048577)))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(() -> ResearchPolicy.materialBudget(2, 1048577L))
        .isInstanceOf(RuntimeException.class);
  }
}
