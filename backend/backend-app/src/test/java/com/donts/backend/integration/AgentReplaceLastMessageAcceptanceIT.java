package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import cn.dev33.satoken.stp.StpUtil;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.DocumentCreateContent;
import com.donts.backend.agent.application.approval.dto.PrepareProposalCommand;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.dto.UserInputContent;
import com.donts.backend.agent.application.approval.dto.UserInputOption;
import com.donts.backend.agent.application.approval.dto.UserInputProposalContent;
import com.donts.backend.agent.application.approval.dto.UserInputQuestion;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.conversation.dto.AgentEventView;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ForkAnchor;
import com.donts.backend.agent.application.conversation.dto.FrozenConversationContext;
import com.donts.backend.agent.application.conversation.dto.SaveConversationCompactionCommand;
import com.donts.backend.agent.application.conversation.port.ConversationAutoTitleStore;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionStore;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.memory.EpisodeMemorySearch;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.task.AgentService;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
@DirtiesContext
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = {
      "backend.agent.worker-enabled=false",
      "backend.asset.enabled=false",
      "backend.agent.model-settings.master-keys.v1=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
    })
class AgentReplaceLastMessageAcceptanceIT {
  private static final ObjectMapper JSON = new ObjectMapper();

  @Container
  static final PostgreSQLContainer POSTGRES =
      new PostgreSQLContainer(
          DockerImageName.parse("pgvector/pgvector:0.8.2-pg17")
              .asCompatibleSubstituteFor("postgres"));

  @Container
  static final GenericContainer<?> REDIS =
      new GenericContainer<>("redis:7.4.2-alpine").withExposedPorts(6379);

  @Autowired IdentityApi identity;
  @Autowired ModelProfiles profiles;
  @Autowired ModelProviders providers;
  @Autowired ConversationStore conversations;
  @Autowired ConversationAutoTitleStore autoTitleStore;
  @Autowired ConversationCompactionStore compactions;
  @Autowired ConversationWorkingSetStore workingSets;
  @Autowired EpisodeMemorySearch episodeSearch;
  @Autowired AgentService agent;
  @Autowired TaskStore tasks;
  @Autowired ApprovalStore approvals;
  @Autowired JdbcTemplate jdbc;
  @LocalServerPort int port;

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
    registry.add("spring.datasource.username", POSTGRES::getUsername);
    registry.add("spring.datasource.password", POSTGRES::getPassword);
    registry.add("spring.data.redis.host", REDIS::getHost);
    registry.add("spring.data.redis.port", () -> REDIS.getMappedPort(6379));
    registry.add("spring.data.redis.password", () -> "");
  }

  @Test
  void replaceCompletedLastTurnIsolatesSnapshotSseContextWorkingSetForkMemoryAndSupportsReplay()
      throws Exception {
    String owner =
        identity.initialize("replace-" + uuid().substring(0, 8), "replace-pass-2026").id();
    String token = StpUtil.getStpLogic().createLoginSession(owner);
    SessionReference session = session(owner, token);
    PersonalModelFixture.select(providers, profiles, owner);

    String convId = createConversation(token);
    String otherConvId = createConversation(token);

    // 1. 完成首轮任务（保留在历史中）
    JsonNode turn1Resp = postMessage(token, convId, uuid(), "第一轮保留问题", null, null, 200);
    String turn1Id = turn1Resp.path("data").path("task").path("id").asText();
    RunLease lease1 = claimTask(turn1Id);
    completeTask(lease1, "第一轮保留回答");

    // 2. 完成第二轮任务，写入文档阅读、记忆更新事件与情景向量，并附加一条 steer 消息
    JsonNode turn2Resp = postMessage(token, convId, uuid(), "旧二轮提问_OLD_UNIQUE", null, null, 200);
    String turn2Id = turn2Resp.path("data").path("task").path("id").asText();
    String turn2TriggerId = turn2Resp.path("data").path("userMessage").path("id").asText();
    RunLease lease2 = claimTask(turn2Id);
    workingSets.recordRead(lease2, uuid(), "旧轮次独有文档", 1L);
    // 在运行期间追加 steer 消息，目标修订推进到 2
    JsonNode steerResp =
        httpJson(
            "POST",
            "/api/v1/agent/conversations/" + convId + "/messages",
            token,
            "{\"operationId\":\""
                + uuid()
                + "\",\"content\":\"补充旧引导\",\"action\":\"steer\",\"targetTaskId\":\""
                + turn2Id
                + "\",\"expectedGoalRevision\":1}",
            200);
    String steerMsgId = steerResp.path("data").path("userMessage").path("id").asText();
    // 结束旧运行重入队后再领取完成修订 2
    tasks.finish(
        lease2,
        new DeliveryAssessment(DeliveryVerdict.COMPLETE, List.of(), "会被丢弃", null, null),
        null);
    RunLease lease2Rev2 = claimTask(turn2Id);
    assertThat(lease2Rev2.goalRevision()).isEqualTo(2L);
    completeTask(lease2Rev2, "旧回答独有标记_OLD_MARKER");

    // 为旧二轮构造 memory_updated 事件与情景向量记录
    String memoryEventId = uuid();
    long memSeq =
        jdbc.queryForObject(
            "UPDATE agent_conversations SET sequence = sequence + 1 WHERE id = ? RETURNING sequence",
            Long.class,
            convId);
    jdbc.update(
        """
        INSERT INTO agent_events(event_id, conversation_id, task_id, sequence, kind, payload)
        VALUES (?, ?, ?, ?, 'memory_updated',
          CAST('{"memoryUpdate":{"taskId":"%s","source":"tool","items":[{"id":"mem-1","summary":"旧记忆","action":"created"}]}}' AS jsonb))
        """
            .formatted(turn2Id),
        memoryEventId,
        convId,
        turn2Id,
        memSeq);
    jdbc.update(
        """
        INSERT INTO agent_episode_embeddings(
          task_id, owner_id, conversation_id, content_hash, embedding_fingerprint, embedding_dim, embedding, task_updated_at)
        VALUES (?, ?, ?, 'hash-old', 'fp-1', 3, CAST('[0.1,0.2,0.3]' AS vector), now())
        """,
        turn2Id,
        owner,
        convId);

    // 确认替换前旧任务在快照、记忆回顾队列、情景搜索、工作集均可见
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_memory_reviews WHERE message_id IN (?, ?) AND finished_at IS NULL",
                Integer.class,
                turn2TriggerId,
                steerMsgId))
        .isEqualTo(2);
    assertThat(
            episodeSearch.search(
                UUID.fromString(owner), UUID.fromString(otherConvId), "OLD_MARKER"))
        .isNotEmpty();

    // 尝试替换非最新轮次（turn1）必须被 409 拒绝
    postMessage(token, convId, uuid(), "企图修改第一轮", turn1Id, 1L, 409);

    long seqBeforeReplace = conversations.currentSequence(owner, convId);

    // 3. 发起最近一轮替换（正文刻意像进度查询，验证路由防劫持）
    String replaceOpId = uuid();
    JsonNode replaced = postMessage(token, convId, replaceOpId, "进度怎么样了，改用新口径重算", turn2Id, 2L, 200);
    assertThat(replaced.path("data").path("resolution").asText()).isEqualTo("task_replaced");
    assertThat(replaced.path("data").path("supersededTaskId").asText()).isEqualTo(turn2Id);
    JsonNode assistantNode = replaced.path("data").path("assistantMessage");
    assertThat(assistantNode.isMissingNode() || assistantNode.isNull()).isTrue();
    String newTaskId = replaced.path("data").path("task").path("id").asText();
    assertThat(newTaskId).isNotBlank().isNotEqualTo(turn2Id);

    // 4. 相同 operationId 幂等重放原样返回 task_replaced + supersededTaskId，改正文返回 409
    JsonNode replayed = postMessage(token, convId, replaceOpId, "进度怎么样了，改用新口径重算", turn2Id, 2L, 200);
    assertThat(replayed.path("data").path("resolution").asText()).isEqualTo("task_replaced");
    assertThat(replayed.path("data").path("supersededTaskId").asText()).isEqualTo(turn2Id);
    assertThat(replayed.path("data").path("task").path("id").asText()).isEqualTo(newTaskId);
    postMessage(token, convId, replaceOpId, "篡改后的正文", turn2Id, 2L, 409);

    // 5. GET /snapshot 排除旧任务、旧触发/steer 消息与旧 memoryUpdates
    JsonNode snapshotJson =
        httpJson("GET", "/api/v1/agent/conversations/" + convId + "/snapshot", token, null, 200);
    assertThat(snapshotJson.path("data").path("tasks")).hasSize(2);
    assertThat(snapshotJson.path("data").path("tasks").get(0).path("id").asText())
        .isEqualTo(turn1Id);
    assertThat(snapshotJson.path("data").path("tasks").get(1).path("id").asText())
        .isEqualTo(newTaskId);
    assertThat(snapshotJson.toString()).doesNotContain(turn2Id, turn2TriggerId, steerMsgId);
    assertThat(snapshotJson.path("data").path("memoryUpdates")).isEmpty();

    // 6. SSE 增量顺序：旧任务 TASK(supersededByTaskId=newTaskId) -> 新 MESSAGE -> 新 TASK(带 contextUsage)
    List<AgentEventView> incremental = conversations.events(owner, convId, seqBeforeReplace);
    assertThat(incremental).hasSizeGreaterThanOrEqualTo(3);
    assertThat(incremental.get(0).kind()).isEqualTo(ConversationEventKind.TASK.getCode());
    assertThat(incremental.get(0).payload().task().id()).isEqualTo(turn2Id);
    assertThat(incremental.get(0).payload().task().supersededByTaskId()).isEqualTo(newTaskId);
    assertThat(incremental.get(1).kind()).isEqualTo(ConversationEventKind.MESSAGE.getCode());
    assertThat(incremental.get(1).payload().message().content()).isEqualTo("进度怎么样了，改用新口径重算");
    assertThat(incremental.get(2).kind()).isEqualTo(ConversationEventKind.TASK.getCode());
    assertThat(incremental.get(2).payload().task().id()).isEqualTo(newTaskId);
    assertThat(incremental.get(2).payload().contextUsage()).isNotNull();
    assertThat(incremental.get(2).payload().contextUsage().historyTurns()).isEqualTo(1);

    // 7. 领取新任务时历史窗口与工作集零旧任务痕迹
    RunLease newLease = claimTask(newTaskId);
    FrozenConversationContext frozen = workingSets.frozen(owner, newTaskId, 1L).orElseThrow();
    assertThat(frozen.history().exchanges())
        .extracting(exchange -> exchange.question())
        .containsExactly("第一轮保留问题");
    assertThat(workingSets.documentReads(owner, convId)).isEmpty();

    // 8. 记忆回顾待处理项、情景向量表与跨会话情景召回均已清理/排除旧任务
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_memory_reviews WHERE message_id IN (?, ?) AND finished_at IS NULL",
                Integer.class,
                turn2TriggerId,
                steerMsgId))
        .isZero();
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_episode_embeddings WHERE task_id = ?",
                Integer.class,
                turn2Id))
        .isZero();
    assertThat(
            episodeSearch.search(
                UUID.fromString(owner), UUID.fromString(otherConvId), "OLD_MARKER"))
        .isEmpty();

    // 9. 分支对话不会复活旧任务与旧消息
    completeTask(newLease, "新二轮权威回答");
    var forked =
        conversations.forkConversation(
            session, convId, uuid(), new ForkAnchor("task_answer", newTaskId, 1L));
    ConversationSnapshot forkedSnap = conversations.snapshot(owner, forked.id());
    assertThat(forkedSnap.messages())
        .extracting(msg -> msg.content())
        .contains("第一轮保留问题", "第一轮保留回答", "进度怎么样了，改用新口径重算", "新二轮权威回答")
        .doesNotContain("旧二轮提问_OLD_UNIQUE", "补充旧引导", "旧回答独有标记_OLD_MARKER");
  }

  @Test
  void replaceWaitingConfirmationInvalidatesPendingProposalsAndRejectsLateConfirmation()
      throws Exception {
    String owner = identity.initialize("wait-" + uuid().substring(0, 8), "wait-pass-2026").id();
    String token = StpUtil.getStpLogic().createLoginSession(owner);
    PersonalModelFixture.select(providers, profiles, owner);

    String convId = createConversation(token);
    JsonNode turn1Resp = postMessage(token, convId, uuid(), "帮我整理资料", null, null, 200);
    String oldTaskId = turn1Resp.path("data").path("task").path("id").asText();
    RunLease lease = claimTask(oldTaskId);
    long oldFence = lease.fencing();

    ProposalSummary pendingAsk =
        approvals.prepare(
            PrepareProposalCommand.builder()
                .lease(lease)
                .callId("ask-1")
                .targetId(oldTaskId)
                .baseRevision(1L)
                .summary("请确认输出风格")
                .content(
                    new UserInputProposalContent(
                        UserInputContent.builder()
                            .title("确认风格")
                            .questions(
                                List.of(
                                    UserInputQuestion.builder()
                                        .id("q1")
                                        .prompt("请选择风格")
                                        .selectionMode("single")
                                        .required(true)
                                        .allowCustomInput(true)
                                        .options(
                                            List.of(
                                                new UserInputOption("opt-1", "简明", "简短总结", true)))
                                        .build()))
                            .build()))
                .build());
    ProposalSummary pendingWrite =
        approvals.prepare(
            PrepareProposalCommand.builder()
                .lease(lease)
                .callId("write-1")
                .targetId(uuid())
                .baseRevision(0L)
                .summary("新建调研文档")
                .content(
                    new DocumentCreateContent(
                        new CreateProposalContent(uuid(), "旧轮次待确认文章", "旧正文内容")))
                .build());
    tasks.finish(lease, null, "approval_required");
    assertThat(approvals.inspect(owner, pendingAsk.id()).status()).isEqualTo("pending");
    assertThat(approvals.inspect(owner, pendingWrite.id()).status()).isEqualTo("pending");

    JsonNode replaced = postMessage(token, convId, uuid(), "直接输出简明版资料", oldTaskId, 1L, 200);
    String newTaskId = replaced.path("data").path("task").path("id").asText();
    assertThat(replaced.path("data").path("resolution").asText()).isEqualTo("task_replaced");
    assertThat(approvals.inspect(owner, pendingAsk.id()).status()).isEqualTo("cancelled");
    assertThat(approvals.inspect(owner, pendingWrite.id()).status()).isEqualTo("cancelled");

    String oldStatus =
        jdbc.queryForObject("SELECT status FROM agent_tasks WHERE id = ?", String.class, oldTaskId);
    Long newFence =
        jdbc.queryForObject("SELECT fence FROM agent_tasks WHERE id = ?", Long.class, oldTaskId);
    String supersededBy =
        jdbc.queryForObject(
            "SELECT superseded_by_task_id FROM agent_tasks WHERE id = ?", String.class, oldTaskId);
    assertThat(oldStatus).isEqualTo("cancelled");
    assertThat(newFence).isEqualTo(oldFence + 1);
    assertThat(supersededBy).isEqualTo(newTaskId);

    // 另一标签页迟到确认旧写入提案返回 409；迟到回复旧 ask_user 提案保持 cancelled 且不复活旧任务
    httpJson(
        "POST",
        "/api/v1/agent/proposals/" + pendingWrite.id() + "/confirm",
        token,
        "{\"operationId\":\"" + uuid() + "\",\"digest\":\"" + pendingWrite.digest() + "\"}",
        409);
    JsonNode lateRespond =
        httpJson(
            "POST",
            "/api/v1/agent/proposals/" + pendingAsk.id() + "/respond",
            token,
            "{\"operationId\":\""
                + uuid()
                + "\",\"digest\":\""
                + pendingAsk.digest()
                + "\",\"skipped\":false,\"answers\":[{\"questionId\":\"q1\",\"selectedOptionIds\":[\"opt-1\"],\"customText\":\"简明\"}]}",
            200);
    assertThat(lateRespond.path("data").path("status").asText()).isEqualTo("cancelled");
    assertThat(
            jdbc.queryForObject(
                "SELECT status FROM agent_tasks WHERE id = ?", String.class, oldTaskId))
        .isEqualTo("cancelled");
    completeTask(claimTask(newTaskId), "清理测试队列任务");
  }

  @Test
  void firstTurnReplaceResetsAutoTitlePreservesManualTitleAndRejectsCompactionAnchor()
      throws Exception {
    String owner = identity.initialize("title-" + uuid().substring(0, 8), "title-pass-2026").id();
    String token = StpUtil.getStpLogic().createLoginSession(owner);
    PersonalModelFixture.select(providers, profiles, owner);

    // 1. 未手动改名会话：首轮 AI 命名 -> 替换首轮 -> 占位标题立即刷新 + 允许新一轮再自动命名
    String autoConv = createConversation(token);
    JsonNode autoTurn1 = postMessage(token, autoConv, uuid(), "最初首轮提问", null, null, 200);
    String autoTurn1Id = autoTurn1.path("data").path("task").path("id").asText();
    completeTask(claimTask(autoTurn1Id), "首次回答");

    assertThat(autoTitleStore.isEligibleForAutoTitle(owner, autoConv)).isTrue();
    assertThat(autoTitleStore.applyAutoTitle(owner, autoConv, autoTurn1Id, "AI旧标题")).isTrue();
    assertThat(autoTitleStore.isEligibleForAutoTitle(owner, autoConv)).isFalse();

    JsonNode autoReplaced =
        postMessage(token, autoConv, uuid(), "修改后的首轮新标题问题", autoTurn1Id, 1L, 200);
    String newAutoTurnId = autoReplaced.path("data").path("task").path("id").asText();
    String resetTitle =
        jdbc.queryForObject(
            "SELECT title FROM agent_conversations WHERE id = ?", String.class, autoConv);
    String autoTitledTaskId =
        jdbc.queryForObject(
            "SELECT auto_titled_task_id FROM agent_conversations WHERE id = ?",
            String.class,
            autoConv);
    assertThat(resetTitle).isEqualTo("修改后的首轮新标题问题");
    assertThat(autoTitledTaskId).isNull();

    // 迟到的旧任务 AI 命名写回被拒绝，新任务完成后可正常再次自动命名
    assertThat(autoTitleStore.applyAutoTitle(owner, autoConv, autoTurn1Id, "迟到旧标题")).isFalse();
    completeTask(claimTask(newAutoTurnId), "新首轮回答");
    assertThat(autoTitleStore.isEligibleForAutoTitle(owner, autoConv)).isTrue();
    assertThat(autoTitleStore.applyAutoTitle(owner, autoConv, newAutoTurnId, "AI精准新标题")).isTrue();

    // 2. 手动改名过的会话：替换首轮不改动标题
    String manualConv = createConversation(token);
    JsonNode manualTurn1 = postMessage(token, manualConv, uuid(), "原始提问", null, null, 200);
    String manualTurn1Id = manualTurn1.path("data").path("task").path("id").asText();
    completeTask(claimTask(manualTurn1Id), "原始回答");
    httpJson(
        "PUT",
        "/api/v1/agent/conversations/" + manualConv + "/title",
        token,
        "{\"title\":\"用户手动固定标题\"}",
        200);
    JsonNode manualReplaced =
        postMessage(token, manualConv, uuid(), "改写首轮提问", manualTurn1Id, 1L, 200);
    completeTask(claimTask(manualReplaced.path("data").path("task").path("id").asText()), "完成");
    assertThat(
            jdbc.queryForObject(
                "SELECT title FROM agent_conversations WHERE id = ?", String.class, manualConv))
        .isEqualTo("用户手动固定标题");

    // 3. 压缩锚点覆盖最近一轮时返回 409
    String compactConv = createConversation(token);
    JsonNode compactTurn1 = postMessage(token, compactConv, uuid(), "准备压缩的提问", null, null, 200);
    String compactTurn1Id = compactTurn1.path("data").path("task").path("id").asText();
    completeTask(claimTask(compactTurn1Id), "准备压缩的回答");
    compactions.saveWithMessage(
        SaveConversationCompactionCommand.builder()
            .id(uuid())
            .messageId(uuid())
            .conversationId(compactConv)
            .ownerId(owner)
            .operationId(uuid())
            .requestHash("hash-" + uuid())
            .anchorTaskId(compactTurn1Id)
            .anchorCreatedAt(Instant.now())
            .compactedTurns(1)
            .sourceChars(200)
            .summaryChars(50)
            .summaryText("## 摘要\n已压缩")
            .build());
    postMessage(token, compactConv, uuid(), "试图替换已压缩锚点轮次", compactTurn1Id, 1L, 409);
  }

  private RunLease claimTask(String expectedTaskId) {
    for (int i = 0; i < 10; i++) {
      RunLease lease = tasks.claim().orElseThrow();
      if (expectedTaskId.equals(lease.taskId())) {
        return lease;
      }
      completeTask(lease, "drain");
    }
    throw new AssertionError("Failed to claim expected task " + expectedTaskId);
  }

  private void completeTask(RunLease lease, String answer) {
    tasks.finish(
        lease,
        new DeliveryAssessment(DeliveryVerdict.COMPLETE, List.of(), answer, null, null),
        null);
  }

  private String createConversation(String token) throws Exception {
    JsonNode created =
        httpJson(
            "POST",
            "/api/v1/agent/conversations",
            token,
            "{\"operationId\":\"" + uuid() + "\"}",
            201);
    return created.path("data").path("id").asText();
  }

  private JsonNode postMessage(
      String token,
      String conversationId,
      String operationId,
      String content,
      String replaceTaskId,
      Long replaceTaskRevision,
      int expectedStatus)
      throws Exception {
    StringBuilder json = new StringBuilder();
    json.append("{\"operationId\":\"")
        .append(operationId)
        .append("\",\"content\":\"")
        .append(content)
        .append("\"");
    if (replaceTaskId != null) {
      json.append(",\"replaceTaskId\":\"").append(replaceTaskId).append("\"");
    }
    if (replaceTaskRevision != null) {
      json.append(",\"replaceTaskRevision\":").append(replaceTaskRevision);
    }
    json.append("}");
    return httpJson(
        "POST",
        "/api/v1/agent/conversations/" + conversationId + "/messages",
        token,
        json.toString(),
        expectedStatus);
  }

  private JsonNode httpJson(
      String method, String path, String token, String body, int expectedStatus) throws Exception {
    HttpRequest.Builder req =
        HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
            .header("Authorization", "Bearer " + token);
    if (body == null) {
      req.method(method, HttpRequest.BodyPublishers.noBody());
    } else {
      req.header("Content-Type", "application/json")
          .method(method, HttpRequest.BodyPublishers.ofString(body));
    }
    HttpResponse<String> response =
        HttpClient.newHttpClient().send(req.build(), HttpResponse.BodyHandlers.ofString());
    assertThat(response.statusCode())
        .withFailMessage(
            "Expected %s for %s %s, got %s: %s",
            expectedStatus, method, path, response.statusCode(), response.body())
        .isEqualTo(expectedStatus);
    return JSON.readTree(response.body());
  }

  private static SessionReference session(String owner, String token) throws Exception {
    String digest =
        HexFormat.of()
            .formatHex(
                MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.UTF_8)));
    return new SessionReference(owner, digest);
  }

  private static String uuid() {
    return UUID.randomUUID().toString();
  }
}
