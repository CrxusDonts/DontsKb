package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.TaskDelivery;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.infrastructure.execution.task.TaskQueueSignal;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** 专用 PG 验证真实任务提交与回滚的本进程唤醒。 */
@EnabledIfEnvironmentVariable(
    named = "TEST_DATABASE_URL",
    matches = "jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/agent_test_[a-f0-9]+")
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class AgentQueueSignalIT {
  @org.springframework.beans.factory.annotation.Autowired
  com.donts.backend.agent.application.model.ModelProviders modelProviders;

  @Autowired TaskStore tasks;
  @Autowired ConversationStore conversations;
  @Autowired TaskMaterialStore taskMaterials;
  @Autowired TaskStreamStore streams;
  @Autowired TaskDelivery taskDelivery;
  @Autowired com.donts.backend.agent.application.model.ModelProfiles modelProfiles;
  @Autowired IdentityApi identity;
  @Autowired com.donts.backend.knowledge.api.KnowledgeApi knowledge;
  @Autowired com.donts.backend.agent.application.approval.ApprovalService approvals;
  @Autowired com.donts.backend.agent.application.content.DocumentCandidates documentCandidates;
  @Autowired com.donts.backend.agent.application.material.KnowledgeMaterials materials;
  @Autowired TaskQueueSignal signal;
  @Autowired PlatformTransactionManager transactionManager;

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry registry) {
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
    registry.add(
        "backend.agent.model-settings.master-keys.v1",
        () -> java.util.Base64.getEncoder().encodeToString(new byte[32]));
  }

  private static String required(String name) {
    String value = System.getenv(name);
    if (value == null || value.isBlank()) {
      throw new IllegalStateException("Missing " + name);
    }
    return value;
  }

  @Test
  void enqueueOnlyWakesAfterActualCommitAndRollbackDoesNotWake() throws Exception {
    String owner =
        identity
            .initialize(
                "queue-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-contract-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    String token = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
    String digest =
        HexFormat.of()
            .formatHex(
                MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.UTF_8)));
    SessionReference session = new SessionReference(owner, digest);
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    TransactionTemplate tx = new TransactionTemplate(transactionManager);
    tx.executeWithoutResult(
        status -> {
          tasks.enqueue(
              EnqueueTaskCommand.builder()
                  .session(session)
                  .conversationId(conversation)
                  .operationId(UUID.randomUUID().toString())
                  .goal("rollback")
                  .build());
          try {
            assertThat(signal.await(Duration.ofMillis(10))).isFalse();
          } catch (InterruptedException e) {
            throw new IllegalStateException(e);
          }
          status.setRollbackOnly();
        });
    assertThat(signal.await(Duration.ofMillis(20))).isFalse();
    var queued =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("commit")
                .build());
    assertThat(signal.await(Duration.ofSeconds(1))).isTrue();
    var lease = tasks.claim().orElseThrow();
    assertThat(tasks.claim()).isEmpty();
    var racingDoc =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "race-old",
            knowledge.parseMarkdown("old", java.util.List.of()).content(),
            null,
            null);
    var oldMaterial = materials.freeze(owner, racingDoc.id());
    knowledge.saveDocument(
        owner, racingDoc.id(), racingDoc.revision(), "race-new", racingDoc.content());
    var newMaterial = materials.freeze(owner, racingDoc.id());
    try (var executor = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
      var gate = new java.util.concurrent.CountDownLatch(1);
      var left =
          executor.submit(
              () -> {
                gate.await();
                return taskMaterials.saveMaterial(lease, oldMaterial);
              });
      var right =
          executor.submit(
              () -> {
                gate.await();
                return taskMaterials.saveMaterial(lease, newMaterial);
              });
      gate.countDown();
      var first = left.get(10, java.util.concurrent.TimeUnit.SECONDS);
      var second = right.get(10, java.util.concurrent.TimeUnit.SECONDS);
      assertThat(first.metadata().id()).isEqualTo(second.metadata().id());
      assertThat(first.metadata().revision()).isEqualTo(second.metadata().revision());
      assertThat(first.metadata().sha256()).isEqualTo(second.metadata().sha256());
    }
    assertThat(taskMaterials.materialViews(lease)).hasSize(1);
    var pageDoc =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "page-race",
            knowledge.parseMarkdown("x".repeat(13000), java.util.List.of()).content(),
            null,
            null);
    var wrapped =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.application.material.KnowledgeMaterials.class);
    var laterArrived = new java.util.concurrent.CountDownLatch(1);
    var readTools =
        new com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools(
            org.mockito.Mockito.mock(com.donts.backend.knowledge.api.KnowledgeSearchApi.class),
            wrapped,
            reactor.core.scheduler.Schedulers.boundedElastic());
    var readToolkit = readTools.toolkit(lease);
    boolean concurrent =
        ((io.agentscope.core.tool.ToolBase) readToolkit.getTool("read_document"))
            .isConcurrencySafe();
    org.mockito.Mockito.when(
            wrapped.read(
                org.mockito.ArgumentMatchers.eq(lease),
                org.mockito.ArgumentMatchers.eq(pageDoc.id()),
                org.mockito.ArgumentMatchers.anyInt()))
        .thenAnswer(
            call -> {
              int offset = call.getArgument(2);
              if (concurrent
                  && offset == 0
                  && !laterArrived.await(5, java.util.concurrent.TimeUnit.SECONDS)) {
                throw new IllegalStateException("later page did not arrive");
              }
              try {
                return materials.read(lease, pageDoc.id(), offset);
              } finally {
                if (offset == 12000) {
                  laterArrived.countDown();
                }
              }
            });
    String id = pageDoc.id();
    var firstRead =
        io.agentscope.core.message.ToolUseBlock.builder()
            .id("page-0")
            .name("read_document")
            .input(java.util.Map.of("documentId", id, "offset", 0))
            .content("{\"documentId\":\"" + id + "\",\"offset\":0}")
            .build();
    var secondRead =
        io.agentscope.core.message.ToolUseBlock.builder()
            .id("page-1")
            .name("read_document")
            .input(java.util.Map.of("documentId", id, "offset", 12000))
            .content("{\"documentId\":\"" + id + "\",\"offset\":12000}")
            .build();
    var readResult =
        readToolkit
            .callTools(
                java.util.List.of(firstRead, secondRead),
                null,
                org.mockito.Mockito.mock(io.agentscope.core.agent.Agent.class),
                io.agentscope.core.agent.RuntimeContext.builder()
                    .userId(owner)
                    .sessionId(lease.runId())
                    .build())
            .block(java.time.Duration.ofSeconds(15));
    assertThat(readResult)
        .hasSize(2)
        .allSatisfy(
            result ->
                assertThat(result.getState())
                    .isNotEqualTo(io.agentscope.core.message.ToolResultState.ERROR));
    assertThat(taskMaterials.materialViews(lease)).hasSize(2);
    for (int i = 0; i < 17; i++) {
      var doc =
          knowledge.createDocument(
              owner,
              UUID.randomUUID().toString(),
              "budget-" + i,
              knowledge.parseMarkdown("body", java.util.List.of()).content(),
              null,
              null);
      taskMaterials.saveMaterial(lease, materials.freeze(owner, doc.id()));
    }
    var extraOne =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "extra-1",
            knowledge.parseMarkdown("one", java.util.List.of()).content(),
            null,
            null);
    var extraTwo =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "extra-2",
            knowledge.parseMarkdown("two", java.util.List.of()).content(),
            null,
            null);
    var candidateOne = materials.freeze(owner, extraOne.id());
    var candidateTwo = materials.freeze(owner, extraTwo.id());
    try (var executor = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
      var gate = new java.util.concurrent.CountDownLatch(1);
      var left =
          executor.submit(
              () -> {
                gate.await();
                return taskMaterials.saveMaterial(lease, candidateOne);
              });
      var right =
          executor.submit(
              () -> {
                gate.await();
                return taskMaterials.saveMaterial(lease, candidateTwo);
              });
      gate.countDown();
      int successes = 0;
      int rejected = 0;
      for (var result : java.util.List.of(left, right)) {
        try {
          result.get(10, java.util.concurrent.TimeUnit.SECONDS);
          successes++;
        } catch (java.util.concurrent.ExecutionException expected) {
          assertThat(expected.getCause())
              .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
          rejected++;
        }
      }
      assertThat(successes).isEqualTo(1);
      assertThat(rejected).isEqualTo(1);
    }
    assertThat(taskMaterials.materialViews(lease)).hasSize(20);
    tasks.finish(lease, null, "execution_interrupted");
    assertThat(signal.await(Duration.ofMillis(20))).isFalse();
    tasks.resume(session, queued.id(), UUID.randomUUID().toString(), 1);
    assertThat(signal.await(Duration.ofSeconds(1))).isTrue();
    var resumed = tasks.claim().orElseThrow();
    tasks.finish(
        resumed,
        taskDelivery.assess(
            tasks.loadRunInput(resumed),
            new EngineRunResult.Completed("completed", java.util.List.of())),
        null);
    var doc =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "queue test",
            knowledge.parseMarkdown("body", java.util.List.of()).content(),
            null,
            null);
    var editTask =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("change title")
                .build());
    assertThat(signal.await(Duration.ofSeconds(1))).isTrue();
    var editLease = tasks.claim().orElseThrow();
    var candidate =
        documentCandidates.prepare(
            editLease,
            "queue-call",
            com.donts.backend.agent.application.content.dto.CandidateCommand.builder()
                .mode(com.donts.backend.agent.application.content.dto.CandidateMode.EDIT)
                .documentId(doc.id())
                .baseRevision((long) doc.revision())
                .title("new title")
                .operations(java.util.List.of())
                .build());
    var proposal =
        documentCandidates
            .request(
                editLease,
                "queue-ask",
                candidate.candidateId(),
                candidate.candidateVersion(),
                candidate.digest())
            .proposal();
    tasks.finish(editLease, null, "approval_required");
    assertThat(signal.await(Duration.ofMillis(20))).isFalse();
    tx.executeWithoutResult(
        status -> {
          approvals.confirm(
              session, proposal.id(), UUID.randomUUID().toString(), proposal.digest());
          try {
            assertThat(signal.await(Duration.ofMillis(10))).isFalse();
          } catch (InterruptedException e) {
            throw new IllegalStateException(e);
          }
          status.setRollbackOnly();
        });
    assertThat(signal.await(Duration.ofMillis(20))).isFalse();
    approvals.confirm(session, proposal.id(), UUID.randomUUID().toString(), proposal.digest());
    assertThat(signal.await(Duration.ofSeconds(1))).isTrue();
    var lastLease = tasks.claim().orElseThrow();
    assertThat(lastLease.taskId()).isEqualTo(editTask.id());
    var ready = new java.util.concurrent.CountDownLatch(1);
    var release = new java.util.concurrent.CountDownLatch(1);
    try (var executor = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
      var late =
          executor.submit(
              () -> {
                ready.countDown();
                release.await();
                var batch =
                    new com.donts.backend.agent.application.task.dto.StreamDeltaBatch(
                        UUID.randomUUID().toString(),
                        1,
                        java.util.List.of(
                            new com.donts.backend.agent.application.task.dto.DeltaPart(
                                "text", "late")));
                streams.appendDeltas(lastLease, batch);
                return null;
              });
      assertThat(ready.await(2, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
      tasks.cancel(owner, editTask.id());
      release.countDown();
      org.assertj.core.api.Assertions.assertThatThrownBy(
              () -> late.get(5, java.util.concurrent.TimeUnit.SECONDS))
          .isInstanceOf(java.util.concurrent.ExecutionException.class)
          .hasCauseInstanceOf(com.donts.backend.common.error.BusinessException.class);
    }
  }
}
