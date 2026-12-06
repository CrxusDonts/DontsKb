package com.donts.backend.agent.application.model;

import com.donts.backend.agent.application.embedding.port.EmbeddingSettingsStore;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.model.port.*;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.common.net.OutboundProxyConfig;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.net.URI;
import java.util.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class ModelProviders {
  /** Gemini 原生协议。 */
  private static final String GEMINI = "gemini";

  /** 模型目录存储。 */
  private final ModelProfileStore store;

  /** 模型凭据加密。 */
  private final ModelCredentials credentials;

  /** 端点校验配置。 */
  private final ModelDefaults defaults;

  /** 当前会话状态。 */
  private final ExecutionIdentity identity;

  /** 可选语义检索配置存储，用于在归档前拦截启用中的引用。 */
  private final EmbeddingSettingsStore embeddingSettingsStore;

  /** Spring 容器自动装配构造器。 */
  @Autowired
  public ModelProviders(
      ModelProfileStore store,
      ModelCredentials credentials,
      ModelDefaults defaults,
      ExecutionIdentity identity,
      ObjectProvider<EmbeddingSettingsStore> embeddingSettingsProvider) {
    this(
        store,
        credentials,
        defaults,
        identity,
        embeddingSettingsProvider == null ? null : embeddingSettingsProvider.getIfAvailable());
  }

  /** 既有四参数兼容构造器。 */
  public ModelProviders(
      ModelProfileStore store,
      ModelCredentials credentials,
      ModelDefaults defaults,
      ExecutionIdentity identity) {
    this(store, credentials, defaults, identity, (EmbeddingSettingsStore) null);
  }

  /** 显式依赖构造器，便于单元测试验证向量引用保护。 */
  public ModelProviders(
      ModelProfileStore store,
      ModelCredentials credentials,
      ModelDefaults defaults,
      ExecutionIdentity identity,
      EmbeddingSettingsStore embeddingSettingsStore) {
    this.store = store;
    this.credentials = credentials;
    this.defaults = defaults;
    this.identity = identity;
    this.embeddingSettingsStore = embeddingSettingsStore;
  }

  private long lock(ExecutionIdentity.SessionReference session) {
    long revision = store.lock(session.ownerId());
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    return revision;
  }

  @Transactional
  public ModelProviderList list(ExecutionIdentity.SessionReference session) {
    long revision = lock(session);
    return new ModelProviderList(
        revision,
        store.providers(session.ownerId()).stream().map(ModelProviderRecord::view).toList());
  }

  @Transactional
  public ModelProviderView create(
      ExecutionIdentity.SessionReference session, ModelProviderCommand command) {
    long catalogRevision = lock(session);
    String owner = session.ownerId();
    String operation = id(command.operationId());
    String hash = ContentDigests.sha256(owner + ":create:" + JsonUtils.toCanonicalJson(command));
    ModelProviderView replay = replay(owner, operation, hash);
    if (replay != null) {
      return replay;
    }
    validate(command);
    if (command.baseRevision() != null && command.baseRevision() != 0 || command.apiKey() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (!credentials.available()) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    String providerId = UUID.randomUUID().toString();
    String providerVersionId = UUID.randomUUID().toString();
    ModelProviderRecord provider =
        ModelProviderRecord.builder()
            .id(providerId)
            .ownerId(owner)
            .name(command.name().strip())
            .apiStyle(command.apiStyle())
            .baseUrl(normalize(command.baseUrl()))
            .credential(credentials.encrypt(owner, providerVersionId, command.apiKey()))
            .credentialBinding(providerVersionId)
            .currentVersionId(providerVersionId)
            .revision(1)
            .useProxy(command.useProxy())
            .build();
    store.insertProvider(provider);
    store.advance(owner, catalogRevision);
    store.recordProviderOperation(owner, operation, hash, provider.view());
    return provider.view();
  }

  @Transactional
  public ModelProviderView update(
      ExecutionIdentity.SessionReference session, String providerId, ModelProviderCommand command) {
    long catalogRevision = lock(session);
    String owner = session.ownerId();
    id(providerId);
    String operation = id(command.operationId());
    String hash =
        ContentDigests.sha256(
            owner + ":update:" + providerId + ":" + JsonUtils.toCanonicalJson(command));
    ModelProviderView replay = replay(owner, operation, hash);
    if (replay != null) {
      return replay;
    }
    validate(command);
    ModelProviderRecord previous = provider(owner, providerId);
    if (command.baseRevision() == null || command.baseRevision() != previous.revision()) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    boolean changedEndpoint =
        !previous.baseUrl().equals(normalize(command.baseUrl()))
            || !previous.apiStyle().equals(command.apiStyle());
    if (!changedEndpoint && command.apiKey() == null && previous.useProxy() == command.useProxy()) {
      ModelProviderRecord renamed =
          ModelProviderRecord.builder()
              .id(previous.id())
              .ownerId(owner)
              .name(command.name().strip())
              .apiStyle(previous.apiStyle())
              .baseUrl(previous.baseUrl())
              .credential(previous.credential())
              .credentialBinding(previous.credentialBinding())
              .currentVersionId(previous.currentVersionId())
              .revision(previous.revision() + 1)
              .useProxy(previous.useProxy())
              .build();
      store.updateProviderHead(renamed);
      store.advance(owner, catalogRevision);
      store.recordProviderOperation(owner, operation, hash, renamed.view());
      return renamed.view();
    }

    if (!credentials.available()) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    if (changedEndpoint && command.apiKey() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String key =
        command.apiKey() == null
            ? credentials.decrypt(owner, previous.credentialBinding(), previous.credential())
            : command.apiKey();
    String providerVersionId = UUID.randomUUID().toString();
    ModelProviderRecord result =
        ModelProviderRecord.builder()
            .id(providerId)
            .ownerId(owner)
            .name(command.name().strip())
            .apiStyle(command.apiStyle())
            .baseUrl(normalize(command.baseUrl()))
            .credential(credentials.encrypt(owner, providerVersionId, key))
            .credentialBinding(providerVersionId)
            .currentVersionId(providerVersionId)
            .revision(previous.revision() + 1)
            .useProxy(command.useProxy())
            .build();
    List<ModelProfileView> profiles = store.providerProfiles(owner, providerId);
    for (ModelProfileView profile : profiles) {
      if (GEMINI.equals(result.apiStyle())) {
        ModelProfileValidator.validateModelOptions(
            GEMINI,
            profile.modelName(),
            profile.reasoningSummary(),
            profile.options() == null ? null : profile.options().reasoningEffort(),
            profile.supportedEfforts());
      }
    }
    store.updateProvider(result);
    for (ModelProfileView profile : profiles) {
      ModelConfiguration old =
          store
              .configuration(owner, profile.configurationVersionId())
              .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
      String version = UUID.randomUUID().toString();
      ModelConfiguration updated =
          old.toBuilder()
              .id(version)
              .revision(store.nextConfigurationRevision(owner))
              .baseUrl(result.baseUrl())
              .apiStyle(result.apiStyle())
              .useProxy(result.useProxy())
              .providerVersionId(providerVersionId)
              .credential(null)
              .credentialBinding(providerVersionId)
              .build();
      ModelProfileView updatedProfile =
          profile.toBuilder()
              .revision(profile.revision() + 1)
              .configurationVersionId(version)
              .build();
      store.save(owner, catalogRevision++, updatedProfile, updated);
    }
    if (profiles.isEmpty()) {
      store.advance(owner, catalogRevision);
    }
    store.recordProviderOperation(owner, operation, hash, result.view());
    return result.view();
  }

  @Transactional
  public ModelProviderView archive(
      ExecutionIdentity.SessionReference session, String providerId, ModelArchiveCommand command) {
    long catalogRevision = lock(session);
    String owner = session.ownerId();
    id(providerId);
    String operation = id(command.operationId());
    String hash =
        ContentDigests.sha256(
            owner + ":archive:" + providerId + ":" + JsonUtils.toCanonicalJson(command));
    ModelProviderView replay = replay(owner, operation, hash);
    if (replay != null) {
      return replay;
    }
    ModelProviderRecord previous = provider(owner, providerId);
    if (command.baseRevision() == null
        || command.baseRevision() != previous.revision()
        || command.catalogRevision() == null
        || command.catalogRevision() != catalogRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    if (command.replacement() != null
        || !store.providerProfiles(owner, providerId).isEmpty()
        || (embeddingSettingsStore != null
            && embeddingSettingsStore.isProviderInUse(owner, providerId))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ModelProviderRecord result =
        ModelProviderRecord.builder()
            .id(previous.id())
            .ownerId(owner)
            .name(previous.name())
            .apiStyle(previous.apiStyle())
            .baseUrl(previous.baseUrl())
            .credential(previous.credential())
            .credentialBinding(previous.credentialBinding())
            .currentVersionId(previous.currentVersionId())
            .revision(previous.revision() + 1)
            .useProxy(previous.useProxy())
            .archived(true)
            .build();
    store.updateProvider(result);
    store.advance(owner, catalogRevision);
    store.recordProviderOperation(owner, operation, hash, result.view());
    return result.view();
  }

  private ModelProviderRecord provider(String owner, String id) {
    ModelProviderRecord value =
        store.provider(owner, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (value.archived()) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return value;
  }

  private ModelProviderView replay(String owner, String operation, String hash) {
    if (store.operation(owner, operation).isPresent()) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    Optional<String> previous = store.providerOperationHash(owner, operation);
    if (previous.isEmpty()) {
      return null;
    }
    if (!previous.get().equals(hash)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return store
        .providerOperationReceipt(owner, operation)
        .orElseThrow(() -> new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE));
  }

  private void validate(ModelProviderCommand c) {
    validateNameAndStyle(c);
    validateEndpointAndKey(c);
  }

  private void validateNameAndStyle(ModelProviderCommand c) {
    if (c.name() == null
        || c.name().isBlank()
        || c.name().codePointCount(0, c.name().length()) > 80
        || c.name().codePoints().anyMatch(Character::isISOControl)
        || c.apiStyle() == null
        || !Set.of("responses", GEMINI).contains(c.apiStyle())
        || c.useProxy() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private void validateEndpointAndKey(ModelProviderCommand c) {
    if (c.baseUrl() == null || c.baseUrl().length() > 2048) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (c.apiKey() != null
        && (c.apiKey().isBlank()
            || c.apiKey().length() > 4096
            || c.apiKey()
                .codePoints()
                .anyMatch(x -> Character.isWhitespace(x) || Character.isISOControl(x)))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    validateUri(c);
  }

  private void validateUri(ModelProviderCommand c) {
    try {
      URI uri = URI.create(c.baseUrl());
      String path = uri.getPath().replaceAll("/+$", "");
      if (GEMINI.equals(c.apiStyle())
          && (path.endsWith("/v1")
              || path.endsWith("/v1beta")
              || path.endsWith("/v1beta/models"))) {
        throw new IllegalArgumentException();
      }
      boolean local =
          defaults.allowsLoopbackHttp()
              && "http".equals(uri.getScheme())
              && Set.of("127.0.0.1", "localhost", "[::1]").contains(uri.getHost());
      if (!("https".equals(uri.getScheme()) || local)
          || uri.getHost() == null
          || uri.getRawUserInfo() != null
          || uri.getRawQuery() != null
          || uri.getRawFragment() != null
          || uri.getPort() > 65535
          || uri.getPath().replaceAll("/+$", "").endsWith("/responses")) {
        throw new IllegalArgumentException();
      }
      if (Boolean.TRUE.equals(c.useProxy()) && !supportsOutboundProxy(c.apiStyle(), uri)) {
        throw new IllegalArgumentException();
      }
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  /** 仅允许 Gemini 原生服务商与官方 OpenAI（{@code api.openai.com}）启用账号出站代理。 */
  private static boolean supportsOutboundProxy(String apiStyle, URI uri) {
    return GEMINI.equals(apiStyle)
        || ("responses".equals(apiStyle) && OutboundProxyConfig.isOfficialOpenAiUri(uri));
  }

  private static String normalize(String value) {
    return value.strip().replaceAll("/+$", "");
  }

  private static String id(String value) {
    return UuidStrings.require(value);
  }
}
