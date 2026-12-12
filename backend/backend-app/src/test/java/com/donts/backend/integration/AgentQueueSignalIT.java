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
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** 专用 PG 验证真实任务提交与回滚的本进程唤醒。 */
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
  @Autowired com.donts.backend.agent.application.content.DocumentAuthoringService authoring;
  @Autowired com.donts.backend.agent.application.task.port.TaskFence fence;

  @Autowired
  com.donts.backend.agent.application.conversation.ConversationDocumentReads documentReads;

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
        owner,
        racingDoc.id(),
        racingDoc.revision(),
        "race-new",
        knowledge.parseMarkdown("new", java.util.List.of()).content());
    var newMaterial = materials.freeze(owner, racingDoc.id());
    var duplicate = materials.freeze(owner, racingDoc.id());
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
      var repeated =
          executor.submit(
              () -> {
                gate.await();
                return taskMaterials.saveMaterial(lease, duplicate);
              });
      gate.countDown();
      var first = left.get(10, java.util.concurrent.TimeUnit.SECONDS);
      var second = right.get(10, java.util.concurrent.TimeUnit.SECONDS);
      var sameRevision = repeated.get(10, java.util.concurrent.TimeUnit.SECONDS);
      assertThat(first.metadata().id()).isNotEqualTo(second.metadata().id());
      assertThat(first.metadata().revision()).isEqualTo(racingDoc.revision());
      assertThat(second.metadata().revision()).isEqualTo(racingDoc.revision() + 1);
      assertThat(first.metadata().sha256()).isNotEqualTo(second.metadata().sha256());
      assertThat(sameRevision.metadata().id()).isEqualTo(second.metadata().id());
      assertThat(
              taskMaterials
                  .material(lease, racingDoc.id(), racingDoc.revision())
                  .orElseThrow()
                  .metadata()
                  .id())
          .isEqualTo(first.metadata().id());
    }
    assertThat(taskMaterials.materialViews(lease)).hasSize(2);
    var pageDoc =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "page-race",
            knowledge.parseMarkdown("x".repeat(13000), java.util.List.of()).content(),
            null,
            null);
    var wrappedKnowledge =
        org.mockito.Mockito.mock(com.donts.backend.knowledge.api.KnowledgeApi.class);
    var laterArrived = new java.util.concurrent.CountDownLatch(1);
    var readTools =
        new com.donts.backend.agent.infrastructure.engine.contentedit.DocumentAuthoringTools(
            authoring,
            wrappedKnowledge,
            fence,
            documentReads,
            reactor.core.scheduler.Schedulers.boundedElastic());
    var readToolkit = readTools.readOnlyToolkit(lease, () -> true);
    boolean concurrent =
        ((io.agentscope.core.tool.ToolBase)
                readToolkit.getTool(
                    com.donts.backend.agent.domain.task.model.AgentToolNames.READ_DOC))
            .isConcurrencySafe();
    assertThat(concurrent).isTrue();
    org.mockito.Mockito.when(
            wrappedKnowledge.readSnapshot(
                org.mockito.ArgumentMatchers.eq(owner),
                org.mockito.ArgumentMatchers.eq(pageDoc.id())))
        .thenAnswer(call -> knowledge.readSnapshot(owner, pageDoc.id()));
    var renderCount = new java.util.concurrent.atomic.AtomicInteger();
    org.mockito.Mockito.when(wrappedKnowledge.renderMarkdown(org.mockito.ArgumentMatchers.any()))
        .thenAnswer(
            call -> {
              int seq = renderCount.incrementAndGet();
              if (seq == 1 && !laterArrived.await(5, java.util.concurrent.TimeUnit.SECONDS)) {
                throw new IllegalStateException("later page did not arrive");
              }
              try {
                return knowledge.renderMarkdown(call.getArgument(0));
              } finally {
                laterArrived.countDown();
              }
            });
    String id = pageDoc.id();
    var firstRead =
        io.agentscope.core.message.ToolUseBlock.builder()
            .id("page-0")
            .name(com.donts.backend.agent.domain.task.model.AgentToolNames.READ_DOC)
            .input(java.util.Map.of("documentId", id, "offset", 0))
            .content("{\"documentId\":\"" + id + "\",\"offset\":0}")
            .build();
    var secondRead =
        io.agentscope.core.message.ToolUseBlock.builder()
            .id("page-1")
            .name(com.donts.backend.agent.domain.task.model.AgentToolNames.READ_DOC)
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
    materials.read(lease, pageDoc.id(), 0);
    var frozenCount = taskMaterials.materialViews(lease).size();
    assertThat(frozenCount).isEqualTo(3);
    // 只留最后一个名额，让两个并发写入竞争它。
    for (int i = frozenCount; i < 19; i++) {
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
    var editCommand =
        com.donts.backend.agent.application.content.dto.DocumentEditCommand.builder()
            .documentId(doc.id())
            .baseRevision(doc.revision())
            .title("new title")
            .operations(
                java.util.List.of(
                    new com.donts.backend.agent.application.content.dto.DocumentEditOp.ReplaceText(
                        null, "body", "updated body")))
            .build();
    var writeResult =
        authoring.edit(
            editLease,
            "queue-edit",
            editCommand,
            com.donts.backend.agent.domain.task.model.ApprovalMode.DEFAULT,
            null);
    assertThat(writeResult)
        .isInstanceOf(
            com.donts.backend.agent.application.content.dto.DocumentWriteResult.PendingProposal
                .class);
    var pending =
        (com.donts.backend.agent.application.content.dto.DocumentWriteResult.PendingProposal)
            writeResult;
    var proposal = approvals.inspect(owner, pending.proposalId());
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
