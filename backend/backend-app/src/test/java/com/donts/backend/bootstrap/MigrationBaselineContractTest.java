package com.donts.backend.bootstrap;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;

class MigrationBaselineContractTest {
  @Test
  void packagesTheFreshDatabaseBaselineAndCurrentIncrementalMigrations() throws Exception {
    var resources =
        new PathMatchingResourcePatternResolver().getResources("classpath*:db/migration/V*__*.sql");
    assertThat(resources)
        .extracting(resource -> resource.getFilename())
        .containsExactlyInAnyOrder(
            "V1__initial_schema.sql",
            "V2__account_username_at_sign.sql",
            "V3__agent_web_material_capacity.sql",
            "V4__architecture_evolution.sql",
            "V5__agent_document_workflows.sql",
            "V6__agent_sandbox_workspace_evolution.sql",
            "V7__agent_material_cards.sql",
            "V8__capture_tags.sql",
            "V9__agent_skills.sql",
            "V10__performance_indexes.sql",
            "V11__expand_agent_skills_limits.sql",
            "V12__capture_engine_v2.sql",
            "V13__agent_outbound_proxy_settings.sql");
  }
}
