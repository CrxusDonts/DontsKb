package com.donts.backend.agent.application.embedding;

import com.donts.backend.agent.application.embedding.dto.EmbeddingBatchResult;
import com.donts.backend.agent.application.embedding.dto.EmbeddingCallException;
import com.donts.backend.agent.application.embedding.dto.EmbeddingIndexStatus;
import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsCommand;
import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsRecord;
import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsView;
import com.donts.backend.agent.application.embedding.dto.EmbeddingTaskType;
import com.donts.backend.agent.application.embedding.dto.EmbeddingTestResult;
import com.donts.backend.agent.application.embedding.dto.ResolvedEmbeddingConfig;
import com.donts.backend.agent.application.embedding.port.EmbeddingClient;
import com.donts.backend.agent.application.embedding.port.EmbeddingIndexWakeup;
import com.donts.backend.agent.application.embedding.port.EmbeddingProgressReader;
import com.donts.backend.agent.application.embedding.port.EmbeddingSettingsStore;
import com.donts.backend.agent.application.model.dto.ModelProviderRecord;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 账号级语义检索 Embedding 配置的读取、幂等更新与连接测试服务。 */
@Service
public class EmbeddingSettingsService {
  /** 连接测试超时时长。 */
  private static final Duration TEST_TIMEOUT = Duration.ofSeconds(10);

  /** 连接测试探测文本。 */
  private static final List<String> PING_TEXT = List.of("ping");

  /** 状态编码：未启用。 */
  private static final String STATE_DISABLED = "disabled";

  /** 状态编码：已就绪。 */
  private static final String STATE_READY = "ready";

  /** 状态编码：后台索引中。 */
  private static final String STATE_INDEXING = "indexing";

  /** 状态编码：所引用服务商不可用。 */
  private static final String STATE_PROVIDER_UNAVAILABLE = "provider_unavailable";

  /** 状态编码：后台向量化报错。 */
  private static final String STATE_ERROR = "error";

  /** 语义检索配置存储。 */
  private final EmbeddingSettingsStore settingsStore;

  /** 模型服务商目录存储。 */
  private final ModelProfileStore modelProfiles;

  /** 配置与 SSRF 解析器。 */
  private final EmbeddingConfigResolver configResolver;

  /** 上游 Embedding 客户端。 */
  private final EmbeddingClient embeddingClient;

  /** 进程内状态与退避注册表。 */
  private final EmbeddingStatusRegistry statusRegistry;

  /** 当前会话归属校验器。 */
  private final ExecutionIdentity identity;

  /** 可选索引进度只读查询器。 */
  private final EmbeddingProgressReader progressReader;

  /** 可选后台向量化 Worker 唤醒通知器。 */
  private final EmbeddingIndexWakeup indexWakeup;

  /** Spring 容器自动装配构造器。 */
  @Autowired
  public EmbeddingSettingsService(
      EmbeddingSettingsStore settingsStore,
      ModelProfileStore modelProfiles,
      EmbeddingConfigResolver configResolver,
      EmbeddingClient embeddingClient,
      EmbeddingStatusRegistry statusRegistry,
      ExecutionIdentity identity,
      ObjectProvider<EmbeddingProgressReader> progressReaderProvider,
      ObjectProvider<EmbeddingIndexWakeup> indexWakeupProvider) {
    this(
        settingsStore,
        modelProfiles,
        configResolver,
        embeddingClient,
        statusRegistry,
        identity,
        progressReaderProvider == null ? null : progressReaderProvider.getIfAvailable(),
        indexWakeupProvider == null ? null : indexWakeupProvider.getIfAvailable());
  }

  /** 显式依赖构造器，便于单元测试直接装配。 */
  public EmbeddingSettingsService(
      EmbeddingSettingsStore settingsStore,
      ModelProfileStore modelProfiles,
      EmbeddingConfigResolver configResolver,
      EmbeddingClient embeddingClient,
      EmbeddingStatusRegistry statusRegistry,
      ExecutionIdentity identity,
      EmbeddingProgressReader progressReader) {
    this(
        settingsStore,
        modelProfiles,
        configResolver,
        embeddingClient,
        statusRegistry,
        identity,
        progressReader,
        null);
  }

  /** 显式全依赖构造器，支持注入后台向量化唤醒钩子。 */
  public EmbeddingSettingsService(
      EmbeddingSettingsStore settingsStore,
      ModelProfileStore modelProfiles,
      EmbeddingConfigResolver configResolver,
      EmbeddingClient embeddingClient,
      EmbeddingStatusRegistry statusRegistry,
      ExecutionIdentity identity,
      EmbeddingProgressReader progressReader,
      EmbeddingIndexWakeup indexWakeup) {
    this.settingsStore = settingsStore;
    this.modelProfiles = modelProfiles;
    this.configResolver = configResolver;
    this.embeddingClient = embeddingClient;
    this.statusRegistry = statusRegistry;
    this.identity = identity;
    this.progressReader = progressReader;
    this.indexWakeup = indexWakeup;
  }

  /** 读取当前账号语义检索配置、引用服务商可用性与后台索引进度。 */
  @Transactional(readOnly = true)
  public EmbeddingSettingsView read(SessionReference session) {
    requireActiveSession(session);
    String ownerId = session.ownerId();
    EmbeddingSettingsRecord defaultRecord =
        EmbeddingSettingsRecord.builder()
            .ownerId(ownerId)
            .enabled(false)
            .providerId(null)
            .modelName(null)
            .dimensions(null)
            .revision(1L)
            .updatedAt(null)
            .build();
    EmbeddingSettingsRecord record = settingsStore.find(ownerId).orElse(defaultRecord);
    return buildView(ownerId, record);
  }

  /** 幂等并带乐观锁保护地保存当前账号语义检索配置。 */
  @Transactional
  public EmbeddingSettingsView save(SessionReference session, EmbeddingSettingsCommand command) {
    if (command == null || command.baseRevision() < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String ownerId = session.ownerId();
    if (!settingsStore.lockOwner(ownerId)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    requireActiveSession(session);
    String operationId = UuidStrings.require(command.operationId());
    String fingerprint =
        ContentDigests.sha256(
            ownerId + ":embedding-settings:" + JsonUtils.toCanonicalJson(command));
    Optional<String> replayed = settingsStore.operationReceipt(ownerId, operationId, fingerprint);
    if (replayed.isPresent()) {
      return JsonUtils.fromJson(replayed.get(), EmbeddingSettingsView.class);
    }
    if (settingsStore.operationUsed(ownerId, operationId)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }

    String cleanProviderId = StringUtils.trimToNull(command.providerId());
    if (cleanProviderId != null) {
      cleanProviderId = UuidStrings.require(cleanProviderId);
    }
    String cleanModel = EmbeddingConfigResolver.normalizeModelName(command.modelName());
    EmbeddingConfigResolver.validateDimensions(command.dimensions());

    if (command.enabled()) {
      configResolver.resolveProvider(ownerId, cleanProviderId, cleanModel, command.dimensions());
    } else if (cleanProviderId != null) {
      validateExistingActiveProvider(ownerId, cleanProviderId);
    }

    settingsStore.initialize(ownerId);
    int updated =
        settingsStore.update(
            ownerId,
            command.baseRevision(),
            command.enabled(),
            cleanProviderId,
            cleanModel,
            command.dimensions());
    if (updated == 0) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    statusRegistry.resetBackoff(ownerId);

    EmbeddingSettingsRecord current =
        settingsStore
            .find(ownerId)
            .orElseThrow(() -> new BusinessException(ErrorCode.REVISION_CONFLICT));
    EmbeddingSettingsView view = buildView(ownerId, current);
    settingsStore.recordOperation(ownerId, operationId, fingerprint, JsonUtils.toJson(view));
    if (command.enabled() && indexWakeup != null) {
      indexWakeup.requestWakeup();
    }
    return view;
  }

  /** 使用选定服务商与模型发起一次 {@code "ping"} 向量化连通测试，不落库且不回显密钥。 */
  public EmbeddingTestResult test(
      SessionReference session, String providerId, String modelName, Integer dimensions) {
    requireActiveSession(session);
    String ownerId = session.ownerId();
    String cleanProviderId = UuidStrings.require(StringUtils.trimToNull(providerId));
    ResolvedEmbeddingConfig config =
        configResolver.resolveProvider(ownerId, cleanProviderId, modelName, dimensions);
    long startedNanos = System.nanoTime();
    try {
      EmbeddingBatchResult result =
          embeddingClient.embed(config, PING_TEXT, EmbeddingTaskType.RETRIEVAL_QUERY, TEST_TIMEOUT);
      long latencyMs = Math.max(0L, (System.nanoTime() - startedNanos) / 1_000_000L);
      statusRegistry.recordSuccess(ownerId, config, result.dimensions());
      if (indexWakeup != null) {
        indexWakeup.requestWakeup();
      }
      return new EmbeddingTestResult(true, result.dimensions(), latencyMs, null);
    } catch (EmbeddingCallException failure) {
      long latencyMs = Math.max(0L, (System.nanoTime() - startedNanos) / 1_000_000L);
      return new EmbeddingTestResult(false, null, latencyMs, failure.errorCode());
    }
  }

  private void validateExistingActiveProvider(String ownerId, String providerId) {
    ModelProviderRecord provider =
        modelProfiles
            .provider(ownerId, providerId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (provider.archived()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private void requireActiveSession(SessionReference session) {
    if (session == null || !identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
  }

  private EmbeddingSettingsView buildView(String ownerId, EmbeddingSettingsRecord record) {
    ModelProviderRecord provider =
        StringUtils.isBlank(record.providerId())
            ? null
            : modelProfiles.provider(ownerId, record.providerId()).orElse(null);
    boolean providerAvailable =
        provider != null && !provider.archived() && provider.credential() != null;
    String providerName = providerAvailable ? provider.name() : null;
    String providerApiStyle = providerAvailable ? provider.apiStyle() : null;
    EmbeddingIndexStatus status = buildStatus(ownerId, record, providerAvailable);
    return EmbeddingSettingsView.builder()
        .enabled(record.enabled())
        .providerId(record.providerId())
        .providerName(providerName)
        .providerApiStyle(providerApiStyle)
        .providerAvailable(providerAvailable)
        .modelName(record.modelName())
        .dimensions(record.dimensions())
        .revision(record.revision())
        .status(status)
        .build();
  }

  private EmbeddingIndexStatus buildStatus(
      String ownerId, EmbeddingSettingsRecord record, boolean providerAvailable) {
    int totalMemories = progressReader == null ? 0 : progressReader.countTotalMemories(ownerId);
    int totalEpisodes = progressReader == null ? 0 : progressReader.countTotalEpisodes(ownerId);
    if (!record.enabled()) {
      return EmbeddingIndexStatus.builder()
          .state(STATE_DISABLED)
          .indexedMemories(0)
          .totalMemories(totalMemories)
          .indexedEpisodes(0)
          .totalEpisodes(totalEpisodes)
          .activeDimensions(null)
          .lastErrorCode(null)
          .build();
    }
    if (!providerAvailable || StringUtils.isBlank(record.modelName())) {
      return EmbeddingIndexStatus.builder()
          .state(STATE_PROVIDER_UNAVAILABLE)
          .indexedMemories(0)
          .totalMemories(totalMemories)
          .indexedEpisodes(0)
          .totalEpisodes(totalEpisodes)
          .activeDimensions(null)
          .lastErrorCode(null)
          .build();
    }
    Optional<ResolvedEmbeddingConfig> resolved = configResolver.resolveActive(ownerId);
    if (resolved.isEmpty()) {
      return EmbeddingIndexStatus.builder()
          .state(STATE_PROVIDER_UNAVAILABLE)
          .indexedMemories(0)
          .totalMemories(totalMemories)
          .indexedEpisodes(0)
          .totalEpisodes(totalEpisodes)
          .activeDimensions(null)
          .lastErrorCode(null)
          .build();
    }
    ResolvedEmbeddingConfig config = resolved.get();
    Integer activeDim = resolveActiveDimension(ownerId, config);
    int indexedMemories = 0;
    int indexedEpisodes = 0;
    if (activeDim != null && progressReader != null) {
      String fingerprint = config.fingerprintForDimension(activeDim);
      indexedMemories = progressReader.countIndexedMemories(ownerId, fingerprint);
      indexedEpisodes = progressReader.countIndexedEpisodes(ownerId, fingerprint);
    }
    String lastError = statusRegistry.lastErrorCode(ownerId);
    String state =
        classifyState(
            lastError, activeDim, indexedMemories, totalMemories, indexedEpisodes, totalEpisodes);
    return EmbeddingIndexStatus.builder()
        .state(state)
        .indexedMemories(indexedMemories)
        .totalMemories(totalMemories)
        .indexedEpisodes(indexedEpisodes)
        .totalEpisodes(totalEpisodes)
        .activeDimensions(activeDim)
        .lastErrorCode(lastError)
        .build();
  }

  private Integer resolveActiveDimension(String ownerId, ResolvedEmbeddingConfig config) {
    Optional<Integer> known = statusRegistry.activeDimension(ownerId, config);
    if (known.isPresent()) {
      return known.get();
    }
    if (progressReader == null) {
      return null;
    }
    Integer dbDim = progressReader.findLatestActiveDimension(ownerId, null);
    if (dbDim == null) {
      return null;
    }
    String candidateFp = config.fingerprintForDimension(dbDim);
    boolean matches =
        progressReader.countIndexedMemories(ownerId, candidateFp) > 0
            || progressReader.countIndexedEpisodes(ownerId, candidateFp) > 0;
    if (matches) {
      statusRegistry.recordSuccess(ownerId, config, dbDim);
      return dbDim;
    }
    return null;
  }

  private static String classifyState(
      String lastError,
      Integer activeDim,
      int indexedMemories,
      int totalMemories,
      int indexedEpisodes,
      int totalEpisodes) {
    if (lastError != null) {
      return STATE_ERROR;
    }
    boolean hasData = totalMemories > 0 || totalEpisodes > 0;
    if (activeDim == null && hasData) {
      return STATE_INDEXING;
    }
    if (indexedMemories < totalMemories || indexedEpisodes < totalEpisodes) {
      return STATE_INDEXING;
    }
    return STATE_READY;
  }
}
