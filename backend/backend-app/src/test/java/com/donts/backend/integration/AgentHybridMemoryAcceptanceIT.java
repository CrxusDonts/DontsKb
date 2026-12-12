package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.embedding.EmbeddingSettingsService;
import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsCommand;
import com.donts.backend.agent.application.execution.TaskDelivery;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.memory.EpisodeMemorySearch;
import com.donts.backend.agent.application.memory.dto.EpisodeMemoryHit;
import com.donts.backend.agent.application.memory.dto.PreferenceCandidate;
import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.PreferenceOutcome;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.model.dto.ModelProviderCommand;
import com.donts.backend.agent.application.model.dto.ModelProviderView;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.infrastructure.execution.embedding.MemoryEmbeddingIndexer;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * 端到端验证 pgvector 0.8.2 + pg_trgm + RRF + 时间衰减混合检索（含 1536 halfvec HNSW、512 vector 回退、
 * 指纹切换隔离、多账号隔离、纯 recentDays 浏览、降级短词保护与超额个人记忆语义召回）。
 */
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {
      "backend.agent.worker-enabled=false",
      "backend.asset.enabled=false",
      "backend.agent.allow-loopback-http=true",
      "backend.agent.embedding.allow-loopback-http=true"
    })
class AgentHybridMemoryAcceptanceIT {
  private static final String MODEL_HNSW_1536 = "embed-1536";
  private static final String MODEL_HNSW_1536_V2 = "embed-1536-v2";
  private static final String MODEL_GENERIC_512 = "embed-512";
  private static final String MODEL_FAIL = "embed-fail";

  private static HttpServer mockEmbeddingServer;
  private static String mockBaseUrlV1;
  private static String mockBaseUrlV2;

  @Autowired EpisodeMemorySearch episodeSearch;
  @Autowired PersonalMemoryStore personalMemories;
  @Autowired EmbeddingSettingsService embeddingSettings;
  @Autowired MemoryEmbeddingIndexer embeddingIndexer;
  @Autowired com.donts.backend.agent.application.embedding.port.ToolSemanticSearch toolSearch;
  @Autowired ModelProviders modelProviders;
  @Autowired ModelProfiles modelProfiles;
  @Autowired ConversationStore conversations;
  @Autowired TaskStore tasks;
  @Autowired TaskDelivery taskDelivery;
  @Autowired IdentityApi identity;
  @Autowired JdbcTemplate jdbc;

  @BeforeAll
  static void startMockEmbeddingServer() throws IOException {
    mockEmbeddingServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    mockEmbeddingServer.createContext("/v1/embeddings", AgentHybridMemoryAcceptanceIT::handleEmbed);
    mockEmbeddingServer.createContext("/v2/embeddings", AgentHybridMemoryAcceptanceIT::handleEmbed);
    mockEmbeddingServer.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
    mockEmbeddingServer.start();
    int port = mockEmbeddingServer.getAddress().getPort();
    mockBaseUrlV1 = "http://127.0.0.1:" + port + "/v1";
    mockBaseUrlV2 = "http://127.0.0.1:" + port + "/v2";
  }

  @AfterAll
  static void stopMockEmbeddingServer() {
    if (mockEmbeddingServer != null) {
      mockEmbeddingServer.stop(0);
    }
  }

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) {
    AgentEpisodeMemoryAcceptanceIT.isolated(registry);
  }

  @Test
  void toolCosineUsesConfiguredSpaceAndOnlyCurrentCandidates() throws Exception {
    String owner = newOwner().toString();
    var session = SandboxDatabase.liveSession(owner);
    var tools = Map.of("a", "收集箱与卡片", "b", "目录与标签");
    assertThat(toolSearch.similarities(owner, "暂存的灵感", tools)).isEmpty();
    var provider = createEmbeddingProvider(session, "EmbedTools", mockBaseUrlV1);
    saveEmbedding(session, 1L, true, provider.id(), MODEL_GENERIC_512, null);
    assertThat(toolSearch.similarities(owner, "暂存的灵感", tools))
        .containsExactlyInAnyOrderEntriesOf(Map.of("a", 1.0, "b", 0.0));
    assertThat(toolSearch.similarities(owner, "暂存的灵感", Map.of("b", "目录与标签")))
        .containsExactlyInAnyOrderEntriesOf(Map.of("b", 0.0));
  }

  @Test
  void semanticRecallHnswAndGenericDimensionsFingerprintAndOwnerIsolation() throws Exception {
    UUID ownerA = newOwner();
    UUID ownerB = newOwner();
    UUID ownerGeneric512 = newOwner();
    SessionReference sessionA = SandboxDatabase.liveSession(ownerA.toString());
    SessionReference sessionB = SandboxDatabase.liveSession(ownerB.toString());
    SessionReference session512 = SandboxDatabase.liveSession(ownerGeneric512.toString());

    // Owner A: 1536-dim partial halfvec HNSW index
    ModelProviderView providerA = createEmbeddingProvider(sessionA, "EmbedA", mockBaseUrlV1);
    saveEmbedding(sessionA, 1L, true, providerA.id(), MODEL_HNSW_1536, null);

    UUID currentA = conversation(ownerA, "当前会话 A");
    UUID earlierA = conversation(ownerA, "故障排查记录");
    UUID deadlockTask = task(ownerA, earlierA, "MySQL 死锁排查", "定位 InnoDB 间隙锁竞争并调整索引顺序", "completed");
    UUID unrelatedTask = task(ownerA, earlierA, "香蕉蛋糕食谱", "准备面粉、鸡蛋和成熟香蕉烘焙四十分钟", "completed");

    // Owner B: same model/endpoint, different data -> strict owner isolation
    ModelProviderView providerB = createEmbeddingProvider(sessionB, "EmbedB", mockBaseUrlV1);
    saveEmbedding(sessionB, 1L, true, providerB.id(), MODEL_HNSW_1536, null);
    UUID currentB = conversation(ownerB, "当前会话 B");
    UUID earlierB = conversation(ownerB, "B 的历史");
    UUID ownerBTask = task(ownerB, earlierB, "Kubernetes 容器编排优化", "采用滚动发布降低重启抖动", "completed");

    // Owner 512: non-standard 512-dim generic vector fallback coexisting in same table!
    ModelProviderView provider512 = createEmbeddingProvider(session512, "Embed512", mockBaseUrlV1);
    saveEmbedding(session512, 1L, true, provider512.id(), MODEL_GENERIC_512, null);
    UUID current512 = conversation(ownerGeneric512, "当前会话 512");
    UUID earlier512 = conversation(ownerGeneric512, "512 维历史");
    UUID deadlockTask512 =
        task(ownerGeneric512, earlier512, "MySQL 死锁排查", "分析事务等待链并缩短持锁时间", "completed");

    indexAll(ownerA.toString());
    indexAll(ownerB.toString());
    indexAll(ownerGeneric512.toString());

    // Verify stored dimensions in PostgreSQL
    assertThat(
            jdbc.queryForObject(
                "SELECT embedding_dim FROM agent_episode_embeddings WHERE task_id = ?",
                Integer.class,
                deadlockTask.toString()))
        .isEqualTo(1536);
    assertThat(
            jdbc.queryForObject(
                "SELECT embedding_dim FROM agent_episode_embeddings WHERE task_id = ?",
                Integer.class,
                deadlockTask512.toString()))
        .isEqualTo(512);

    // 1. Zero keyword overlap semantic recall on 1536 halfvec HNSW ("上次数据库锁表" vs "MySQL 死锁排查")
    List<EpisodeMemoryHit> semanticHitsA =
        episodeSearch.search(ownerA, currentA, List.of("上次数据库锁表"), null);
    assertThat(semanticHitsA)
        .extracting(EpisodeMemoryHit::taskId)
        .containsExactly(deadlockTask)
        .doesNotContain(unrelatedTask, ownerBTask, deadlockTask512);

    // Multi-query recall picks up semantic match even when first query misses
    List<EpisodeMemoryHit> multiQueryHits =
        episodeSearch.search(ownerA, currentA, List.of("量子计算论文", "上次数据库锁表"), null);
    assertThat(multiQueryHits).extracting(EpisodeMemoryHit::taskId).containsExactly(deadlockTask);

    // 2. Non-standard 512-dim generic vector fallback works while 1536-dim rows coexist in table
    List<EpisodeMemoryHit> semanticHits512 =
        episodeSearch.search(ownerGeneric512, current512, List.of("上次数据库锁表"), null);
    assertThat(semanticHits512)
        .extracting(EpisodeMemoryHit::taskId)
        .containsExactly(deadlockTask512);

    // 3a. Multi-owner strict isolation: owner B never sees owner A's deadlock task
    assertThat(episodeSearch.search(ownerB, currentB, List.of("上次数据库锁表"), null)).isEmpty();
    assertThat(episodeSearch.search(ownerA, currentA, List.of("容器编排"), null)).isEmpty();
    assertThat(episodeSearch.search(ownerB, currentB, List.of("滚动发布"), null))
        .extracting(EpisodeMemoryHit::taskId)
        .containsExactly(ownerBTask);

    // 3b. Switching embedding model changes fingerprint -> old vectors are isolated until
    // re-indexed
    saveEmbedding(sessionA, 2L, true, providerA.id(), MODEL_HNSW_1536_V2, null);
    assertThat(episodeSearch.search(ownerA, currentA, List.of("上次数据库锁表"), null)).isEmpty();

    indexAll(ownerA.toString());
    assertThat(episodeSearch.search(ownerA, currentA, List.of("上次数据库锁表"), null))
        .extracting(EpisodeMemoryHit::taskId)
        .containsExactly(deadlockTask);

    // 3c. Updating provider baseUrl also shifts fingerprint immediately (never mixes old vectors)
    modelProviders.update(
        sessionA,
        providerA.id(),
        ModelProviderCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(providerA.revision())
            .name("EmbedA")
            .apiStyle("responses")
            .baseUrl(mockBaseUrlV2)
            .apiKey("synthetic-embedding-key-only")
            .useProxy(false)
            .build());
    assertThat(episodeSearch.search(ownerA, currentA, List.of("上次数据库锁表"), null)).isEmpty();
    indexAll(ownerA.toString());
    assertThat(episodeSearch.search(ownerA, currentA, List.of("上次数据库锁表"), null))
        .extracting(EpisodeMemoryHit::taskId)
        .containsExactly(deadlockTask);
  }

  @Test
  void pureRecentDaysBrowsingAndThirtyDayRecencyDecay() throws Exception {
    UUID owner = newOwner();
    SessionReference session = SandboxDatabase.liveSession(owner.toString());
    ModelProviderView provider = createEmbeddingProvider(session, "EmbedRecency", mockBaseUrlV1);
    saveEmbedding(session, 1L, true, provider.id(), MODEL_HNSW_1536, null);

    UUID current = conversation(owner, "当前会话");
    UUID earlier = conversation(owner, "日常项目");
    UUID recentTask = task(owner, earlier, "季度复盘总结", "整理核心指标变化与经验", "completed");
    UUID midTask = task(owner, earlier, "接口文档补齐", "补充鉴权错误码说明", "completed");
    UUID oldTask = task(owner, earlier, "季度复盘总结", "整理核心指标变化与经验", "completed");
    task(owner, current, "当前会话内任务", "不应跨会话返回", "completed");
    task(owner, earlier, "运行中任务", "尚未结束", "running");

    jdbc.update(
        "UPDATE agent_tasks SET updated_at = clock_timestamp() - interval '1 day' WHERE id = ?",
        recentTask.toString());
    jdbc.update(
        "UPDATE agent_tasks SET updated_at = clock_timestamp() - interval '3 days' WHERE id = ?",
        midTask.toString());
    jdbc.update(
        "UPDATE agent_tasks SET updated_at = clock_timestamp() - interval '120 days' WHERE id = ?",
        oldTask.toString());
    indexAll(owner.toString());

    // Pure recentDays=7 browsing returns only tasks within 7 days in updated_at DESC order
    List<EpisodeMemoryHit> recentBrowse = episodeSearch.search(owner, current, List.of(), 7);
    assertThat(recentBrowse)
        .extracting(EpisodeMemoryHit::taskId)
        .containsExactly(recentTask, midTask)
        .doesNotContain(oldTask);

    // 30-day recency decay orders recent identical-relevance task ahead of 120-day-old task
    List<EpisodeMemoryHit> decayed = episodeSearch.search(owner, current, List.of("季度复盘总结"), null);
    assertThat(decayed).extracting(EpisodeMemoryHit::taskId).containsExactly(recentTask, oldTask);

    // Combining query + recentDays=7 filters out the 120-day-old task completely
    List<EpisodeMemoryHit> windowed = episodeSearch.search(owner, current, List.of("季度复盘总结"), 7);
    assertThat(windowed).extracting(EpisodeMemoryHit::taskId).containsExactly(recentTask);
  }

  @Test
  void degradedModeDropsOneCharAsciiMatchesTwoCharWordBoundariesAndSurvivesUpstreamErrors()
      throws Exception {
    UUID owner = newOwner();
    UUID current = conversation(owner, "当前排查");
    UUID earlier = conversation(owner, "历史工程任务");

    UUID redisTask =
        task(
            owner, earlier, "Resolve Redis cache eviction", "Fixed TTL configuration", "completed");
    UUID unrelatedWithAandI =
        task(owner, earlier, "Prepare banana salad", "Slice apples and cinnamon", "completed");
    UUID goTask =
        task(
            owner,
            earlier,
            "Migrate Go service to HTTP/2",
            "Refactored router handlers",
            "completed");
    UUID goodOnlyTask =
        task(owner, earlier, "Write good documentation", "Cover onboarding steps", "completed");
    UUID aiTask =
        task(owner, earlier, "Build AI evaluation suite", "Added benchmark prompts", "completed");
    UUID waitOnlyTask =
        task(
            owner,
            earlier,
            "Avoid wait timeout on jobs",
            "Increased queue polling interval",
            "completed");

    // Embedding disabled: "a" and "i" dropped -> unrelated task with 'a'/'i' is NOT false-matched
    List<EpisodeMemoryHit> redisHits =
        episodeSearch.search(owner, current, "How did I fix a bug in Redis?");
    assertThat(redisHits)
        .extracting(EpisodeMemoryHit::taskId)
        .containsExactly(redisTask)
        .doesNotContain(unrelatedWithAandI);

    // 2-char "Go" hits word-boundary "\mgo\M" without matching "good"
    List<EpisodeMemoryHit> goHits = episodeSearch.search(owner, current, "Go");
    assertThat(goHits)
        .extracting(EpisodeMemoryHit::taskId)
        .containsExactly(goTask)
        .doesNotContain(goodOnlyTask);

    // 2-char "AI" hits word-boundary "\mai\M" without matching "wait"
    List<EpisodeMemoryHit> aiHits = episodeSearch.search(owner, current, "AI");
    assertThat(aiHits)
        .extracting(EpisodeMemoryHit::taskId)
        .containsExactly(aiTask)
        .doesNotContain(waitOnlyTask);

    // Enable embedding pointing to failing upstream (HTTP 500) -> degrades smoothly to pg_trgm
    SessionReference session = SandboxDatabase.liveSession(owner.toString());
    ModelProviderView provider = createEmbeddingProvider(session, "EmbedFail", mockBaseUrlV1);
    saveEmbedding(session, 1L, true, provider.id(), MODEL_FAIL, null);

    List<EpisodeMemoryHit> degradedHits = episodeSearch.search(owner, current, "Go");
    assertThat(degradedHits)
        .extracting(EpisodeMemoryHit::taskId)
        .containsExactly(goTask)
        .doesNotContain(goodOnlyTask);
  }

  @Test
  void personalMemoryListActiveUsesHybridSemanticRrfAndFallsBackWhenDisabled() throws Exception {
    UUID owner = newOwner();
    UUID otherOwner = newOwner();
    SessionReference session = SandboxDatabase.liveSession(owner.toString());
    SessionReference otherSession = SandboxDatabase.liveSession(otherOwner.toString());
    PersonalModelFixture.select(modelProviders, modelProfiles, owner.toString());
    PersonalModelFixture.select(modelProviders, modelProfiles, otherOwner.toString());

    RunLease lease = activePreferenceRun(owner.toString(), session, "记住我的写作与开发偏好");
    assertThat(
            personalMemories.observe(
                lease, new PreferenceEvidence("表达风格", "通用", "结论先行，删除客套铺垫。", null)))
        .isEqualTo(PreferenceOutcome.SAVED);
    assertThat(
            personalMemories.observe(
                lease, new PreferenceEvidence("结构要求", "周报", "先给结论再展开背景细节。", null)))
        .isEqualTo(PreferenceOutcome.SAVED);
    assertThat(
            personalMemories.observe(
                lease, new PreferenceEvidence("甜点偏好", "生活", "喜欢香蕉蛋糕和美式咖啡。", null)))
        .isEqualTo(PreferenceOutcome.SAVED);

    RunLease otherLease = activePreferenceRun(otherOwner.toString(), otherSession, "记录他人偏好");
    assertThat(
            personalMemories.observe(
                otherLease, new PreferenceEvidence("他人风格", null, "不要废话直接给结论。", null)))
        .isEqualTo(PreferenceOutcome.SAVED);

    ModelProviderView embedProvider = createEmbeddingProvider(session, "MemEmbed", mockBaseUrlV1);
    saveEmbedding(session, 1L, true, embedProvider.id(), MODEL_HNSW_1536, null);
    ModelProviderView otherEmbed =
        createEmbeddingProvider(otherSession, "OtherEmbed", mockBaseUrlV1);
    saveEmbedding(otherSession, 1L, true, otherEmbed.id(), MODEL_HNSW_1536, null);

    indexAll(owner.toString());
    indexAll(otherOwner.toString());

    // Zero substring overlap semantic hit ("不要废话直接给结论" matches axis 1 memories, excludes unrelated
    // & other owner)
    var semanticPage = personalMemories.listActive(lease, "不要废话直接给结论", 0, 20);
    assertThat(semanticPage).isNotNull();
    assertThat(semanticPage.items())
        .extracting(PreferenceCandidate::topic)
        .contains("表达风格")
        .doesNotContain("甜点偏好", "他人风格");

    // Dual-hit (substring + semantic) ranks ahead of dense-only hit ("结论先行" hits 表达风格 in both
    // sparse & dense)
    var hybridPage = personalMemories.listActive(lease, "结论先行", 0, 20);
    assertThat(hybridPage).isNotNull();
    assertThat(hybridPage.items().getFirst().topic()).isEqualTo("表达风格");

    // Switch to non-standard 512-dim model, re-index, and verify personal memory generic vector
    // search
    saveEmbedding(session, 2L, true, embedProvider.id(), MODEL_GENERIC_512, null);
    indexAll(owner.toString());
    var generic512Page = personalMemories.listActive(lease, "不要废话直接给结论", 0, 20);
    assertThat(generic512Page).isNotNull();
    assertThat(generic512Page.items()).extracting(PreferenceCandidate::topic).contains("表达风格");

    // Disable embedding -> falls back seamlessly to substring search
    saveEmbedding(session, 3L, false, embedProvider.id(), MODEL_GENERIC_512, null);
    assertThat(personalMemories.listActive(lease, "不要废话直接给结论", 0, 20).items()).isEmpty();
    assertThat(personalMemories.listActive(lease, "结论先行", 0, 20).items())
        .extracting(PreferenceCandidate::topic)
        .containsExactly("表达风格");

    finishRun(lease);
    finishRun(otherLease);
  }

  private void indexAll(String ownerId) {
    int guard = 0;
    while (embeddingIndexer.processOwner(ownerId) > 0 && guard < 20) {
      guard++;
    }
  }

  private ModelProviderView createEmbeddingProvider(
      SessionReference session, String name, String baseUrl) {
    return modelProviders.create(
        session,
        ModelProviderCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(0L)
            .name(name)
            .apiStyle("responses")
            .baseUrl(baseUrl)
            .apiKey("synthetic-embedding-key-only")
            .useProxy(false)
            .build());
  }

  private void saveEmbedding(
      SessionReference session,
      long baseRevision,
      boolean enabled,
      String providerId,
      String modelName,
      Integer dimensions) {
    embeddingSettings.save(
        session,
        EmbeddingSettingsCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(baseRevision)
            .enabled(enabled)
            .providerId(providerId)
            .modelName(modelName)
            .dimensions(dimensions)
            .build());
  }

  private RunLease activePreferenceRun(String ownerId, SessionReference session, String text) {
    String conversationId =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    String operation = UUID.randomUUID().toString();
    var message =
        conversations.appendMessage(
            ConversationMessageCommand.builder()
                .conversationId(conversationId)
                .ownerId(ownerId)
                .operationId(operation)
                .role(ConversationMessageRole.USER)
                .kind(ConversationMessageKind.USER_INPUT)
                .action(ConversationMessageAction.NEW_TASK)
                .content(text)
                .requestFingerprint("b".repeat(64))
                .build());
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversationId)
                .operationId(operation)
                .goal(text)
                .triggerMessageId(message.id())
                .build());
    RunLease lease = tasks.claim().orElseThrow();
    assertThat(lease.taskId()).isEqualTo(task.id());
    return lease;
  }

  private void finishRun(RunLease lease) {
    DeliveryAssessment assessment =
        taskDelivery.assess(
            tasks.loadRunInput(lease), new EngineRunResult.Completed("完成", List.of()));
    tasks.finish(lease, assessment, null);
  }

  private UUID newOwner() {
    String name = "hybrid-" + UUID.randomUUID().toString().substring(0, 12);
    return UUID.fromString(identity.initialize(name, "isolated-hybrid-password-2026").id());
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
        VALUES (?, ?, ?, ?, 'hybrid-test', ?, ?, 'hybrid-test', 'test', ?, ?)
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

  private static void handleEmbed(HttpExchange exchange) throws IOException {
    byte[] rawBody = exchange.getRequestBody().readAllBytes();
    Map<?, ?> request =
        (Map<?, ?>) JsonUtils.fromJson(new String(rawBody, StandardCharsets.UTF_8), Object.class);
    String model = String.valueOf(request.get("model"));
    if (MODEL_FAIL.equals(model)) {
      byte[] error = "{\"error\":\"synthetic upstream failure\"}".getBytes(StandardCharsets.UTF_8);
      exchange.sendResponseHeaders(500, error.length);
      try (OutputStream out = exchange.getResponseBody()) {
        out.write(error);
      }
      return;
    }
    int dimensions = MODEL_GENERIC_512.equals(model) ? 512 : 1536;
    List<?> inputs = (List<?>) request.get("input");
    List<Map<String, Object>> data = new ArrayList<>(inputs.size());
    for (int i = 0; i < inputs.size(); i++) {
      String text = String.valueOf(inputs.get(i));
      Map<String, Object> item = new LinkedHashMap<>();
      item.put("index", i);
      item.put("embedding", semanticVector(text, dimensions));
      data.add(item);
    }
    byte[] response = JsonUtils.toJson(Map.of("data", data)).getBytes(StandardCharsets.UTF_8);
    exchange.getResponseHeaders().add("Content-Type", "application/json");
    exchange.sendResponseHeaders(200, response.length);
    try (OutputStream out = exchange.getResponseBody()) {
      out.write(response);
    }
  }

  private static List<Double> semanticVector(String text, int dimensions) {
    String lower = text.toLowerCase(Locale.ROOT);
    int axis = lower.contains("收集箱") || lower.contains("暂存的灵感") ? 5 : 15;
    if (lower.contains("死锁")
        || lower.contains("锁表")
        || lower.contains("innodb")
        || lower.contains("mysql")) {
      axis = 0;
    } else if (lower.contains("结论先行")
        || lower.contains("客套")
        || lower.contains("废话")
        || lower.contains("直接给结论")
        || lower.contains("先给结论")) {
      axis = 1;
    } else if (lower.contains("kubernetes") || lower.contains("容器编排") || lower.contains("滚动发布")) {
      axis = 2;
    } else if (lower.contains("季度复盘") || lower.contains("季度总结")) {
      axis = 3;
    } else if (lower.contains("量子计算")) {
      axis = 4;
    }
    List<Double> values = new ArrayList<>(dimensions);
    for (int i = 0; i < dimensions; i++) {
      values.add(i == axis ? 1.0d : 0.0d);
    }
    return values;
  }
}
