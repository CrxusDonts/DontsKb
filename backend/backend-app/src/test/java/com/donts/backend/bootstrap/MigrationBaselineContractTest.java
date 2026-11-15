package com.donts.backend.bootstrap;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;

class MigrationBaselineContractTest {
  @Test
  void packagesOnlyTheConsolidatedFreshDatabaseBaseline() throws Exception {
    var resources =
        new PathMatchingResourcePatternResolver().getResources("classpath*:db/migration/V*__*.sql");
    assertThat(resources)
        .extracting(resource -> resource.getFilename())
        .containsExactly("V1__initial_schema.sql");
  }
}
