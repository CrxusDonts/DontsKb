package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.model.*;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {
      "backend.agent.worker-enabled=false",
      "backend.asset.enabled=false",
      "backend.agent.enabled=true",
      "backend.agent.model-settings.master-keys.v1=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
    })
class AgentModelSwitchingAcceptanceIT {
  @org.springframework.beans.factory.annotation.Autowired
  com.donts.backend.agent.application.model.ModelProviders modelProviders;

  @Autowired TaskStore tasks;
  @Autowired ConversationStore conversations;
  @Autowired ModelProfiles profiles;
  @Autowired TaskModelSelections selections;
  @Autowired IdentityApi identity;
  @Autowired javax.sql.DataSource dataSource;
  @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
  @Autowired com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory modelFactory;
  @Autowired com.donts.backend.agent.infrastructure.engine.model.AgentModelProperties properties;
  @Autowired com.donts.backend.agent.infrastructure.model.ModelSettingsProperties master;

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) {
    String url = required("TEST_DATABASE_URL");
    if (!url.matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/agent_test_[a-f0-9]+")) {
      throw new IllegalStateException("Explicit isolated TEST_DATABASE_URL required");
    }
    registry.add("spring.datasource.url", () -> url);
    registry.add("spring.datasource.username", () -> required("TEST_DATABASE_USER"));
    registry.add("spring.datasource.password", () -> required("TEST_DATABASE_PASSWORD"));
    registry.add("spring.data.redis.host", () -> "127.0.0.1");
    registry.add("spring.data.redis.port", () -> required("TEST_REDIS_PORT"));
    registry.add("spring.data.redis.password", () -> "");
  }

  static String required(String name) {
    String value = System.getenv(name);
    if (value == null || value.isBlank()) {
      throw new IllegalStateException("Missing " + name);
    }
    return value;
  }

  @Test
  void admissionAndLaterRequestsBindLatestSelectionWithoutRechargingReplay() throws Exception {
    String owner =
        identity
            .initialize(
                "switch-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-switch-password-2026")
            .id();
    var a = profiles.create(owner, command(owner, "A", "synthetic-a"));
    var b = profiles.create(owner, command(owner, "B", "synthetic-b"));
    long revision = profiles.list(owner, null, 20).revision();
    var selectionA =
        new ModelSelection("personal", a.id(), a.configurationVersionId(), a.revision(), revision);
    var selectionB =
        new ModelSelection("personal", b.id(), b.configurationVersionId(), b.revision(), revision);
    String conversation =
        conversations
            .createConversation(liveSession(owner), UUID.randomUUID().toString(), null, null)
            .id();
    selections.change(
        owner,
        conversation,
        new ModelSelectionCommand(UUID.randomUUID().toString(), 0L, selectionA));
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(liveSession(owner))
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("switch")
                .executionInputs(ExecutionInputs.empty())
                .build());
    assertThat(task.executionPolicy().modelVersion()).isEqualTo(a.configurationVersionId());
    assertThat(task.executionPolicy().initialOptions().reasoningEffort()).isNull();
    var lease = tasks.claim().orElseThrow();
    String requestA = UUID.randomUUID().toString();
    var first = selections.beginRequest(lease, requestA);
    assertThat(first.model().version()).isEqualTo(a.configurationVersionId());
    assertThat(
            conversations.snapshot(owner, conversation).tasks().getFirst().inFlightModelRequest())
        .isNotNull();
    selections.rememberPrivateContext(lease, first, "reasoning", "opaque-a");
    assertThat(selections.allowsPrivateContext(lease, first, "reasoning", "opaque-a")).isTrue();
    selections.change(
        owner,
        conversation,
        new ModelSelectionCommand(UUID.randomUUID().toString(), 1L, selectionB));
    String requestB = UUID.randomUUID().toString();
    var second = selections.beginRequest(lease, requestB);
    assertThat(second.model().version()).isEqualTo(b.configurationVersionId());
    assertThat(selections.allowsPrivateContext(lease, second, "reasoning", "opaque-a")).isFalse();
    selections.rememberPrivateContext(lease, second, "reasoning", "opaque-b");
    assertThat(selections.allowsPrivateContext(lease, second, "reasoning", "opaque-b")).isTrue();
    assertThat(selections.allowsPrivateContext(lease, first, "reasoning", "opaque-b")).isFalse();
    assertThat(first.model().version()).isEqualTo(a.configurationVersionId());
    assertThat(selections.beginRequest(lease, requestA).dispatchAllowed()).isFalse();
    selections.endRequest(lease, requestA);
    var current =
        conversations.snapshot(owner, conversation).tasks().getFirst().inFlightModelRequest();
    assertThat(current.requestId()).isEqualTo(requestB);
    selections.endRequest(lease, requestB);
    assertThat(
            conversations.snapshot(owner, conversation).tasks().getFirst().inFlightModelRequest())
        .isNull();
    assertThat(
            conversations
                .snapshot(owner, conversation)
                .tasks()
                .getFirst()
                .executionUsage()
                .modelCharges())
        .isEqualTo(2);
    tasks.cancel(owner, task.id());
  }

  @Test
  void racingSelectionAndBindingHasOneLinearOrder() throws Exception {
    String owner =
        identity
            .initialize(
                "race-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-race-password-2026")
            .id();
    var a = profiles.create(owner, command(owner, "A", "synthetic-a"));
    var b = profiles.create(owner, command(owner, "B", "synthetic-b"));
    long catalog = profiles.list(owner, null, 20).revision();
    var choiceA =
        new ModelSelection("personal", a.id(), a.configurationVersionId(), a.revision(), catalog);
    var choiceB =
        new ModelSelection("personal", b.id(), b.configurationVersionId(), b.revision(), catalog);
    String conversation =
        conversations
            .createConversation(liveSession(owner), UUID.randomUUID().toString(), null, null)
            .id();
    selections.change(
        owner, conversation, new ModelSelectionCommand(UUID.randomUUID().toString(), 0L, choiceA));
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(liveSession(owner))
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("race")
                .executionInputs(ExecutionInputs.empty())
                .build());
    var lease = tasks.claim().orElseThrow();
    var start = new java.util.concurrent.CountDownLatch(1);
    var ready = new java.util.concurrent.CountDownLatch(2);
    var executor = java.util.concurrent.Executors.newFixedThreadPool(2);
    try {
      var bound =
          executor.submit(
              () -> {
                ready.countDown();
                start.await();
                return selections.beginRequest(lease, UUID.randomUUID().toString());
              });
      var changed =
          executor.submit(
              () -> {
                ready.countDown();
                start.await();
                return selections.change(
                    owner,
                    conversation,
                    new ModelSelectionCommand(UUID.randomUUID().toString(), 1L, choiceB));
              });
      assertThat(ready.await(10, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      start.countDown();
      var first = bound.get(15, java.util.concurrent.TimeUnit.SECONDS);
      assertThat(changed.get(15, java.util.concurrent.TimeUnit.SECONDS).selection())
          .isEqualTo(choiceB);
      assertThat(first.model().version())
          .isIn(a.configurationVersionId(), b.configurationVersionId());
      var following = selections.beginRequest(lease, UUID.randomUUID().toString());
      assertThat(following.model().version()).isEqualTo(b.configurationVersionId());
      assertThat(first.selectionRevision())
          .isEqualTo(first.model().version().equals(a.configurationVersionId()) ? 1 : 2);
    } finally {
      start.countDown();
      executor.shutdownNow();
      tasks.cancel(owner, task.id());
    }
  }

  @Test
  void newAdmissionRequiresAnExplicitPersonalDefault() {
    String owner =
        identity
            .initialize(
                "missing-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-missing-password-2026")
            .id();
    String conversation =
        conversations
            .createConversation(liveSession(owner), UUID.randomUUID().toString(), null, null)
            .id();
    assertThatThrownBy(
            () ->
                tasks.enqueue(
                    EnqueueTaskCommand.builder()
                        .session(liveSession(owner))
                        .conversationId(conversation)
                        .operationId(UUID.randomUUID().toString())
                        .goal("must fail")
                        .executionInputs(ExecutionInputs.empty())
                        .build()))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
  }

  @Test
  void revocationWhileWaitingForConversationLockRejectsSelectionAndDispatch() throws Exception {
    String owner =
        identity
            .initialize(
                "revoke-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-revoke-password-2026")
            .id();
    var a = profiles.create(owner, command(owner, "A", "synthetic-a"));
    var b = profiles.create(owner, command(owner, "B", "synthetic-b"));
    long catalog = profiles.list(owner, null, 20).revision();
    var choiceA =
        new ModelSelection("personal", a.id(), a.configurationVersionId(), a.revision(), catalog);
    var choiceB =
        new ModelSelection("personal", b.id(), b.configurationVersionId(), b.revision(), catalog);
    String conversation =
        conversations
            .createConversation(liveSession(owner), UUID.randomUUID().toString(), null, null)
            .id();
    selections.change(
        owner, conversation, new ModelSelectionCommand(UUID.randomUUID().toString(), 0L, choiceA));
    String runToken = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
    SessionReference runSession = session(owner, runToken);
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(runSession)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("revoke")
                .executionInputs(ExecutionInputs.empty())
                .build());
    var lease = tasks.claim().orElseThrow();
    String changeToken = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
    SessionReference changeSession = session(owner, changeToken);
    var executor = java.util.concurrent.Executors.newSingleThreadExecutor();
    try {
      try (var lock = dataSource.getConnection()) {
        lock.setAutoCommit(false);
        try (var statement =
            lock.prepareStatement(
                "SELECT id FROM agent_conversations WHERE owner_id=? AND id=? FOR UPDATE")) {
          statement.setString(1, owner);
          statement.setString(2, conversation);
          statement.executeQuery().close();
        }
        var future =
            executor.submit(
                () ->
                    selections.changeForSession(
                        changeSession,
                        conversation,
                        new ModelSelectionCommand(UUID.randomUUID().toString(), 1L, choiceB)));
        awaitConversationLock(future);
        cn.dev33.satoken.stp.StpUtil.getStpLogic().logoutByTokenValue(changeToken);
        lock.commit();
        assertThatThrownBy(() -> future.get(10, java.util.concurrent.TimeUnit.SECONDS))
            .hasCauseInstanceOf(com.donts.backend.common.error.BusinessException.class)
            .satisfies(
                error ->
                    assertThat(
                            ((com.donts.backend.common.error.BusinessException) error.getCause())
                                .getCode())
                        .isEqualTo(com.donts.backend.common.error.ErrorCode.UNAUTHENTICATED));
      }
      assertThat(selections.get(owner, conversation).selection()).isEqualTo(choiceA);
      try (var lock = dataSource.getConnection()) {
        lock.setAutoCommit(false);
        try (var statement =
            lock.prepareStatement(
                "SELECT id FROM agent_conversations WHERE owner_id=? AND id=? FOR UPDATE")) {
          statement.setString(1, owner);
          statement.setString(2, conversation);
          statement.executeQuery().close();
        }
        var future =
            executor.submit(() -> selections.beginRequest(lease, UUID.randomUUID().toString()));
        awaitConversationLock(future);
        cn.dev33.satoken.stp.StpUtil.getStpLogic().logoutByTokenValue(runToken);
        lock.commit();
        assertThatThrownBy(() -> future.get(10, java.util.concurrent.TimeUnit.SECONDS))
            .hasCauseInstanceOf(com.donts.backend.common.error.BusinessException.class)
            .satisfies(
                error ->
                    assertThat(
                            ((com.donts.backend.common.error.BusinessException) error.getCause())
                                .getCode())
                        .isEqualTo(com.donts.backend.common.error.ErrorCode.UNAUTHENTICATED));
      }
      assertThat(
              conversations
                  .snapshot(owner, conversation)
                  .tasks()
                  .getFirst()
                  .executionUsage()
                  .modelCharges())
          .isZero();
    } finally {
      executor.shutdownNow();
      tasks.cancel(owner, task.id());
    }
  }

  private void awaitConversationLock(java.util.concurrent.Future<?> future) throws Exception {
    long until = System.nanoTime() + java.util.concurrent.TimeUnit.SECONDS.toNanos(10);
    while (System.nanoTime() < until) {
      if (future.isDone()) {
        future.get();
        throw new AssertionError("model operation completed before acquiring the held lock");
      }
      Integer waiting =
          jdbc.queryForObject(
              "SELECT count(*) FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE 'SELECT id FROM agent_conversations%FOR UPDATE%'",
              Integer.class);
      if (waiting != null && waiting > 0) {
        return;
      }
      Thread.onSpinWait();
    }
    throw new AssertionError("model operation did not wait on conversation lock");
  }

  private SessionReference session(String owner, String token) {
    try {
      String digest =
          java.util.HexFormat.of()
              .formatHex(
                  java.security.MessageDigest.getInstance("SHA-256")
                      .digest(token.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
      return new SessionReference(owner, digest);
    } catch (java.security.NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  @Test
  void initialSelectionAndSubmissionRevisionAreAtomicAndIdempotent() throws Exception {
    String owner =
        identity
            .initialize(
                "initial-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-initial-password-2026")
            .id();
    var session = liveSession(owner);
    var a = profiles.create(owner, command(owner, "A", "synthetic-a"));
    var b = profiles.create(owner, command(owner, "B", "synthetic-b"));
    long catalog = profiles.list(owner, null, 20).revision();
    var choiceA =
        new ModelSelection("personal", a.id(), a.configurationVersionId(), a.revision(), catalog);
    var choiceB =
        new ModelSelection("personal", b.id(), b.configurationVersionId(), b.revision(), catalog);
    String createOp = UUID.randomUUID().toString();
    String invalidOperation = UUID.randomUUID().toString();
    var staleChoice =
        new ModelSelection("personal", b.id(), "stale-version", b.revision(), catalog);
    assertThatThrownBy(
            () -> conversations.createConversation(session, invalidOperation, staleChoice))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_conversations WHERE owner_id=? AND operation_id=?",
                Integer.class,
                owner,
                invalidOperation))
        .isZero();
    var conversation = conversations.createConversation(session, createOp, choiceB);
    assertThat(selections.get(owner, conversation.id()).selection()).isEqualTo(choiceB);
    assertThat(conversations.createConversation(session, createOp, choiceB))
        .isEqualTo(conversation);
    assertThatThrownBy(() -> conversations.createConversation(session, createOp, choiceA))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    selections.change(
        owner,
        conversation.id(),
        new ModelSelectionCommand(UUID.randomUUID().toString(), 1L, choiceA));
    assertThat(conversations.createConversation(session, createOp, choiceB))
        .isEqualTo(conversation);
    assertThat(selections.get(owner, conversation.id()).selection()).isEqualTo(choiceA);
    String taskOp = UUID.randomUUID().toString();
    assertThatThrownBy(
            () ->
                tasks.enqueue(
                    EnqueueTaskCommand.builder()
                        .session(session)
                        .conversationId(conversation.id())
                        .operationId(taskOp)
                        .goal("goal")
                        .executionInputs(ExecutionInputs.empty())
                        .expectedSelectionRevision(1L)
                        .build()))
        .isInstanceOfSatisfying(
            com.donts.backend.common.error.BusinessException.class,
            error ->
                assertThat(error.getCode())
                    .isEqualTo(com.donts.backend.common.error.ErrorCode.REVISION_CONFLICT));
    var accepted =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation.id())
                .operationId(taskOp)
                .goal("goal")
                .executionInputs(ExecutionInputs.empty())
                .expectedSelectionRevision(2L)
                .build());
    assertThat(accepted.executionPolicy().modelVersion()).isEqualTo(a.configurationVersionId());
    assertThat(
            tasks
                .enqueue(
                    EnqueueTaskCommand.builder()
                        .session(session)
                        .conversationId(conversation.id())
                        .operationId(taskOp)
                        .goal("goal")
                        .executionInputs(ExecutionInputs.empty())
                        .expectedSelectionRevision(2L)
                        .build())
                .id())
        .isEqualTo(accepted.id());
    assertThatThrownBy(
            () ->
                tasks.enqueue(
                    EnqueueTaskCommand.builder()
                        .session(session)
                        .conversationId(conversation.id())
                        .operationId(taskOp)
                        .goal("goal")
                        .executionInputs(ExecutionInputs.empty())
                        .expectedSelectionRevision(1L)
                        .build()))
        .isInstanceOfSatisfying(
            com.donts.backend.common.error.BusinessException.class,
            error ->
                assertThat(error.getCode())
                    .isEqualTo(com.donts.backend.common.error.ErrorCode.OPERATION_CONFLICT));
    tasks.cancel(owner, accepted.id());
  }

  @Test
  void catalogPaginationIsOwnerScopedAndConcurrentCapacityIsFenced() throws Exception {
    String owner =
        identity
            .initialize(
                "capacity-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-capacity-password-2026")
            .id();
    String other =
        identity
            .initialize(
                "cursor-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-cursor-password-2026")
            .id();
    var service =
        PersonalModelFixture.createProvider(
            modelProviders, owner, "https://example.test/v1", "synthetic-shared");
    for (int index = 0; index < 49; index++) {
      profiles.create(owner, profileCommand(service.id(), "profile-" + index));
    }
    var first = profiles.list(owner, null, 20);
    assertThat(first.items()).hasSize(20);
    assertThat(first.nextCursor()).isNotBlank();
    assertThatThrownBy(() -> profiles.list(other, first.nextCursor(), 20))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    var second = profiles.list(owner, first.nextCursor(), 20);
    assertThat(second.items()).hasSize(20);
    assertThat(second.revision()).isEqualTo(first.revision());
    var start = new java.util.concurrent.CountDownLatch(1);
    var ready = new java.util.concurrent.CountDownLatch(2);
    var executor = java.util.concurrent.Executors.newFixedThreadPool(2);
    try {
      var one =
          executor.submit(
              () -> {
                ready.countDown();
                start.await();
                return profiles.create(owner, profileCommand(service.id(), "one"));
              });
      var two =
          executor.submit(
              () -> {
                ready.countDown();
                start.await();
                return profiles.create(owner, profileCommand(service.id(), "two"));
              });
      assertThat(ready.await(10, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      start.countDown();
      int succeeded = 0;
      for (var future : List.of(one, two)) {
        try {
          future.get(15, java.util.concurrent.TimeUnit.SECONDS);
          succeeded++;
        } catch (java.util.concurrent.ExecutionException error) {
          assertThat(error.getCause())
              .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
        }
      }
      assertThat(succeeded).isEqualTo(1);
      assertThatThrownBy(() -> profiles.list(owner, first.nextCursor(), 20))
          .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
      var all = profiles.list(owner, null, 50);
      assertThat(all.items()).hasSize(50);
      assertThat(all.nextCursor()).isNull();
    } finally {
      start.countDown();
      executor.shutdownNow();
    }
  }

  @Test
  void missingSelectionInitializesFromCurrentDefaultAndPreservesHistoricalTask() {
    String owner =
        identity
            .initialize(
                "legacy-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-legacy-password-2026")
            .id();
    var session = liveSession(owner);
    var a = profiles.create(owner, command(owner, "A", "synthetic-a"));
    var b = profiles.create(owner, command(owner, "B", "synthetic-b"));
    long catalog = profiles.list(owner, null, 20).revision();
    var choiceA =
        new ModelSelection("personal", a.id(), a.configurationVersionId(), a.revision(), catalog);
    var choiceB =
        new ModelSelection("personal", b.id(), b.configurationVersionId(), b.revision(), catalog);
    String conversation =
        conversations
            .createConversation(liveSession(owner), UUID.randomUUID().toString(), null, null)
            .id();
    selections.change(
        owner, conversation, new ModelSelectionCommand(UUID.randomUUID().toString(), 0L, choiceA));
    var original =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("old task")
                .executionInputs(ExecutionInputs.empty())
                .build());
    tasks.cancel(owner, original.id());
    jdbc.update(
        "UPDATE agent_conversations SET attributes=attributes-'modelSelection', model_selection_revision=1 WHERE owner_id=? AND id=?",
        owner,
        conversation);
    profiles.selectDefault(
        owner, new ModelDefaultCommand(UUID.randomUUID().toString(), catalog, choiceB));
    var next =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("new task")
                .executionInputs(ExecutionInputs.empty())
                .build());
    assertThat(next.executionPolicy().modelVersion()).isEqualTo(b.configurationVersionId());
    assertThat(selections.get(owner, conversation).selection().profileId()).isEqualTo(b.id());
    assertThat(conversations.snapshot(owner, conversation).tasks())
        .filteredOn(history -> history.id().equals(original.id()))
        .singleElement()
        .satisfies(
            history ->
                assertThat(history.executionPolicy().modelVersion())
                    .isEqualTo(a.configurationVersionId()));
    tasks.cancel(owner, next.id());
    jdbc.update(
        "UPDATE agent_conversations SET attributes=attributes-'modelSelection', model_selection_revision=1 WHERE owner_id=? AND id=?",
        owner,
        conversation);
    var update =
        command(owner, "A-updated", "synthetic-unused").toBuilder()
            .providerId(a.providerId())
            .baseRevision(a.revision())
            .build();
    profiles.update(owner, a.id(), update);
    var afterUpdate =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("still default")
                .executionInputs(ExecutionInputs.empty())
                .build());
    assertThat(afterUpdate.executionPolicy().modelVersion()).isEqualTo(b.configurationVersionId());
    assertThat(selections.get(owner, conversation).selection().profileId()).isEqualTo(b.id());
    tasks.cancel(owner, afterUpdate.id());
  }

  @Test
  void realProvenanceLedgerAndOfficialTransportPreserveOnlyCompatibleReasoning() throws Exception {
    var bodiesA = new java.util.concurrent.CopyOnWriteArrayList<String>();
    var bodiesB = new java.util.concurrent.CopyOnWriteArrayList<String>();
    var providerA = provider("model-a", "opaque-a", bodiesA);
    var providerB = provider("model-b", "opaque-b", bodiesB);
    boolean previousLoopback = properties.isAllowLoopbackHttp();
    properties.setAllowLoopbackHttp(true);
    providerA.start();
    providerB.start();
    try {
      String owner =
          identity
              .initialize(
                  "provenance-" + UUID.randomUUID().toString().substring(0, 12),
                  "isolated-provenance-password-2026")
              .id();
      var session = liveSession(owner);
      var a =
          profiles.create(
              owner,
              command(
                      owner,
                      "A",
                      "synthetic-a",
                      "http://127.0.0.1:" + providerA.getAddress().getPort())
                  .toBuilder()
                  .modelName("model-a")
                  .supportsVision(true)
                  .build());
      var b =
          profiles.create(
              owner,
              command(
                      owner,
                      "B",
                      "synthetic-b",
                      "http://127.0.0.1:" + providerB.getAddress().getPort())
                  .toBuilder()
                  .modelName("model-b")
                  .supportsVision(true)
                  .build());
      long catalog = profiles.list(owner, null, 20).revision();
      var choiceA =
          new ModelSelection("personal", a.id(), a.configurationVersionId(), a.revision(), catalog);
      var choiceB =
          new ModelSelection("personal", b.id(), b.configurationVersionId(), b.revision(), catalog);
      String conversation =
          conversations
              .createConversation(liveSession(owner), UUID.randomUUID().toString(), null, null)
              .id();
      selections.change(
          owner,
          conversation,
          new ModelSelectionCommand(UUID.randomUUID().toString(), 0L, choiceA));
      var task =
          tasks.enqueue(
              EnqueueTaskCommand.builder()
                  .session(session)
                  .conversationId(conversation)
                  .operationId(UUID.randomUUID().toString())
                  .goal("provenance")
                  .executionInputs(ExecutionInputs.empty())
                  .build());
      var lease = tasks.claim().orElseThrow();
      var model =
          new com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel(
              selections, modelFactory, lease);
      model.setModelGate(
          new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
      var user =
          io.agentscope.core.message.Msg.builder()
              .role(io.agentscope.core.message.MsgRole.USER)
              .textContent("hello")
              .build();
      var first =
          model.stream(
                  List.of(user),
                  List.of(),
                  io.agentscope.core.model.GenerateOptions.builder().build())
              .collectList()
              .block(java.time.Duration.ofSeconds(10));
      var nativeA =
          first.stream()
              .flatMap(part -> part.getContent().stream())
              .filter(io.agentscope.core.message.ThinkingBlock.class::isInstance)
              .findFirst()
              .orElseThrow();
      var strippedA =
          io.agentscope.core.message.ThinkingBlock.builder()
              .metadata(
                  Map.of(
                      "openai.reasoning.encrypted_content",
                      ((io.agentscope.core.message.ThinkingBlock) nativeA)
                          .getMetadata()
                          .get("openai.reasoning.encrypted_content")))
              .build();
      selections.change(
          owner,
          conversation,
          new ModelSelectionCommand(UUID.randomUUID().toString(), 1L, choiceB));
      var call =
          io.agentscope.core.message.ToolUseBlock.builder()
              .id("call-original")
              .name("read_doc")
              .input(Map.of("id", "original-document"))
              .build();
      var result =
          io.agentscope.core.message.ToolResultBlock.builder()
              .id("call-original")
              .name("read_doc")
              .output(
                  List.of(
                      io.agentscope.core.message.TextBlock.builder()
                          .text("original-result")
                          .build(),
                      new io.agentscope.core.message.ImageBlock(
                          new io.agentscope.core.message.URLSource(
                              "https://example.test/image.png"))))
              .build();
      var history =
          List.of(
              io.agentscope.core.message.Msg.builder()
                  .role(io.agentscope.core.message.MsgRole.ASSISTANT)
                  .content(strippedA, call)
                  .build(),
              io.agentscope.core.message.Msg.builder()
                  .role(io.agentscope.core.message.MsgRole.TOOL)
                  .content(result)
                  .build());
      var second =
          model.stream(
                  history, List.of(), io.agentscope.core.model.GenerateOptions.builder().build())
              .collectList()
              .block(java.time.Duration.ofSeconds(10));
      var nativeB =
          second.stream()
              .flatMap(part -> part.getContent().stream())
              .filter(io.agentscope.core.message.ThinkingBlock.class::isInstance)
              .findFirst()
              .orElseThrow();
      var strippedB =
          io.agentscope.core.message.ThinkingBlock.builder()
              .metadata(
                  Map.of(
                      "openai.reasoning.encrypted_content",
                      ((io.agentscope.core.message.ThinkingBlock) nativeB)
                          .getMetadata()
                          .get("openai.reasoning.encrypted_content")))
              .build();
      var thirdHistory = new ArrayList<>(history);
      thirdHistory.add(
          io.agentscope.core.message.Msg.builder()
              .role(io.agentscope.core.message.MsgRole.ASSISTANT)
              .content(strippedB)
              .build());
      model.stream(
              thirdHistory, List.of(), io.agentscope.core.model.GenerateOptions.builder().build())
          .collectList()
          .block(java.time.Duration.ofSeconds(10));
      assertThat(bodiesA).hasSize(1);
      assertThat(bodiesB).hasSize(2);
      assertThat(bodiesB.get(0))
          .doesNotContain("opaque-a")
          .contains(
              "call-original",
              "original-document",
              "original-result",
              "https://example.test/image.png");
      assertThat(bodiesB.get(1))
          .doesNotContain("opaque-a")
          .contains(
              "opaque-b", "call-original", "original-result", "https://example.test/image.png");
      tasks.cancel(owner, task.id());
    } finally {
      properties.setAllowLoopbackHttp(previousLoopback);
      providerA.stop(0);
      providerB.stop(0);
    }
  }

  private com.sun.net.httpserver.HttpServer provider(
      String model, String encrypted, List<String> bodies) throws Exception {
    var server =
        com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext(
        "/responses",
        exchange -> {
          bodies.add(
              new String(
                  exchange.getRequestBody().readAllBytes(),
                  java.nio.charset.StandardCharsets.UTF_8));
          var reasoning =
              Map.of(
                  "id",
                  "reason-" + model,
                  "type",
                  "reasoning",
                  "summary",
                  List.of(),
                  "encrypted_content",
                  encrypted);
          var response =
              Map.of(
                  "id",
                  "response-" + model,
                  "created_at",
                  1,
                  "model",
                  model,
                  "output",
                  List.of(reasoning),
                  "status",
                  "completed");
          byte[] data =
              ("data: "
                      + com.donts.backend.common.json.JsonUtils.toJson(
                          Map.of("type", "response.completed", "response", response))
                      + "\n\ndata: [DONE]\n\n")
                  .getBytes(java.nio.charset.StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, data.length);
          exchange.getResponseBody().write(data);
          exchange.close();
        });
    return server;
  }

  private SessionReference liveSession(String owner) {
    String token = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
    try {
      String digest =
          java.util.HexFormat.of()
              .formatHex(
                  java.security.MessageDigest.getInstance("SHA-256")
                      .digest(token.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
      return new SessionReference(owner, digest);
    } catch (java.security.NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  private ModelProfileCommand command(String owner, String name, String key) {
    return command(owner, name, key, "https://example.test/v1");
  }

  private ModelProfileCommand command(String owner, String name, String key, String url) {
    var provider = PersonalModelFixture.createProvider(modelProviders, owner, url, key);
    return profileCommand(provider.id(), name);
  }

  private ModelProfileCommand profileCommand(String providerId, String name) {
    return ModelProfileCommand.builder()
        .operationId(UUID.randomUUID().toString())
        .baseRevision(0L)
        .name(name)
        .providerId(providerId)
        .modelName("model-" + name)
        .enabled(true)
        .build();
  }
}
