package com.donts.backend.agent.application.embedding;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.embedding.dto.EmbeddingBatchResult;
import com.donts.backend.agent.application.embedding.dto.EmbeddingCallException;
import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsCommand;
import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsRecord;
import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsView;
import com.donts.backend.agent.application.embedding.dto.EmbeddingTaskType;
import com.donts.backend.agent.application.embedding.dto.EmbeddingTestResult;
import com.donts.backend.agent.application.embedding.dto.ResolvedEmbeddingConfig;
import com.donts.backend.agent.application.embedding.port.EmbeddingClient;
import com.donts.backend.agent.application.embedding.port.EmbeddingNetworkPolicy;
import com.donts.backend.agent.application.embedding.port.EmbeddingProgressReader;
import com.donts.backend.agent.application.embedding.port.EmbeddingSettingsStore;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.model.dto.ModelArchiveCommand;
import com.donts.backend.agent.application.model.dto.ModelProviderRecord;
import com.donts.backend.agent.application.model.dto.ModelProviderView;
import com.donts.backend.agent.application.model.port.ModelCredentials;
import com.donts.backend.agent.application.model.port.ModelDefaults;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.donts.backend.agent.interfaces.http.embedding.EmbeddingSettingsController;
import com.donts.backend.agent.interfaces.http.embedding.dto.SaveEmbeddingSettingsRequest;
import com.donts.backend.agent.interfaces.http.embedding.dto.TestEmbeddingSettingsRequest;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class EmbeddingSettingsServiceTest {
  private static final String OWNER_ID = "owner-1";
  private static final String PROVIDER_A = "00000000-0000-4000-8000-000000000031";
  private static final String PROVIDER_B = "00000000-0000-4000-8000-000000000032";
  private static final String ARCHIVED_PROVIDER = "00000000-0000-4000-8000-000000000033";
  private static final String PRIVATE_IP_PROVIDER = "00000000-0000-4000-8000-000000000034";
  private static final String OTHER_OWNER_PROVIDER = "00000000-0000-4000-8000-000000000035";
  private static final String SECRET_KEY = "sk-settings-secret-key-xyz";

  private InMemoryEmbeddingSettingsStore settingsStore;
  private ModelProfileStore modelProfiles;
  private ModelCredentials credentials;
  private EmbeddingClient embeddingClient;
  private EmbeddingStatusRegistry statusRegistry;
  private ExecutionIdentity identity;
  private SessionReference session;
  private EmbeddingConfigResolver configResolver;
  private EmbeddingSettingsService service;

  @BeforeEach
  void setUp() {
    settingsStore = new InMemoryEmbeddingSettingsStore();
    modelProfiles = mock(ModelProfileStore.class);
    credentials = mock(ModelCredentials.class);
    embeddingClient = mock(EmbeddingClient.class);
    statusRegistry =
        new EmbeddingStatusRegistry(
            Clock.fixed(Instant.parse("2026-12-06T09:00:00Z"), ZoneOffset.UTC));
    identity = mock(ExecutionIdentity.class);
    session = new SessionReference(OWNER_ID, "session-digest-1");
    when(identity.isActive(session)).thenReturn(true);
    when(identity.capture()).thenReturn(session);
    when(credentials.available()).thenReturn(true);
    when(credentials.decrypt(anyString(), anyString(), anyString())).thenReturn(SECRET_KEY);

    registerProvider(PROVIDER_A, "OpenRouter", "responses", "https://openrouter.ai/api/v1", false);
    registerProvider(
        PROVIDER_B, "Google Gemini", "gemini", "https://generativelanguage.googleapis.com", false);
    registerProvider(ARCHIVED_PROVIDER, "Archived", "responses", "https://api.openai.com/v1", true);
    registerProvider(
        PRIVATE_IP_PROVIDER, "Private Net", "responses", "https://172.21.16.16/v1", false);
    when(modelProfiles.provider(OWNER_ID, OTHER_OWNER_PROVIDER)).thenReturn(Optional.empty());

    configResolver =
        new EmbeddingConfigResolver(
            settingsStore, modelProfiles, credentials, new EmbeddingNetworkPolicy() {});
    service =
        new EmbeddingSettingsService(
            settingsStore,
            modelProfiles,
            configResolver,
            embeddingClient,
            statusRegistry,
            identity,
            (EmbeddingProgressReader) null);
  }

  @Test
  void uninitializedAccountReadsDefaultDisabledRevisionOne() {
    EmbeddingSettingsView view = service.read(session);

    assertThat(view.enabled()).isFalse();
    assertThat(view.revision()).isEqualTo(1L);
    assertThat(view.providerId()).isNull();
    assertThat(view.providerName()).isNull();
    assertThat(view.providerApiStyle()).isNull();
    assertThat(view.providerAvailable()).isFalse();
    assertThat(view.modelName()).isNull();
    assertThat(view.dimensions()).isNull();
    assertThat(view.status().state()).isEqualTo("disabled");
  }

  @Test
  void saveValidatesProviderOwnershipArchiveStatusAndRequiredFields() {
    EmbeddingSettingsView saved =
        service.save(
            session,
            EmbeddingSettingsCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(1L)
                .enabled(true)
                .providerId(PROVIDER_A)
                .modelName("openai/text-embedding-3-small")
                .dimensions(1536)
                .build());
    assertThat(saved.enabled()).isTrue();
    assertThat(saved.revision()).isEqualTo(2L);
    assertThat(saved.providerId()).isEqualTo(PROVIDER_A);
    assertThat(saved.providerName()).isEqualTo("OpenRouter");
    assertThat(saved.providerApiStyle()).isEqualTo("responses");
    assertThat(saved.providerAvailable()).isTrue();
    assertThat(saved.modelName()).isEqualTo("openai/text-embedding-3-small");
    assertThat(saved.dimensions()).isEqualTo(1536);

    // Archived provider rejected with INVALID_INPUT (both enabled and disabled)
    assertBusinessError(
        () ->
            service.save(
                session,
                EmbeddingSettingsCommand.builder()
                    .operationId(UUID.randomUUID().toString())
                    .baseRevision(2L)
                    .enabled(true)
                    .providerId(ARCHIVED_PROVIDER)
                    .modelName("text-embedding-3-small")
                    .dimensions(1536)
                    .build()),
        ErrorCode.INVALID_INPUT);
    assertBusinessError(
        () ->
            service.save(
                session,
                EmbeddingSettingsCommand.builder()
                    .operationId(UUID.randomUUID().toString())
                    .baseRevision(2L)
                    .enabled(false)
                    .providerId(ARCHIVED_PROVIDER)
                    .modelName(null)
                    .dimensions(null)
                    .build()),
        ErrorCode.INVALID_INPUT);

    // Other-owner / missing provider rejected with NOT_FOUND
    assertBusinessError(
        () ->
            service.save(
                session,
                EmbeddingSettingsCommand.builder()
                    .operationId(UUID.randomUUID().toString())
                    .baseRevision(2L)
                    .enabled(true)
                    .providerId(OTHER_OWNER_PROVIDER)
                    .modelName("text-embedding-3-small")
                    .dimensions(1536)
                    .build()),
        ErrorCode.NOT_FOUND);

    // Enabled without providerId or modelName rejected with INVALID_INPUT
    assertBusinessError(
        () ->
            service.save(
                session,
                EmbeddingSettingsCommand.builder()
                    .operationId(UUID.randomUUID().toString())
                    .baseRevision(2L)
                    .enabled(true)
                    .providerId(null)
                    .modelName("text-embedding-3-small")
                    .dimensions(1536)
                    .build()),
        ErrorCode.INVALID_INPUT);
    assertBusinessError(
        () ->
            service.save(
                session,
                EmbeddingSettingsCommand.builder()
                    .operationId(UUID.randomUUID().toString())
                    .baseRevision(2L)
                    .enabled(true)
                    .providerId(PROVIDER_A)
                    .modelName("   ")
                    .dimensions(1536)
                    .build()),
        ErrorCode.INVALID_INPUT);
  }

  @Test
  void privateIpProviderIsRejectedOnSaveEnabledAndOnTest() {
    assertBusinessError(
        () ->
            service.save(
                session,
                EmbeddingSettingsCommand.builder()
                    .operationId(UUID.randomUUID().toString())
                    .baseRevision(1L)
                    .enabled(true)
                    .providerId(PRIVATE_IP_PROVIDER)
                    .modelName("text-embedding-3-small")
                    .dimensions(1536)
                    .build()),
        ErrorCode.INVALID_INPUT);

    assertBusinessError(
        () -> service.test(session, PRIVATE_IP_PROVIDER, "text-embedding-3-small", 1536),
        ErrorCode.INVALID_INPUT);

    verify(embeddingClient, never()).embed(any(), anyList(), any(), any());
  }

  @ParameterizedTest
  @ValueSource(ints = {-1, 0, 63, 4001})
  void dimensionsRejectsOutOfRangeValues(int invalidDim) {
    assertBusinessError(
        () ->
            service.save(
                session,
                EmbeddingSettingsCommand.builder()
                    .operationId(UUID.randomUUID().toString())
                    .baseRevision(1L)
                    .enabled(true)
                    .providerId(PROVIDER_A)
                    .modelName("text-embedding-3-small")
                    .dimensions(invalidDim)
                    .build()),
        ErrorCode.INVALID_INPUT);
  }

  @Test
  void dimensionsAcceptsNullAndBoundaryValues() {
    EmbeddingSettingsView nullDim =
        service.save(
            session,
            EmbeddingSettingsCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(1L)
                .enabled(true)
                .providerId(PROVIDER_A)
                .modelName("text-embedding-3-small")
                .dimensions(null)
                .build());
    assertThat(nullDim.dimensions()).isNull();

    EmbeddingSettingsView minDim =
        service.save(
            session,
            EmbeddingSettingsCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(2L)
                .enabled(true)
                .providerId(PROVIDER_A)
                .modelName("text-embedding-3-small")
                .dimensions(64)
                .build());
    assertThat(minDim.dimensions()).isEqualTo(64);

    EmbeddingSettingsView maxDim =
        service.save(
            session,
            EmbeddingSettingsCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(3L)
                .enabled(true)
                .providerId(PROVIDER_A)
                .modelName("text-embedding-3-small")
                .dimensions(4000)
                .build());
    assertThat(maxDim.dimensions()).isEqualTo(4000);
  }

  @Test
  void saveSupportsIdempotentReplayOperationConflictAndRevisionConflict() {
    String operationId = UUID.randomUUID().toString();
    EmbeddingSettingsCommand command =
        EmbeddingSettingsCommand.builder()
            .operationId(operationId)
            .baseRevision(1L)
            .enabled(true)
            .providerId(PROVIDER_A)
            .modelName("text-embedding-3-small")
            .dimensions(1536)
            .build();

    EmbeddingSettingsView first = service.save(session, command);
    EmbeddingSettingsView replayed = service.save(session, command);
    assertThat(replayed).isEqualTo(first);
    assertThat(settingsStore.find(OWNER_ID).orElseThrow().revision()).isEqualTo(2L);

    // Same operationId with different payload -> OPERATION_CONFLICT
    EmbeddingSettingsCommand mutated =
        EmbeddingSettingsCommand.builder()
            .operationId(operationId)
            .baseRevision(1L)
            .enabled(true)
            .providerId(PROVIDER_A)
            .modelName("text-embedding-3-large")
            .dimensions(1536)
            .build();
    assertBusinessError(() -> service.save(session, mutated), ErrorCode.OPERATION_CONFLICT);

    // New operationId with stale baseRevision -> REVISION_CONFLICT
    EmbeddingSettingsCommand stale =
        EmbeddingSettingsCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(1L)
            .enabled(true)
            .providerId(PROVIDER_B)
            .modelName("gemini-embedding-001")
            .dimensions(768)
            .build();
    assertBusinessError(() -> service.save(session, stale), ErrorCode.REVISION_CONFLICT);
  }

  @Test
  void testSendsPingResetsBackoffAndReturnsSafeErrorCodeWithoutLeakingKey() {
    ResolvedEmbeddingConfig expectedConfig =
        configResolver.resolveProvider(OWNER_ID, PROVIDER_A, "text-embedding-3-small", 1536);
    statusRegistry.recordFailure(OWNER_ID, expectedConfig.configKey(), "upstream_error");
    assertThat(statusRegistry.isInBackoff(OWNER_ID)).isTrue();
    assertThat(statusRegistry.lastErrorCode(OWNER_ID)).isEqualTo("upstream_error");

    when(embeddingClient.embed(
            eq(expectedConfig),
            eq(List.of("ping")),
            eq(EmbeddingTaskType.RETRIEVAL_QUERY),
            eq(Duration.ofSeconds(10))))
        .thenReturn(new EmbeddingBatchResult(List.of(new float[1536]), 1536));

    EmbeddingTestResult ok = service.test(session, PROVIDER_A, "text-embedding-3-small", 1536);
    assertThat(ok.ok()).isTrue();
    assertThat(ok.dimensions()).isEqualTo(1536);
    assertThat(ok.latencyMs()).isGreaterThanOrEqualTo(0L);
    assertThat(ok.errorCode()).isNull();
    assertThat(statusRegistry.isInBackoff(OWNER_ID)).isFalse();
    assertThat(statusRegistry.lastErrorCode(OWNER_ID)).isNull();

    // Upstream failure returns safe errorCode and never exposes API key
    when(embeddingClient.embed(
            any(), eq(List.of("ping")), eq(EmbeddingTaskType.RETRIEVAL_QUERY), any()))
        .thenThrow(new EmbeddingCallException("auth_failed", new RuntimeException(SECRET_KEY)));

    EmbeddingTestResult failed = service.test(session, PROVIDER_A, "text-embedding-3-small", 1536);
    assertThat(failed.ok()).isFalse();
    assertThat(failed.dimensions()).isNull();
    assertThat(failed.latencyMs()).isGreaterThanOrEqualTo(0L);
    assertThat(failed.errorCode()).isEqualTo("auth_failed");
    assertThat(JsonUtils.toJson(failed)).doesNotContain(SECRET_KEY);
  }

  @Test
  void modelProvidersArchiveBlocksProviderInActiveEmbeddingUseAndAllowsOnceDisabledOrSwitched() {
    ModelDefaults defaults = mock(ModelDefaults.class);
    when(modelProfiles.lock(OWNER_ID)).thenReturn(5L);
    when(modelProfiles.providerProfiles(OWNER_ID, PROVIDER_A)).thenReturn(List.of());
    when(modelProfiles.providerProfiles(OWNER_ID, PROVIDER_B)).thenReturn(List.of());
    when(modelProfiles.operation(eq(OWNER_ID), anyString())).thenReturn(Optional.empty());
    when(modelProfiles.providerOperationHash(eq(OWNER_ID), anyString()))
        .thenReturn(Optional.empty());

    ModelProviders modelProviders =
        new ModelProviders(modelProfiles, credentials, defaults, identity, settingsStore);

    // 1. Enable embedding using PROVIDER_A
    service.save(
        session,
        EmbeddingSettingsCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(1L)
            .enabled(true)
            .providerId(PROVIDER_A)
            .modelName("text-embedding-3-small")
            .dimensions(1536)
            .build());

    // Archiving PROVIDER_A must fail with INVALID_INPUT while actively used
    assertBusinessError(
        () ->
            modelProviders.archive(
                session,
                PROVIDER_A,
                new ModelArchiveCommand(UUID.randomUUID().toString(), 1L, 5L, null)),
        ErrorCode.INVALID_INPUT);

    // 2. Switch embedding to PROVIDER_B -> archiving PROVIDER_A now succeeds, PROVIDER_B is blocked
    service.save(
        session,
        EmbeddingSettingsCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(2L)
            .enabled(true)
            .providerId(PROVIDER_B)
            .modelName("gemini-embedding-001")
            .dimensions(768)
            .build());

    ModelProviderView archivedA =
        modelProviders.archive(
            session,
            PROVIDER_A,
            new ModelArchiveCommand(UUID.randomUUID().toString(), 1L, 5L, null));
    assertThat(archivedA.archived()).isTrue();

    assertBusinessError(
        () ->
            modelProviders.archive(
                session,
                PROVIDER_B,
                new ModelArchiveCommand(UUID.randomUUID().toString(), 1L, 5L, null)),
        ErrorCode.INVALID_INPUT);

    // 3. Disable embedding -> archiving PROVIDER_B now succeeds
    service.save(
        session,
        EmbeddingSettingsCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(3L)
            .enabled(false)
            .providerId(PROVIDER_B)
            .modelName("gemini-embedding-001")
            .dimensions(768)
            .build());

    ModelProviderView archivedB =
        modelProviders.archive(
            session,
            PROVIDER_B,
            new ModelArchiveCommand(UUID.randomUUID().toString(), 1L, 5L, null));
    assertThat(archivedB.archived()).isTrue();
  }

  @Test
  void controllerSetsNoStoreHeaderAndValidatesRequiredFields() {
    EmbeddingSettingsController controller = new EmbeddingSettingsController(service, identity);
    HttpServletResponse response = mock(HttpServletResponse.class);

    ApiResponse<EmbeddingSettingsView> readRes = controller.read(response);
    assertThat(readRes.data().enabled()).isFalse();
    verify(response).setHeader("Cache-Control", "no-store");

    assertBusinessError(
        () ->
            controller.save(
                SaveEmbeddingSettingsRequest.builder()
                    .operationId(null)
                    .baseRevision(1L)
                    .enabled(false)
                    .build(),
                response),
        ErrorCode.INVALID_INPUT);
    assertBusinessError(
        () ->
            controller.save(
                SaveEmbeddingSettingsRequest.builder()
                    .operationId(UUID.randomUUID().toString())
                    .baseRevision(null)
                    .enabled(false)
                    .build(),
                response),
        ErrorCode.INVALID_INPUT);
    assertBusinessError(
        () ->
            controller.save(
                SaveEmbeddingSettingsRequest.builder()
                    .operationId(UUID.randomUUID().toString())
                    .baseRevision(1L)
                    .enabled(null)
                    .build(),
                response),
        ErrorCode.INVALID_INPUT);
    assertBusinessError(() -> controller.test(null, response), ErrorCode.INVALID_INPUT);

    when(embeddingClient.embed(
            any(), eq(List.of("ping")), eq(EmbeddingTaskType.RETRIEVAL_QUERY), any()))
        .thenReturn(new EmbeddingBatchResult(List.of(new float[1536]), 1536));
    ApiResponse<EmbeddingTestResult> testRes =
        controller.test(
            new TestEmbeddingSettingsRequest(PROVIDER_A, "text-embedding-3-small", 1536), response);
    assertThat(testRes.data().ok()).isTrue();
    assertThat(testRes.data().dimensions()).isEqualTo(1536);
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

  private static void assertBusinessError(
      org.assertj.core.api.ThrowableAssert.ThrowingCallable action, ErrorCode expected) {
    assertThatThrownBy(action)
        .isInstanceOf(BusinessException.class)
        .extracting(error -> ((BusinessException) error).getCode())
        .isEqualTo(expected);
  }

  private static final class InMemoryEmbeddingSettingsStore implements EmbeddingSettingsStore {
    private final Map<String, EmbeddingSettingsRecord> rows = new HashMap<>();
    private final Map<String, OperationEntry> operations = new HashMap<>();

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
      EmbeddingSettingsRecord current = rows.get(ownerId);
      if (current == null || current.revision() != baseRevision) {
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
              .revision(current.revision() + 1L)
              .updatedAt(Instant.now())
              .build());
      return 1;
    }

    @Override
    public Optional<String> operationReceipt(
        String ownerId, String operationId, String fingerprint) {
      OperationEntry entry = operations.get(ownerId + ":" + operationId);
      if (entry != null && entry.fingerprint().equals(fingerprint)) {
        return Optional.of(entry.receiptJson());
      }
      return Optional.empty();
    }

    @Override
    public boolean operationUsed(String ownerId, String operationId) {
      return operations.containsKey(ownerId + ":" + operationId);
    }

    @Override
    public void recordOperation(
        String ownerId, String operationId, String fingerprint, String receiptJson) {
      operations.put(ownerId + ":" + operationId, new OperationEntry(fingerprint, receiptJson));
    }

    private record OperationEntry(String fingerprint, String receiptJson) {}
  }
}
