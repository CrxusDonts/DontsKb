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
            "V2__agent_skill_r2_bundle.sql",
            "V3__agent_user_input_proposal.sql",
            "V4__agent_conversation_execution_v2.sql",
            "V5__agent_reference_history.sql",
            "V6__agent_conversation_turn.sql",
            "V7__agent_model_providers.sql",
            "V8__agent_async_conversation_turn.sql",
            "V9__agent_workspace_output_versions.sql",
            "V10__retire_agent_conversation_turn.sql",
            "V11__agent_preference_evidence.sql",
            "V12__agent_episode_recall.sql",
            "V13__agent_mcp_remote_connections.sql",
            "V14__mcp_business_access.sql",
            "V15__agent_delegated_tasks.sql",
            "V16__agent_task_queue_actions.sql",
            "V17__capture_enrichment_basis.sql",
            "V18__agent_conversation_manual_title.sql",
            "V19__agent_conversation_schedules.sql",
            "V20__agent_conversation_forks.sql",
            "V21__agent_preference_sources.sql",
            "V22__agent_memory_reviews.sql",
            "V23__workspace_activity_read_models.sql",
            "V24__agent_message_inputs_and_schedule_history.sql",
            "V25__agent_fork_schedule_role.sql",
            "V26__agent_approval_mode.sql",
            "V27__retire_legacy_tables_and_compat.sql",
            "V28__agent_delegated_task_observability.sql",
            "V29__agent_context_compaction.sql");
  }
}
