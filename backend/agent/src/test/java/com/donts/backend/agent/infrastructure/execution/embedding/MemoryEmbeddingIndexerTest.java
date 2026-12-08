package com.donts.backend.agent.infrastructure.execution.embedding;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.embedding.EmbeddingConfigResolver;
import com.donts.backend.agent.application.embedding.EmbeddingSettingsService;
import com.donts.backend.agent.application.embedding.EmbeddingStatusRegistry;
import com.donts.backend.agent.application.embedding.dto.EmbeddingBatchResult;
import com.donts.backend.agent.application.embedding.dto.EmbeddingCallException;
import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsCommand;
import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsRecord;
import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsView;
import com.donts.backend.agent.application.embedding.dto.EmbeddingTaskType;
import com.donts.backend.agent.application.embedding.dto.ResolvedEmbeddingConfig;
import com.donts.backend.agent.application.embedding.port.EmbeddingClient;
import com.donts.backend.agent.application.embedding.port.EmbeddingIndexWakeup;
import com.donts.backend.agent.application.embedding.port.EmbeddingNetworkPolicy;
import com.donts.backend.agent.application.embedding.port.EmbeddingSettingsStore;
import com.donts.backend.agent.application.model.dto.ModelProviderRecord;
import com.donts.backend.agent.application.model.port.ModelCredentials;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.engine.embedding.EmbeddingVectors;
import com.donts.backend.agent.infrastructure.persistence.embedding.EmbeddingUpsert;
import com.donts.backend.agent.infrastructure.persistence.embedding.EmbeddingWorkItem;
import com.donts.backend.agent.infrastructure.persistence.embedding.MemoryEmbeddingMapper;
import com.donts.backend.agent.infrastructure.persistence.embedding.MybatisMemoryEmbeddingStore;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class MemoryEmbeddingIndexerTest {
  private static final String OWNER_ID = "owner-1";
  private static final String PROVIDER_A = "00000000-0000-4000-8000-000000000101";
  private static final String PROVIDER_B = "00000000-0000-4000-8000-000000000102";
  private static final String ARCHIVED_PROVIDER = "00000000-0000-4000-8000-000000000103";
  private static final String SECRET_KEY = "sk-indexer-secret-never-log";

  private MutableClock clock;
  private InMemorySettingsStore settingsStore;
  private ModelProfileStore modelProfiles;
  private ModelCredentials credentials;
  private EmbeddingConfigResolver configResolver;
  private EmbeddingClient embeddingClient;
  private EmbeddingStatusRegistry statusRegistry;
  private InMemoryEmbeddingMapper mapper;
  private MybatisMemoryEmbeddingStore embeddingStore;
  private MemoryEmbeddingIndexer indexer;

  @BeforeEach
  void setUp() {
    clock = new MutableClock(Instant.parse("2026-12-06T09:00:00Z"));
    settingsStore = new InMemorySettingsStore();
    modelProfiles = mock(ModelProfileStore.class);
    credentials = mock(ModelCredentials.class);
    embeddingClient = mock(EmbeddingClient.class);
    statusRegistry = new EmbeddingStatusRegistry(clock);
    mapper = new InMemoryEmbeddingMapper(clock);
    embeddingStore = new MybatisMemoryEmbeddingStore(mapper);

    when(credentials.available()).thenReturn(true);
    when(credentials.decrypt(anyString(), anyString(), anyString())).thenReturn(SECRET_KEY);

    registerProvider(PROVIDER_A, "OpenRouter", "responses", "https://openrouter.ai/api/v1", false);
    registerProvider(
        PROVIDER_B, "Google Gemini", "gemini", "https://generativelanguage.googleapis.com", false);
    registerProvider(ARCHIVED_PROVIDER, "Archived", "responses", "https://api.openai.com/v1", true);

    configResolver =
        new EmbeddingConfigResolver(
            settingsStore, modelProfiles, credentials, new EmbeddingNetworkPolicy() {});
    indexer =
        new MemoryEmbeddingIndexer(
            settingsStore, configResolver, embeddingClient, statusRegistry, embeddingStore);
  }

  @Test
  void initialBackfillBatchesUpToSixteenMemoriesAndEpisodesWithFormattedTextAndUpserts() {
    settingsStore.put(OWNER_ID, true, PROVIDER_A, "openai/text-embedding-3-small", null);
    Instant baseTime = Instant.parse("2026-12-06T08:00:00Z");

    for (int i = 1; i <= 20; i++) {
      String scope = (i % 2 == 0) ? "Java 后端" : null;
      String content = (i == 20) ? "长".repeat(2500) : "偏好内容-" + i;
      mapper.addMemory(OWNER_ID, "mem-" + i, "主题-" + i, scope, content, baseTime.plusSeconds(i));
    }
    for (int i = 1; i <= 18; i++) {
      String deliveries = (i % 2 == 0) ? "排查报告；修复补丁" : null;
      String goal = (i == 18) ? "目".repeat(700) : "完成任务-" + i;
      String answer = (i == 18) ? "结".repeat(2000) : ((i % 3 == 0) ? null : "任务结论-" + i);
      mapper.addEpisode(
          OWNER_ID,
          "task-" + i,
          "conv-" + i,
          "会话-" + i,
          goal,
          deliveries,
          answer,
          baseTime.plusSeconds(i));
    }

    int dim = 768;
    when(embeddingClient.embed(
            any(), anyList(), eq(EmbeddingTaskType.RETRIEVAL_DOCUMENT), eq(Duration.ofSeconds(20))))
        .thenAnswer(
            invocation -> {
              List<String> texts = invocation.getArgument(1);
              List<float[]> vectors = new ArrayList<>(texts.size());
              for (int i = 0; i < texts.size(); i++) {
                vectors.add(unitVector(dim, i + 1));
              }
              return new EmbeddingBatchResult(vectors, dim);
            });

    // First pass: 16 memories + 16 episodes = 32
    int firstCount = indexer.processOwner(OWNER_ID);
    assertThat(firstCount).isEqualTo(32);

    ArgumentCaptor<List<String>> textsCaptor = ArgumentCaptor.forClass(List.class);
    verify(embeddingClient, times(2))
        .embed(
            any(),
            textsCaptor.capture(),
            eq(EmbeddingTaskType.RETRIEVAL_DOCUMENT),
            eq(Duration.ofSeconds(20)));
    List<String> firstMemoryBatch = textsCaptor.getAllValues().get(0);
    List<String> firstEpisodeBatch = textsCaptor.getAllValues().get(1);
    assertThat(firstMemoryBatch).hasSize(16);
    assertThat(firstEpisodeBatch).hasSize(16);

    // Most recent memory (mem-20) has scope and is truncated to 2,000 chars
    assertThat(firstMemoryBatch.get(0)).startsWith("主题：主题-20\n场景：Java 后端\n内容：长");
    assertThat(firstMemoryBatch.get(0)).hasSize(2_000);
    // mem-19 has null scope so no 场景 line
    assertThat(firstMemoryBatch.get(1)).isEqualTo("主题：主题-19\n内容：偏好内容-19");

    // Most recent episode (task-18) truncates goal to 500, answer to 1500, total <= 3000
    String expectedTask18 =
        "会话-18\n目标：" + "目".repeat(500) + "\n交付：排查报告；修复补丁\n结论：" + "结".repeat(1500);
    assertThat(firstEpisodeBatch.get(0)).isEqualTo(expectedTask18);
    assertThat(firstEpisodeBatch.get(0).length()).isLessThanOrEqualTo(3_000);
    // task-15 has null deliveries and null answer
    assertThat(firstEpisodeBatch.get(3)).isEqualTo("会话-15\n目标：完成任务-15");

    // Second pass drains remaining 4 memories + 2 episodes = 6
    int secondCount = indexer.processOwner(OWNER_ID);
    assertThat(secondCount).isEqualTo(6);

    // Third pass is idle -> 0 and no more upstream calls
    int thirdCount = indexer.processOwner(OWNER_ID);
    assertThat(thirdCount).isEqualTo(0);
    verify(embeddingClient, times(4)).embed(any(), anyList(), any(), any());

    // Verify stored vector literals, hashes, fingerprints, dimensions & progress counts
    ResolvedEmbeddingConfig resolved = configResolver.resolveActive(OWNER_ID).orElseThrow();
    String expectedFp = resolved.fingerprintForDimension(dim);
    assertThat(statusRegistry.activeDimension(OWNER_ID, resolved)).contains(dim);
    assertThat(embeddingStore.countTotalMemories(OWNER_ID)).isEqualTo(20);
    assertThat(embeddingStore.countIndexedMemories(OWNER_ID, expectedFp)).isEqualTo(20);
    assertThat(embeddingStore.countTotalEpisodes(OWNER_ID)).isEqualTo(18);
    assertThat(embeddingStore.countIndexedEpisodes(OWNER_ID, expectedFp)).isEqualTo(18);
    assertThat(embeddingStore.findLatestActiveDimension(OWNER_ID, null)).isEqualTo(dim);

    InMemoryEmbeddingMapper.MemoryEmbeddingRow mem19Row = mapper.memoryEmbedding("mem-19");
    assertThat(mem19Row.embeddingDim()).isEqualTo(dim);
    assertThat(mem19Row.embeddingFingerprint()).isEqualTo(expectedFp);
    assertThat(mem19Row.contentHash()).isEqualTo(ContentDigests.sha256("主题：主题-19\n内容：偏好内容-19"));
    assertThat(mem19Row.vectorLiteral())
        .isEqualTo(EmbeddingVectors.toPgLiteral(unitVector(dim, 2)));

    // Cold restart with empty registry recovers active dimension from DB without re-embedding
    EmbeddingStatusRegistry restartedRegistry = new EmbeddingStatusRegistry(clock);
    MemoryEmbeddingIndexer restartedIndexer =
        new MemoryEmbeddingIndexer(
            settingsStore, configResolver, embeddingClient, restartedRegistry, embeddingStore);
    assertThat(restartedIndexer.processOwner(OWNER_ID)).isEqualTo(0);
    assertThat(restartedRegistry.activeDimension(OWNER_ID, resolved)).contains(dim);
    verify(embeddingClient, times(4)).embed(any(), anyList(), any(), any());
  }

  @Test
  void reEmbedsOnContentChangeSkipsUnchangedHashAndReEmbedsOnProviderModelSwitch() {
    settingsStore.put(OWNER_ID, true, PROVIDER_A, "openai/text-embedding-3-small", 1536);
    Instant t0 = Instant.parse("2026-12-06T08:00:00Z");
    mapper.addMemory(OWNER_ID, "mem-1", "语言", "日常", "默认用中文回复", t0);
    mapper.addMemory(OWNER_ID, "mem-2", "格式", null, "代码示例带类型", t0.plusSeconds(1));
    mapper.addEpisode(OWNER_ID, "task-1", "conv-1", "死锁排查", "排查 MySQL 死锁", "报告", "间隙锁引起", t0);

    AtomicInteger vectorSeed = new AtomicInteger(1);
    when(embeddingClient.embed(
            any(), anyList(), eq(EmbeddingTaskType.RETRIEVAL_DOCUMENT), eq(Duration.ofSeconds(20))))
        .thenAnswer(
            invocation -> {
              ResolvedEmbeddingConfig cfg = invocation.getArgument(0);
              List<String> texts = invocation.getArgument(1);
              int dim = cfg.requestedDimensions() != null ? cfg.requestedDimensions() : 768;
              List<float[]> vectors = new ArrayList<>(texts.size());
              for (int i = 0; i < texts.size(); i++) {
                vectors.add(unitVector(dim, vectorSeed.getAndIncrement()));
              }
              return new EmbeddingBatchResult(vectors, dim);
            });

    // Initial index
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(3);
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(0);
    verify(embeddingClient, times(2)).embed(any(), anyList(), any(), any());

    ResolvedEmbeddingConfig configA = configResolver.resolveActive(OWNER_ID).orElseThrow();
    String fpA = configA.fingerprintForDimension(1536);
    String oldMem1Hash = mapper.memoryEmbedding("mem-1").contentHash();
    String oldMem1Vec = mapper.memoryEmbedding("mem-1").vectorLiteral();

    // 1. Edit mem-1 content and advance updated_at -> re-embedded and overwritten
    clock.advance(Duration.ofSeconds(10));
    mapper.updateMemory(OWNER_ID, "mem-1", "语言", "日常", "默认用中文简洁回复", clock.instant());
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(1);
    verify(embeddingClient, times(3)).embed(any(), anyList(), any(), any());
    assertThat(mapper.memoryEmbedding("mem-1").contentHash()).isNotEqualTo(oldMem1Hash);
    assertThat(mapper.memoryEmbedding("mem-1").vectorLiteral()).isNotEqualTo(oldMem1Vec);
    assertThat(mapper.memoryEmbedding("mem-1").embeddingFingerprint()).isEqualTo(fpA);

    // 2. Touch mem-2 updated_at WITHOUT changing text -> touches updated_at, skips upstream embed
    clock.advance(Duration.ofSeconds(10));
    mapper.updateMemory(OWNER_ID, "mem-2", "格式", null, "代码示例带类型", clock.instant());
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(1);
    verify(embeddingClient, times(3)).embed(any(), anyList(), any(), any());
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(0);

    // 3. Switch provider/model to Gemini with native dimensions (dimensions = null -> 768)
    clock.advance(Duration.ofSeconds(10));
    settingsStore.put(OWNER_ID, true, PROVIDER_B, "gemini-embedding-001", null);
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(3);

    ResolvedEmbeddingConfig configB = configResolver.resolveActive(OWNER_ID).orElseThrow();
    String fpB = configB.fingerprintForDimension(768);
    assertThat(fpB).isNotEqualTo(fpA);
    assertThat(mapper.memoryEmbedding("mem-1").embeddingFingerprint()).isEqualTo(fpB);
    assertThat(mapper.memoryEmbedding("mem-1").embeddingDim()).isEqualTo(768);
    assertThat(mapper.memoryEmbedding("mem-2").embeddingFingerprint()).isEqualTo(fpB);
    assertThat(mapper.episodeEmbedding("task-1").embeddingFingerprint()).isEqualTo(fpB);
    assertThat(mapper.episodeEmbedding("task-1").embeddingDim()).isEqualTo(768);

    // Converged -> next pass is idle
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(0);
  }

  @Test
  void upstreamFailureEntersExponentialBackoffAndResumesImmediatelyAfterReset() {
    settingsStore.put(OWNER_ID, true, PROVIDER_A, "openai/text-embedding-3-small", 1536);
    mapper.addMemory(OWNER_ID, "mem-1", "主题", null, "内容", clock.instant());

    when(embeddingClient.embed(any(), anyList(), any(), any()))
        .thenThrow(new EmbeddingCallException("rate_limited", new RuntimeException(SECRET_KEY)))
        .thenThrow(new EmbeddingCallException("upstream_error"))
        .thenThrow(new EmbeddingCallException("timeout"))
        .thenReturn(new EmbeddingBatchResult(List.of(unitVector(1536, 1)), 1536));

    // Failure 1 -> 30s backoff
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(0);
    assertThat(statusRegistry.lastErrorCode(OWNER_ID)).isEqualTo("rate_limited");
    assertThat(statusRegistry.isInBackoff(OWNER_ID)).isTrue();
    verify(embeddingClient, times(1)).embed(any(), anyList(), any(), any());

    // At T+29s: still backed off, skipped without calling upstream
    clock.advance(Duration.ofSeconds(29));
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(0);
    verify(embeddingClient, times(1)).embed(any(), anyList(), any(), any());

    // At T+30s: Failure 2 -> 2m (120s) backoff
    clock.advance(Duration.ofSeconds(1));
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(0);
    assertThat(statusRegistry.lastErrorCode(OWNER_ID)).isEqualTo("upstream_error");
    verify(embeddingClient, times(2)).embed(any(), anyList(), any(), any());

    clock.advance(Duration.ofSeconds(119));
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(0);
    verify(embeddingClient, times(2)).embed(any(), anyList(), any(), any());

    // At T+150s: Failure 3 -> 10m (600s) backoff
    clock.advance(Duration.ofSeconds(1));
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(0);
    assertThat(statusRegistry.lastErrorCode(OWNER_ID)).isEqualTo("timeout");
    verify(embeddingClient, times(3)).embed(any(), anyList(), any(), any());

    clock.advance(Duration.ofSeconds(599));
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(0);
    verify(embeddingClient, times(3)).embed(any(), anyList(), any(), any());

    // Reset backoff immediately resumes without waiting out remaining cooldown
    statusRegistry.resetBackoff(OWNER_ID);
    assertThat(statusRegistry.isInBackoff(OWNER_ID)).isFalse();
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(1);
    assertThat(statusRegistry.lastErrorCode(OWNER_ID)).isNull();
    verify(embeddingClient, times(4)).embed(any(), anyList(), any(), any());
  }

  @Test
  void archivedProviderAndDisabledOwnerSkipUpstreamCleanlyAndCleanupDeletesRevokedRows() {
    mapper.addMemory(OWNER_ID, "mem-1", "主题", null, "内容", clock.instant());

    // Disabled owner -> no upstream call, no error, no backoff
    settingsStore.put(OWNER_ID, false, PROVIDER_A, "openai/text-embedding-3-small", 1536);
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(0);
    assertThat(statusRegistry.lastErrorCode(OWNER_ID)).isNull();
    assertThat(statusRegistry.isInBackoff(OWNER_ID)).isFalse();
    verify(embeddingClient, never()).embed(any(), anyList(), any(), any());

    // Archived provider -> skipped without crashing, marks provider_unavailable and backs off
    settingsStore.put(OWNER_ID, true, ARCHIVED_PROVIDER, "openai/text-embedding-3-small", 1536);
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(0);
    assertThat(statusRegistry.lastErrorCode(OWNER_ID)).isEqualTo("provider_unavailable");
    assertThat(statusRegistry.isInBackoff(OWNER_ID)).isTrue();
    verify(embeddingClient, never()).embed(any(), anyList(), any(), any());

    // Cleanup revoked memory embeddings delegates cleanly
    mapper.upsertMemoryEmbedding(
        EmbeddingUpsert.MemoryWrite.builder()
            .ownerId(OWNER_ID)
            .memoryId("mem-1")
            .contentHash("hash-1")
            .embeddingFingerprint("fp-1")
            .embeddingDim(768)
            .vectorLiteral("[1.0]")
            .sourceUpdatedAt(clock.instant())
            .build());
    mapper.revokeMemory("mem-1");
    assertThat(indexer.cleanupRevokedMemoryEmbeddings()).isEqualTo(1);
    assertThat(mapper.memoryEmbedding("mem-1")).isNull();
  }

  @Test
  void workerRunPassProcessesEnabledOwnersAndLifecycleStopsCleanly() {
    settingsStore.put(OWNER_ID, true, PROVIDER_A, "openai/text-embedding-3-small", 1536);
    mapper.addMemory(OWNER_ID, "mem-1", "主题", null, "内容", clock.instant());
    when(embeddingClient.embed(any(), anyList(), any(), any()))
        .thenReturn(new EmbeddingBatchResult(List.of(unitVector(1536, 1)), 1536));

    MemoryEmbeddingWorker worker = new MemoryEmbeddingWorker(settingsStore, indexer);
    assertThat(worker.isRunning()).isFalse();
    assertThat(worker.runPass()).isEqualTo(1);
    assertThat(worker.runPass()).isEqualTo(0);

    worker.start();
    assertThat(worker.isRunning()).isTrue();
    worker.requestWakeup();
    worker.stop();
    assertThat(worker.isRunning()).isFalse();
  }

  @Test
  void settingsServiceReadsLiveProgressFromStoreAndWakesWorkerOnEnableAndTest() {
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    SessionReference session = new SessionReference(OWNER_ID, "session-digest-1");
    when(identity.isActive(session)).thenReturn(true);
    EmbeddingIndexWakeup wakeup = mock(EmbeddingIndexWakeup.class);

    EmbeddingSettingsService settingsService =
        new EmbeddingSettingsService(
            settingsStore,
            modelProfiles,
            configResolver,
            embeddingClient,
            statusRegistry,
            identity,
            embeddingStore,
            wakeup);

    mapper.addMemory(OWNER_ID, "mem-1", "偏好", null, "简洁输出", clock.instant());
    mapper.addEpisode(OWNER_ID, "task-1", "conv-1", "排查", "检查日志", null, "已修复", clock.instant());

    EmbeddingSettingsView enabledView =
        settingsService.save(
            session,
            EmbeddingSettingsCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(1L)
                .enabled(true)
                .providerId(PROVIDER_A)
                .modelName("openai/text-embedding-3-small")
                .dimensions(null)
                .build());
    verify(wakeup, times(1)).requestWakeup();
    assertThat(enabledView.status().state()).isEqualTo("indexing");
    assertThat(enabledView.status().totalMemories()).isEqualTo(1);
    assertThat(enabledView.status().indexedMemories()).isEqualTo(0);
    assertThat(enabledView.status().totalEpisodes()).isEqualTo(1);
    assertThat(enabledView.status().indexedEpisodes()).isEqualTo(0);

    when(embeddingClient.embed(any(), anyList(), any(), any()))
        .thenReturn(new EmbeddingBatchResult(List.of(unitVector(1536, 1)), 1536));
    assertThat(indexer.processOwner(OWNER_ID)).isEqualTo(2);

    EmbeddingSettingsView readyView = settingsService.read(session);
    assertThat(readyView.status().state()).isEqualTo("ready");
    assertThat(readyView.status().activeDimensions()).isEqualTo(1536);
    assertThat(readyView.status().indexedMemories()).isEqualTo(1);
    assertThat(readyView.status().indexedEpisodes()).isEqualTo(1);

    // Test ping triggers wakeup on success
    settingsService.test(session, PROVIDER_A, "openai/text-embedding-3-small", 1536);
    verify(wakeup, times(2)).requestWakeup();

    // Disabling settings does not trigger wakeup
    settingsService.save(
        session,
        EmbeddingSettingsCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(2L)
            .enabled(false)
            .providerId(PROVIDER_A)
            .modelName("openai/text-embedding-3-small")
            .dimensions(null)
            .build());
    verify(wakeup, times(2)).requestWakeup();
  }

  private void registerProvider(
      String id, String name, String apiStyle, String baseUrl, boolean archived) {
    ModelProviderRecord record =
        ModelProviderRecord.builder()
            .id(id)
            .ownerId(OWNER_ID)
            .name(name)
            .apiStyle(apiStyle)
            .baseUrl(baseUrl)
            .credential("enc-" + id)
            .credentialBinding("bind-" + id)
            .currentVersionId("ver-" + id)
            .revision(1L)
            .useProxy(false)
            .archived(archived)
            .build();
    when(modelProfiles.provider(OWNER_ID, id)).thenReturn(Optional.of(record));
  }

  private static float[] unitVector(int dim, int hotIndex) {
    float[] values = new float[dim];
    values[Math.floorMod(hotIndex, dim)] = 1.0f;
    return values;
  }

  private static final class MutableClock extends Clock {
    private Instant now;

    private MutableClock(Instant initial) {
      this.now = initial;
    }

    void advance(Duration delta) {
      this.now = this.now.plus(delta);
    }

    @Override
    public ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(ZoneId zone) {
      return this;
    }

    @Override
    public Instant instant() {
      return now;
    }
  }

  private static final class InMemorySettingsStore implements EmbeddingSettingsStore {
    private final Map<String, EmbeddingSettingsRecord> rows = new HashMap<>();

    void put(
        String ownerId, boolean enabled, String providerId, String modelName, Integer dimensions) {
      rows.put(
          ownerId,
          EmbeddingSettingsRecord.builder()
              .ownerId(ownerId)
              .enabled(enabled)
              .providerId(providerId)
              .modelName(modelName)
              .dimensions(dimensions)
              .revision(1L)
              .updatedAt(Instant.now())
              .build());
    }

    @Override
    public Optional<EmbeddingSettingsRecord> find(String ownerId) {
      return Optional.ofNullable(rows.get(ownerId));
    }

    @Override
    public List<String> listEnabledOwners() {
      return rows.values().stream()
          .filter(EmbeddingSettingsRecord::enabled)
          .map(EmbeddingSettingsRecord::ownerId)
          .toList();
    }

    @Override
    public boolean isProviderInUse(String ownerId, String providerId) {
      EmbeddingSettingsRecord record = rows.get(ownerId);
      return record != null && record.enabled() && providerId.equals(record.providerId());
    }

    @Override
    public void initialize(String ownerId) {
      rows.putIfAbsent(
          ownerId,
          EmbeddingSettingsRecord.builder()
              .ownerId(ownerId)
              .enabled(false)
              .providerId(null)
              .modelName(null)
              .dimensions(null)
              .revision(1L)
              .updatedAt(Instant.now())
              .build());
    }

    @Override
    public int update(
        String ownerId,
        long baseRevision,
        boolean enabled,
        String providerId,
        String modelName,
        Integer dimensions) {
      EmbeddingSettingsRecord prev = rows.get(ownerId);
      if (prev == null || prev.revision() != baseRevision) {
        return 0;
      }
      rows.put(
          ownerId,
          EmbeddingSettingsRecord.builder()
              .ownerId(ownerId)
              .enabled(enabled)
              .providerId(providerId)
              .modelName(modelName)
              .dimensions(dimensions)
              .revision(prev.revision() + 1L)
              .updatedAt(Instant.now())
              .build());
      return 1;
    }

    @Override
    public Optional<String> operationReceipt(
        String ownerId, String operationId, String fingerprint) {
      return Optional.empty();
    }

    @Override
    public boolean operationUsed(String ownerId, String operationId) {
      return false;
    }

    @Override
    public void recordOperation(
        String ownerId, String operationId, String fingerprint, String receiptJson) {}
  }

  private static final class InMemoryEmbeddingMapper implements MemoryEmbeddingMapper {
    private final Clock clock;
    private final Map<String, MemoryRow> memories = new LinkedHashMap<>();
    private final Map<String, EpisodeRow> episodes = new LinkedHashMap<>();
    private final Map<String, MemoryEmbeddingRow> memoryEmbeddings = new HashMap<>();
    private final Map<String, EpisodeEmbeddingRow> episodeEmbeddings = new HashMap<>();

    private InMemoryEmbeddingMapper(Clock clock) {
      this.clock = clock;
    }

    void addMemory(
        String ownerId, String id, String topic, String scope, String content, Instant updatedAt) {
      memories.put(id, new MemoryRow(id, ownerId, topic, scope, content, updatedAt, false));
    }

    void updateMemory(
        String ownerId, String id, String topic, String scope, String content, Instant updatedAt) {
      memories.put(id, new MemoryRow(id, ownerId, topic, scope, content, updatedAt, false));
    }

    void revokeMemory(String id) {
      MemoryRow prev = memories.get(id);
      if (prev != null) {
        memories.put(
            id,
            new MemoryRow(
                prev.id(),
                prev.ownerId(),
                prev.topic(),
                prev.scope(),
                prev.content(),
                clock.instant(),
                true));
      }
    }

    void addEpisode(
        String ownerId,
        String id,
        String conversationId,
        String title,
        String goal,
        String deliveryLabels,
        String answer,
        Instant updatedAt) {
      episodes.put(
          id,
          new EpisodeRow(
              id, ownerId, conversationId, title, goal, deliveryLabels, answer, updatedAt));
    }

    MemoryEmbeddingRow memoryEmbedding(String id) {
      return memoryEmbeddings.get(id);
    }

    EpisodeEmbeddingRow episodeEmbedding(String id) {
      return episodeEmbeddings.get(id);
    }

    @Override
    public int deleteEpisodeEmbedding(String ownerId, String taskId) {
      EpisodeEmbeddingRow existing = episodeEmbeddings.get(taskId);
      if (existing != null && existing.ownerId().equals(ownerId)) {
        episodeEmbeddings.remove(taskId);
        return 1;
      }
      return 0;
    }

    @Override
    public List<EmbeddingWorkItem.MemoryItem> findMemoriesNeedingEmbedding(
        String ownerId, String activeFingerprint, int limit) {
      return memories.values().stream()
          .filter(m -> m.ownerId().equals(ownerId) && !m.revoked())
          .filter(
              m -> {
                MemoryEmbeddingRow emb = memoryEmbeddings.get(m.id());
                return emb == null
                    || emb.updatedAt().isBefore(m.updatedAt())
                    || activeFingerprint == null
                    || !activeFingerprint.equals(emb.embeddingFingerprint());
              })
          .sorted(
              Comparator.comparing(MemoryRow::updatedAt).reversed().thenComparing(MemoryRow::id))
          .limit(limit)
          .map(
              m -> {
                MemoryEmbeddingRow emb = memoryEmbeddings.get(m.id());
                return EmbeddingWorkItem.MemoryItem.builder()
                    .id(m.id())
                    .topic(m.topic())
                    .scope(m.scope())
                    .content(m.content())
                    .sourceUpdatedAt(m.updatedAt())
                    .existingContentHash(emb == null ? null : emb.contentHash())
                    .existingFingerprint(emb == null ? null : emb.embeddingFingerprint())
                    .build();
              })
          .toList();
    }

    @Override
    public List<EmbeddingWorkItem.EpisodeItem> findEpisodesNeedingEmbedding(
        String ownerId, String activeFingerprint, int maxRecentEpisodes, int limit) {
      return episodes.values().stream()
          .filter(e -> e.ownerId().equals(ownerId))
          .sorted(
              Comparator.comparing(EpisodeRow::updatedAt).reversed().thenComparing(EpisodeRow::id))
          .limit(maxRecentEpisodes)
          .filter(
              e -> {
                EpisodeEmbeddingRow emb = episodeEmbeddings.get(e.id());
                return emb == null
                    || emb.taskUpdatedAt().isBefore(e.updatedAt())
                    || activeFingerprint == null
                    || !activeFingerprint.equals(emb.embeddingFingerprint());
              })
          .limit(limit)
          .map(
              e -> {
                EpisodeEmbeddingRow emb = episodeEmbeddings.get(e.id());
                return EmbeddingWorkItem.EpisodeItem.builder()
                    .id(e.id())
                    .conversationId(e.conversationId())
                    .conversationTitle(e.title())
                    .goal(e.goal())
                    .deliveryLabels(e.deliveryLabels())
                    .answer(e.answer())
                    .sourceUpdatedAt(e.updatedAt())
                    .existingContentHash(emb == null ? null : emb.contentHash())
                    .existingFingerprint(emb == null ? null : emb.embeddingFingerprint())
                    .build();
              })
          .toList();
    }

    @Override
    public int upsertMemoryEmbedding(EmbeddingUpsert.MemoryWrite write) {
      MemoryRow mem = memories.get(write.memoryId());
      if (mem == null || mem.revoked() || !mem.ownerId().equals(write.ownerId())) {
        return 0;
      }
      Instant now = clock.instant();
      Instant effective =
          write.sourceUpdatedAt() != null && write.sourceUpdatedAt().isAfter(now)
              ? write.sourceUpdatedAt()
              : now;
      memoryEmbeddings.put(
          write.memoryId(),
          new MemoryEmbeddingRow(
              write.ownerId(),
              write.contentHash(),
              write.embeddingFingerprint(),
              write.embeddingDim(),
              write.vectorLiteral(),
              effective));
      return 1;
    }

    @Override
    public int upsertEpisodeEmbedding(EmbeddingUpsert.EpisodeWrite write) {
      EpisodeRow ep = episodes.get(write.taskId());
      if (ep == null || !ep.ownerId().equals(write.ownerId())) {
        return 0;
      }
      episodeEmbeddings.put(
          write.taskId(),
          new EpisodeEmbeddingRow(
              write.ownerId(),
              write.contentHash(),
              write.embeddingFingerprint(),
              write.embeddingDim(),
              write.vectorLiteral(),
              write.taskUpdatedAt(),
              clock.instant()));
      return 1;
    }

    @Override
    public int touchMemoryEmbeddingUpdatedAt(
        String ownerId,
        String memoryId,
        String contentHash,
        String embeddingFingerprint,
        Instant sourceUpdatedAt) {
      MemoryEmbeddingRow prev = memoryEmbeddings.get(memoryId);
      if (prev == null
          || !prev.ownerId().equals(ownerId)
          || !prev.contentHash().equals(contentHash)
          || !prev.embeddingFingerprint().equals(embeddingFingerprint)) {
        return 0;
      }
      Instant now = clock.instant();
      Instant effective =
          sourceUpdatedAt != null && sourceUpdatedAt.isAfter(now) ? sourceUpdatedAt : now;
      memoryEmbeddings.put(
          memoryId,
          new MemoryEmbeddingRow(
              prev.ownerId(),
              prev.contentHash(),
              prev.embeddingFingerprint(),
              prev.embeddingDim(),
              prev.vectorLiteral(),
              effective));
      return 1;
    }

    @Override
    public int touchEpisodeEmbeddingUpdatedAt(
        String ownerId,
        String taskId,
        String contentHash,
        String embeddingFingerprint,
        Instant taskUpdatedAt) {
      EpisodeEmbeddingRow prev = episodeEmbeddings.get(taskId);
      if (prev == null
          || !prev.ownerId().equals(ownerId)
          || !prev.contentHash().equals(contentHash)
          || !prev.embeddingFingerprint().equals(embeddingFingerprint)) {
        return 0;
      }
      episodeEmbeddings.put(
          taskId,
          new EpisodeEmbeddingRow(
              prev.ownerId(),
              prev.contentHash(),
              prev.embeddingFingerprint(),
              prev.embeddingDim(),
              prev.vectorLiteral(),
              taskUpdatedAt,
              clock.instant()));
      return 1;
    }

    @Override
    public int deleteRevokedMemoryEmbeddings() {
      List<String> toRemove =
          memoryEmbeddings.keySet().stream()
              .filter(
                  id -> {
                    MemoryRow m = memories.get(id);
                    return m != null && m.revoked();
                  })
              .toList();
      toRemove.forEach(memoryEmbeddings::remove);
      return toRemove.size();
    }

    @Override
    public int countTotalMemories(String ownerId) {
      return (int)
          memories.values().stream()
              .filter(m -> m.ownerId().equals(ownerId) && !m.revoked())
              .count();
    }

    @Override
    public int countIndexedMemories(String ownerId, String fingerprint) {
      return (int)
          memoryEmbeddings.entrySet().stream()
              .filter(
                  entry -> {
                    MemoryRow m = memories.get(entry.getKey());
                    MemoryEmbeddingRow emb = entry.getValue();
                    return m != null
                        && !m.revoked()
                        && emb.ownerId().equals(ownerId)
                        && emb.embeddingFingerprint().equals(fingerprint);
                  })
              .count();
    }

    @Override
    public int countTotalEpisodes(String ownerId, int maxRecentEpisodes) {
      long count = episodes.values().stream().filter(e -> e.ownerId().equals(ownerId)).count();
      return (int) Math.min(count, maxRecentEpisodes);
    }

    @Override
    public int countIndexedEpisodes(String ownerId, String fingerprint, int maxRecentEpisodes) {
      return (int)
          episodes.values().stream()
              .filter(e -> e.ownerId().equals(ownerId))
              .sorted(
                  Comparator.comparing(EpisodeRow::updatedAt)
                      .reversed()
                      .thenComparing(EpisodeRow::id))
              .limit(maxRecentEpisodes)
              .filter(
                  e -> {
                    EpisodeEmbeddingRow emb = episodeEmbeddings.get(e.id());
                    return emb != null && emb.embeddingFingerprint().equals(fingerprint);
                  })
              .count();
    }

    @Override
    public Integer findLatestActiveDimension(String ownerId, String fingerprintPrefixHint) {
      List<DimTimestamp> rows = new ArrayList<>();
      for (MemoryEmbeddingRow emb : memoryEmbeddings.values()) {
        if (emb.ownerId().equals(ownerId)
            && (fingerprintPrefixHint == null
                || emb.embeddingFingerprint().startsWith(fingerprintPrefixHint))) {
          rows.add(new DimTimestamp(emb.embeddingDim(), emb.updatedAt()));
        }
      }
      for (EpisodeEmbeddingRow emb : episodeEmbeddings.values()) {
        if (emb.ownerId().equals(ownerId)
            && (fingerprintPrefixHint == null
                || emb.embeddingFingerprint().startsWith(fingerprintPrefixHint))) {
          rows.add(new DimTimestamp(emb.embeddingDim(), emb.updatedAt()));
        }
      }
      return rows.stream()
          .max(Comparator.comparing(DimTimestamp::updatedAt))
          .map(DimTimestamp::dim)
          .orElse(null);
    }

    private record MemoryRow(
        String id,
        String ownerId,
        String topic,
        String scope,
        String content,
        Instant updatedAt,
        boolean revoked) {}

    private record EpisodeRow(
        String id,
        String ownerId,
        String conversationId,
        String title,
        String goal,
        String deliveryLabels,
        String answer,
        Instant updatedAt) {}

    private record MemoryEmbeddingRow(
        String ownerId,
        String contentHash,
        String embeddingFingerprint,
        int embeddingDim,
        String vectorLiteral,
        Instant updatedAt) {}

    private record EpisodeEmbeddingRow(
        String ownerId,
        String contentHash,
        String embeddingFingerprint,
        int embeddingDim,
        String vectorLiteral,
        Instant taskUpdatedAt,
        Instant updatedAt) {}

    private record DimTimestamp(int dim, Instant updatedAt) {}
  }
}
