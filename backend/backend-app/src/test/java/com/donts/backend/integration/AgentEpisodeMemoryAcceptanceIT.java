package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.memory.EpisodeMemorySearch;
import com.donts.backend.agent.application.memory.dto.EpisodeMemoryHit;
import com.donts.backend.identity.api.IdentityApi;
import java.util.Base64;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentEpisodeMemoryAcceptanceIT {
  @Autowired EpisodeMemorySearch search;
  @Autowired JdbcTemplate jdbc;
  @Autowired IdentityApi identity;

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) {
    String url = AgentExecutionResultsAcceptanceIT.required("TEST_DATABASE_URL");
    if (!url.matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/agent_test_[a-f0-9]+")) {
      throw new IllegalStateException("Explicit isolated TEST_DATABASE_URL required");
    }
    registry.add("spring.datasource.url", () -> url);
    registry.add(
        "spring.datasource.username",
        () -> AgentExecutionResultsAcceptanceIT.required("TEST_DATABASE_USER"));
    registry.add(
        "spring.datasource.password",
        () -> AgentExecutionResultsAcceptanceIT.required("TEST_DATABASE_PASSWORD"));
    registry.add("spring.data.redis.host", () -> "127.0.0.1");
    registry.add(
        "spring.data.redis.port",
        () -> AgentExecutionResultsAcceptanceIT.required("TEST_REDIS_PORT"));
    registry.add("spring.data.redis.password", () -> "");
    registry.add(
        "backend.agent.model-settings.master-keys.v1",
        () -> Base64.getEncoder().encodeToString(new byte[32]));
  }

  @Test
  void recallsRelevantEarlierTaskWithSourcesOnlyWhileEnabled() {
    jdbc.update(
        """
        INSERT INTO model_connections(id, provider, endpoint, credential_ref)
        VALUES ('episode-test', 'openai-compatible', 'https://provider.example/v1', 'server-primary')
        """);
    jdbc.update(
        """
        INSERT INTO configured_models(id, connection_id, model_name, config_version)
        VALUES ('episode-test', 'episode-test', 'synthetic', 'test')
        """);
    UUID owner = owner();
    UUID other = owner();
    UUID current = conversation(owner, "当前会话");
    UUID earlier = conversation(owner, "四月复盘");
    UUID foreign = conversation(other, "另一个账号");
    UUID relevant =
        task(owner, earlier, "整理发布复盘", "笔记".repeat(950) + "回滚演练 rollback drills已经完成", "completed");
    UUID history = task(owner, earlier, "回滚演练概况", "回滚演练和另一项工作", "completed");
    UUID delivery = delivery(owner, relevant, 1, "回滚演练手册");
    delivery(owner, relevant, 2, "不属于当前修订的交付");
    task(owner, current, "回滚演练", "当前会话", "completed");
    task(owner, earlier, "回滚演练", "仍在执行", "running");
    task(other, foreign, "回滚演练 rollback drills", "另一个账号", "completed");

    assertThat(search.search(owner, foreign, "回滚演练")).isEmpty();

    var chinese = search.search(owner, current, "以前的回滚演练手册");
    assertThat(chinese).extracting(EpisodeMemoryHit::taskId).containsExactly(relevant, history);
    assertThat(chinese.getFirst().conversationId()).isEqualTo(earlier);
    assertThat(chinese.getFirst().conversationTitle()).isEqualTo("四月复盘");
    assertThat(chinese.getFirst().answerExcerpt()).contains("回滚演练").hasSizeLessThan(505);
    assertThat(chinese.getFirst().deliveries())
        .singleElement()
        .satisfies(item -> assertThat(item.deliveryId()).isEqualTo(delivery));

    assertThat(search.search(owner, current, "What did we record about ROLLBACK drills?"))
        .extracting(EpisodeMemoryHit::taskId)
        .containsExactly(relevant);
    assertThat(search.search(owner, current, "quantum tea")).isEmpty();
    assertThat(search.search(owner, current, "四月复盘"))
        .extracting(EpisodeMemoryHit::taskId)
        .containsExactlyInAnyOrder(relevant, history);

    UUID onlyDeliveryMatches = task(owner, earlier, "分析附件", null, "completed");
    delivery(owner, onlyDeliveryMatches, 1, "Cedar bridge diagrams");
    assertThat(search.search(owner, current, "cedar bridge"))
        .extracting(EpisodeMemoryHit::taskId)
        .containsExactly(onlyDeliveryMatches);
    for (int i = 0; i < 8; i++) {
      task(owner, earlier, "Release notes digest", null, "completed");
    }
    assertThat(search.search(owner, current, "release notes digest")).hasSize(5);

    UUID removed = conversation(owner, "另一段历史");
    UUID removedTask = task(owner, removed, "Lost lighthouse", null, "cancelled");
    assertThat(search.search(owner, current, "lost lighthouse"))
        .extracting(EpisodeMemoryHit::taskId)
        .containsExactly(removedTask);
    jdbc.update("DELETE FROM agent_tasks WHERE id=?", removedTask.toString());
    jdbc.update("DELETE FROM agent_conversations WHERE id=?", removed.toString());
    assertThat(search.search(owner, current, "lost lighthouse")).isEmpty();

    jdbc.update(
        "INSERT INTO agent_memory_settings(owner_id, enabled) VALUES (?, false)", owner.toString());
    assertThat(search.search(owner, current, "回滚演练")).isEmpty();
  }

  private UUID owner() {
    String name = "episode-" + UUID.randomUUID().toString().substring(0, 12);
    return UUID.fromString(identity.initialize(name, "isolated-episode-password-2026").id());
  }

  private UUID conversation(UUID owner, String title) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        "INSERT INTO agent_conversations(id, owner_id, operation_id, title) VALUES (?, ?, ?, ?)",
        id.toString(),
        owner.toString(),
        UUID.randomUUID().toString(),
        title);
    return id;
  }

  private UUID task(UUID owner, UUID conversation, String goal, String answer, String status) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        """
        INSERT INTO agent_tasks(id, conversation_id, owner_id, operation_id, session_digest,
                                goal, original_goal, model_id, model_version, answer, status)
        VALUES (?, ?, ?, ?, 'episode-test', ?, ?, 'episode-test', 'test', ?, ?)
        """,
        id.toString(),
        conversation.toString(),
        owner.toString(),
        UUID.randomUUID().toString(),
        goal,
        goal,
        answer,
        status);
    return id;
  }

  private UUID delivery(UUID owner, UUID task, long revision, String label) {
    UUID id = UUID.randomUUID();
    jdbc.update(
        """
        INSERT INTO agent_task_deliveries(id, task_id, owner_id, goal_revision, ordinal, kind,
                                          label, status, requirement_json)
        VALUES (?, ?, ?, ?, 0, 'output', ?, 'delivered', '{}'::jsonb)
        """,
        id.toString(),
        task.toString(),
        owner.toString(),
        revision,
        label);
    return id;
  }
}
