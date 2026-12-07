package com.donts.backend.agent.infrastructure.persistence.memory;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.infrastructure.persistence.model.TaskModelSelectionMapper;
import java.util.Map;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

/** 验证记忆回顾与会话模型选择 Mapper 已完全迁移至基表查询并移除视图与级联外键依赖。 */
class MemoryReviewMapperSqlTest {
  @Test
  void bindsMemoryReviewAndSelectionQueriesDirectlyAgainstBaseTables() {
    Configuration cfg = new Configuration();
    cfg.setMapUnderscoreToCamelCase(true);
    cfg.addMapper(MemoryReviewMapper.class);
    cfg.addMapper(TaskModelSelectionMapper.class);

    String enqueueSql =
        cfg.getMappedStatement(MemoryReviewMapper.class.getName() + ".enqueue")
            .getBoundSql(Map.of("owner", "owner-1", "message", "msg-1"))
            .getSql();
    assertThat(enqueueSql)
        .contains(
            "agent_conversation_messages",
            "agent_tasks",
            "agent_account_settings",
            "agent_task_actions",
            "setting_type = 'memory'",
            "evidenceAfter",
            "evidenceMessageId",
            "interval '90 days'",
            "m.action = 'new_task'",
            "m.action = 'steer'")
        .doesNotContain("agent_memory_review_sources", "agent_memory_reviews_waiting_for_model");

    String claimSql =
        cfg.getMappedStatement(MemoryReviewMapper.class.getName() + ".claim")
            .getBoundSql(30_000L)
            .getSql();
    assertThat(claimSql)
        .contains(
            "review_sources AS NOT MATERIALIZED",
            "waiting_reviews AS NOT MATERIALIZED",
            "'queued', 'running', 'stopping', 'waiting_confirmation'",
            "FOR UPDATE OF q SKIP LOCKED")
        .doesNotContain("agent_memory_review_sources", "agent_memory_reviews_waiting_for_model");

    MemoryReviewClaim claim = new MemoryReviewClaim("owner-1", "msg-1", "token-1");
    String sourceRowSql =
        cfg.getMappedStatement(MemoryReviewMapper.class.getName() + ".sourceRow")
            .getBoundSql(claim)
            .getSql();
    assertThat(sourceRowSql)
        .contains("agent_conversation_messages", "agent_tasks", "assistant_context")
        .doesNotContain("agent_memory_review_sources", "agent_memory_reviews_waiting_for_model");

    String pruneSql =
        cfg.getMappedStatement(MemoryReviewMapper.class.getName() + ".pruneObservations")
            .getBoundSql(null)
            .getSql();
    assertThat(pruneSql)
        .contains(
            "DELETE FROM agent_memory_embeddings",
            "DELETE FROM agent_memories",
            "FOR UPDATE SKIP LOCKED");
    assertThat(pruneSql.indexOf("DELETE FROM agent_memory_embeddings"))
        .isLessThan(pruneSql.indexOf("DELETE FROM agent_memories"));

    String usedSelectionSql =
        cfg.getMappedStatement(TaskModelSelectionMapper.class.getName() + ".usedSelection")
            .getBoundSql(
                Map.of(
                    "owner",
                    "owner-1",
                    "conversation",
                    "conv-1",
                    "task",
                    "task-1",
                    "message",
                    "msg-1"))
            .getSql();
    assertThat(usedSelectionSql)
        .contains(
            "agent_conversations",
            "agent_conversation_messages",
            "agent_tasks",
            "agent_account_settings",
            "agent_model_calls")
        .doesNotContain("agent_memory_review_sources", "agent_memory_reviews_waiting_for_model");
  }
}
