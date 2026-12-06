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
            "V2__conversation_reference_handles.sql",
            "V3__memory_pending_assertion.sql",
            "V4__memory_hybrid_embeddings.sql",
            "V5__agent_idempotency_operations.sql",
            "V6__agent_account_settings_kv.sql",
            "V7__agent_model_conversation_oauth_consolidation.sql",
            "V8__agent_task_attributes_and_tool_calls.sql",
            "V9__agent_stream_memory_delegation_consolidation.sql");
  }
}
