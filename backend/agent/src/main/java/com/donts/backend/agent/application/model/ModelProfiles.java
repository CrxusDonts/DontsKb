package com.donts.backend.agent.application.model;

import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.model.port.*;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** 命名模型版本的账号内事务。 */
@Component
@RequiredArgsConstructor
public class ModelProfiles {
  /** 个人模型来源。 */
  private static final String PERSONAL = "personal";

  /** store 的可信配置或持久化入口。 */
  private final ModelProfileStore store;

  /** credentials 的可信配置或持久化入口。 */
  private final ModelCredentials credentials;

  /** defaults 的可信配置或持久化入口。 */
  private final ModelDefaults defaults;

  /** 设备撤销校验入口。 */
  private com.donts.backend.identity.api.ExecutionIdentity identity;

  @org.springframework.beans.factory.annotation.Autowired
  public void setExecutionIdentity(com.donts.backend.identity.api.ExecutionIdentity value) {
    this.identity = value;
  }

  private void lockAndVerify(
      com.donts.backend.identity.api.ExecutionIdentity.SessionReference session) {
    store.lock(session.ownerId());
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
  }

  @Transactional
  public ModelCatalogView listForSession(
      com.donts.backend.identity.api.ExecutionIdentity.SessionReference session,
      String cursor,
      int limit) {
    lockAndVerify(session);
    return list(session.ownerId(), cursor, limit);
  }

  @Transactional
  public ModelProfileView createForSession(
      com.donts.backend.identity.api.ExecutionIdentity.SessionReference session,
      ModelProfileCommand command) {
    lockAndVerify(session);
    return create(session.ownerId(), command);
  }

  @Transactional
  public ModelProfileView updateForSession(
      com.donts.backend.identity.api.ExecutionIdentity.SessionReference session,
      String profileId,
      ModelProfileCommand command) {
    lockAndVerify(session);
    return update(session.ownerId(), profileId, command);
  }

  @Transactional
  public ModelCatalogHead selectDefaultForSession(
      com.donts.backend.identity.api.ExecutionIdentity.SessionReference session,
      ModelDefaultCommand command) {
    lockAndVerify(session);
    return selectDefault(session.ownerId(), command);
  }

  @Transactional
  public ModelProfileView archiveForSession(
      com.donts.backend.identity.api.ExecutionIdentity.SessionReference session,
      String profileId,
      ModelArchiveCommand command) {
    lockAndVerify(session);
    return archive(session.ownerId(), profileId, command);
  }

  @Transactional
  public ModelProfileView create(String owner, ModelProfileCommand command) {
    String operation;
    try {
      operation = UUID.fromString(command.operationId()).toString();
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String hash = hash(owner + ":" + operation + ":" + JsonUtils.toCanonicalJson(command));
    long catalogRevision = store.lock(owner);
    if (store.providerOperationHash(owner, operation).isPresent()) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    Optional<ModelProfileReceipt> previous = store.operation(owner, operation);
    if (previous.isPresent()) {
      if (!previous.get().requestHash().equals(hash)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return previous.get().result();
    }
    validate(command);
    if (command.baseRevision() != 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (store.activeCount(owner) >= 50) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    if (!credentials.available()) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    ModelProviderRecord provider = requireProvider(owner, command.providerId());
    validateProviderOptions(provider, command);
    String profileId = UUID.randomUUID().toString();
    String versionId = UUID.randomUUID().toString();
    long revision = store.nextConfigurationRevision(owner);
    ModelExecutionOptions options = options(command, null);
    ModelConfiguration configuration =
        ModelConfiguration.builder()
            .id(versionId)
            .ownerId(owner)
            .revision(revision)
            .baseUrl(provider.baseUrl())
            .modelName(command.modelName().strip())
            .enabled(command.enabled())
            .reasoningSummary(Boolean.TRUE.equals(command.reasoningSummary()))
            .providerVersionId(provider.currentVersionId())
            .apiStyle(provider.apiStyle())
            .useProxy(provider.useProxy())
            .build();
    ModelProfileView profile =
        ModelProfileView.builder()
            .id(profileId)
            .revision(1)
            .configurationVersionId(versionId)
            .name(command.name().strip())
            .providerId(provider.id())
            .modelName(configuration.modelName())
            .enabled(configuration.enabled())
            .archived(false)
            .reasoningSummary(configuration.reasoningSummary())
            .options(options)
            .supportedEfforts(command.supportedEfforts())
            .supportsVision(command.supportsVision())
            .build();
    store.save(owner, catalogRevision, profile, configuration);
    store.record(owner, operation, new ModelProfileReceipt(hash, profile, null));
    return profile;
  }

  /** 返回账号目录的一页；游标绑定 owner 和目录修订。 */
  @Transactional
  public ModelCatalogView list(String owner, String cursor, int limit) {
    if (limit < 1 || limit > 50) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    long revision = store.lock(owner);
    String after = null;
    if (cursor != null) {
      try {
        UUID.fromString(cursor);
      } catch (RuntimeException invalid) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      ModelCatalogCursor position =
          store
              .cursor(owner, cursor)
              .orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
      if (position.revision() != revision) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
      after = position.afterProfileId();
    }
    ModelCatalogHead head = store.head(owner);
    List<ModelProfileView> fetched = store.list(owner, after, limit + 1);
    boolean hasMore = fetched.size() > limit;
    List<ModelProfileView> page =
        hasMore ? List.copyOf(fetched.subList(0, limit)) : List.copyOf(fetched);
    String next = null;
    if (hasMore) {
      next = UUID.randomUUID().toString();
      store.insertCursor(owner, next, revision, page.getLast().id());
    }
    return ModelCatalogView.builder()
        .revision(revision)
        .defaultSource(head.source())
        .defaultProfileId(head.profileId())
        .items(page)
        .nextCursor(next)
        .build();
  }

  /** 更新单个命名配置；空密钥只能保留该配置自身凭据。 */
  @Transactional
  public ModelProfileView update(String owner, String profileId, ModelProfileCommand command) {
    String operation;
    try {
      operation = UUID.fromString(command.operationId()).toString();
      UUID.fromString(profileId);
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String fingerprint =
        hash(
            owner
                + ":update:"
                + profileId
                + ":"
                + operation
                + ":"
                + JsonUtils.toCanonicalJson(command));
    long catalogRevision = store.lock(owner);
    if (store.providerOperationHash(owner, operation).isPresent()) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    Optional<ModelProfileReceipt> replay = store.operation(owner, operation);
    if (replay.isPresent()) {
      if (!replay.get().requestHash().equals(fingerprint)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return replay.get().result();
    }
    validate(command);
    ModelProfileView previous =
        store.find(owner, profileId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (previous.archived() || command.baseRevision() != previous.revision()) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    if (!credentials.available()) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    if (!Objects.equals(command.providerId(), previous.providerId())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ModelProviderRecord provider = requireProvider(owner, previous.providerId());
    validateProviderOptions(provider, command);
    String versionId = UUID.randomUUID().toString();
    ModelConfiguration configuration =
        ModelConfiguration.builder()
            .id(versionId)
            .ownerId(owner)
            .revision(store.nextConfigurationRevision(owner))
            .baseUrl(provider.baseUrl())
            .modelName(command.modelName().strip())
            .enabled(command.enabled())
            .reasoningSummary(Boolean.TRUE.equals(command.reasoningSummary()))
            .providerVersionId(provider.currentVersionId())
            .apiStyle(provider.apiStyle())
            .useProxy(provider.useProxy())
            .build();
    ModelProfileView result =
        ModelProfileView.builder()
            .id(profileId)
            .revision(previous.revision() + 1)
            .configurationVersionId(versionId)
            .name(command.name().strip())
            .providerId(provider.id())
            .modelName(configuration.modelName())
            .enabled(configuration.enabled())
            .archived(false)
            .reasoningSummary(configuration.reasoningSummary())
            .options(options(command, previous.options()))
            .supportedEfforts(command.supportedEfforts())
            .supportsVision(command.supportsVision())
            .build();
    store.save(owner, catalogRevision, result, configuration);
    store.record(owner, operation, new ModelProfileReceipt(fingerprint, result, null));
    return result;
  }

  /** 默认变更独立于配置保存，按目录修订并发控制。 */
  @Transactional
  public ModelCatalogHead selectDefault(String owner, ModelDefaultCommand command) {
    String operation = operationId(command.operationId());
    String fingerprint =
        hash(owner + ":default:" + operation + ":" + JsonUtils.toCanonicalJson(command));
    long revision = store.lock(owner);
    if (store.providerOperationHash(owner, operation).isPresent()) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    Optional<ModelProfileReceipt> replay = store.operation(owner, operation);
    if (replay.isPresent()) {
      if (!replay.get().requestHash().equals(fingerprint)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return replay.get().defaultResult();
    }
    if (command.catalogRevision() == null || command.catalogRevision() != revision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    validateSelection(owner, revision, command.selection());
    store.selectDefault(owner, command.selection(), revision);
    ModelCatalogHead result =
        new ModelCatalogHead(command.selection().source(), command.selection().profileId());
    store.record(owner, operation, new ModelProfileReceipt(fingerprint, null, result));
    return result;
  }

  /** 归档默认项时必须同事务选择已确认的可用替代项。 */
  @Transactional
  public ModelProfileView archive(String owner, String id, ModelArchiveCommand command) {
    String operation = operationId(command.operationId());
    operationId(id);
    String fingerprint =
        hash(owner + ":archive:" + id + ":" + operation + ":" + JsonUtils.toCanonicalJson(command));
    long revision = store.lock(owner);
    if (store.providerOperationHash(owner, operation).isPresent()) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    Optional<ModelProfileReceipt> replay = store.operation(owner, operation);
    if (replay.isPresent()) {
      if (!replay.get().requestHash().equals(fingerprint)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return replay.get().result();
    }
    if (command.catalogRevision() == null || command.catalogRevision() != revision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    ModelProfileView profile =
        store.find(owner, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (command.baseRevision() == null
        || command.baseRevision() != profile.revision()
        || profile.archived()) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    ModelCatalogHead head = store.head(owner);
    boolean isDefault = PERSONAL.equals(head.source()) && id.equals(head.profileId());
    if (isDefault) {
      validateSelection(owner, revision, command.replacement());
      if (id.equals(command.replacement().profileId())) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    } else if (command.replacement() != null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    store.archive(owner, profile, revision, command.replacement());
    ModelProfileView result =
        profile.toBuilder().archived(true).revision(profile.revision() + 1).build();
    store.record(owner, operation, new ModelProfileReceipt(fingerprint, result, null));
    return result;
  }

  /** 在目录锁内取得可初始化新会话的默认选择。 */
  @Transactional
  public Optional<ModelSelection> defaultSelection(String owner) {
    long revision = store.lock(owner);
    return defaultProfile(owner)
        .map(
            profile ->
                new ModelSelection(
                    PERSONAL,
                    profile.id(),
                    profile.configurationVersionId(),
                    profile.revision(),
                    revision));
  }

  /** 读取同一目录快照的活动默认模型；独立请求无需初始化目录行或锁定写入。 */
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public Optional<ModelProfileView> defaultProfile(String owner) {
    ModelCatalogHead head = store.head(owner);
    if (head.profileId() == null) {
      return Optional.empty();
    }
    ModelProfileView profile =
        store
            .find(owner, head.profileId())
            .orElseThrow(() -> new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE));
    if (profile.archived() || !profile.enabled()) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    return Optional.of(profile);
  }

  /** 受理时重新校验目录与确认过的不可变版本。 */
  @Transactional
  public ModelView resolveForAdmission(String owner, ModelSelection selection) {
    long revision = store.lock(owner);
    validateSelection(owner, revision, selection);
    return selectedModel(owner, selection);
  }

  /** 既有会话只复验其选定版本，不受其他目录变更影响。 */
  @Transactional
  public ModelView resolveForDispatch(String owner, ModelSelection selection) {
    store.lock(owner);
    validateSelectedModel(owner, selection);
    return selectedModel(owner, selection);
  }

  /** 返回已校验个人模型的请求选项。 */
  public ModelExecutionOptions optionsForDispatch(String owner, ModelSelection selection) {
    return store
        .find(owner, selection.profileId())
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND))
        .options();
  }

  /** 图片支持必须来自配置声明；空值表示未知。 */
  public Boolean supportsVision(String owner, ModelSelection selection) {
    return store
        .find(owner, selection.profileId())
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND))
        .supportsVision();
  }

  private ModelView selectedModel(String owner, ModelSelection selection) {
    ModelProfileView profile =
        store
            .find(owner, selection.profileId())
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    return new ModelView(
        profile.id(),
        profile.name(),
        profile.configurationVersionId(),
        true,
        store
            .configuration(owner, profile.configurationVersionId())
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND))
            .apiStyle());
  }

  private void validateSelection(String owner, long catalogRevision, ModelSelection selection) {
    if (selection == null || selection.catalogRevision() != catalogRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    validateSelectedModel(owner, selection);
  }

  private void validateSelectedModel(String owner, ModelSelection selection) {
    if (selection == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ModelProfileView profile =
        store
            .find(owner, selection.profileId())
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (profile.archived() || !profile.enabled()) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    if (profile.revision() != selection.expectedRevision()
        || !profile.configurationVersionId().equals(selection.expectedModelVersion())) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  private static String operationId(String value) {
    try {
      return UUID.fromString(value).toString();
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private ModelExecutionOptions options(
      ModelProfileCommand command, ModelExecutionOptions previous) {
    ModelExecutionOptions defaults = ModelExecutionOptions.defaults();
    Integer requested = command.maxOutputTokens();
    int output = requested == null ? defaults.maxOutputTokens() : requested;
    String source = requested == null ? defaults.outputCapSource() : "explicit";
    if (previous != null
        && "legacy".equals(previous.outputCapSource())
        && requested != null
        && requested == previous.maxOutputTokens()) {
      source = "legacy";
    }
    int timeout =
        command.requestTimeoutSeconds() == null
            ? defaults.requestTimeoutSeconds()
            : command.requestTimeoutSeconds();
    try {
      return new ModelExecutionOptions(command.reasoningEffort(), output, timeout, source);
    } catch (IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private void validate(ModelProfileCommand command) {
    validateIdentity(command);
    validateReasoningEffort(command);
  }

  private void validateIdentity(ModelProfileCommand command) {
    if (command.baseRevision() == null
        || command.baseRevision() < 0
        || command.name() == null
        || command.name().isBlank()
        || command.name().codePointCount(0, command.name().length()) > 80
        || command.modelName() == null
        || command.modelName().isBlank()
        || command.modelName().length() > 200
        || command.enabled() == null
        || command.name().codePoints().anyMatch(Character::isISOControl)
        || command.modelName().codePoints().anyMatch(Character::isISOControl)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private void validateProviderOptions(ModelProviderRecord provider, ModelProfileCommand command) {
    if ("gemini".equals(provider.apiStyle())
        && (!validGeminiModelName(command.modelName())
            || Boolean.TRUE.equals(command.reasoningSummary())
            || command.reasoningEffort() != null
            || command.supportedEfforts() != null && !command.supportedEfforts().isEmpty())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  static boolean validGeminiModelName(String name) {
    return name != null && name.matches("[A-Za-z0-9_-][A-Za-z0-9._-]*") && !name.contains("..");
  }

  private ModelProviderRecord requireProvider(String owner, String id) {
    operationId(id);
    ModelProviderRecord provider =
        store.provider(owner, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (provider.archived()) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return provider;
  }

  private void validateReasoningEffort(ModelProfileCommand command) {
    if (command.reasoningEffort() != null
        && (command.supportedEfforts() == null
            || !command.supportedEfforts().contains(command.reasoningEffort()))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static String hash(String input) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }
}
