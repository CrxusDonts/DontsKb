package com.donts.backend.agent.application.model;

import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.model.port.*;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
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
  private final ObjectProvider<ExecutionIdentity> identity;

  private void lockAndVerify(SessionReference session) {
    store.lock(session.ownerId());
    ExecutionIdentity executionIdentity = identity == null ? null : identity.getIfAvailable();
    if (executionIdentity == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    if (!executionIdentity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
  }

  @Transactional
  public ModelCatalogView listForSession(SessionReference session, String cursor, int limit) {
    lockAndVerify(session);
    return list(session.ownerId(), cursor, limit);
  }

  @Transactional
  public ModelProfileView createForSession(SessionReference session, ModelProfileCommand command) {
    lockAndVerify(session);
    return create(session.ownerId(), command);
  }

  @Transactional
  public ModelProfileView updateForSession(
      SessionReference session, String profileId, ModelProfileCommand command) {
    lockAndVerify(session);
    return update(session.ownerId(), profileId, command);
  }

  @Transactional
  public ModelCatalogHead selectDefaultForSession(
      SessionReference session, ModelDefaultCommand command) {
    lockAndVerify(session);
    return selectDefault(session.ownerId(), command);
  }

  @Transactional
  public ModelProfileView archiveForSession(
      SessionReference session, String profileId, ModelArchiveCommand command) {
    lockAndVerify(session);
    return archive(session.ownerId(), profileId, command);
  }

  @Transactional
  public ModelProfileView create(String owner, ModelProfileCommand command) {
    String operation = UuidStrings.require(command.operationId());
    String hash =
        ContentDigests.sha256(owner + ":" + operation + ":" + JsonUtils.toCanonicalJson(command));
    long catalogRevision = store.lock(owner);
    Optional<ModelProfileReceipt> previous = checkReplay(owner, operation, hash);
    if (previous.isPresent()) {
      return enrich(owner, previous.get().result());
    }
    ModelProfileValidator.validateCommand(command);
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
    boolean reasoningSummary =
        ModelProfileValidator.resolveCreateReasoningSummary(provider, command);
    ModelProfileValidator.ValidatedEffortOptions validatedEfforts =
        ModelProfileValidator.validateModelOptions(
            provider.apiStyle(),
            command.modelName().strip(),
            reasoningSummary,
            command.reasoningEffort(),
            command.supportedEfforts());
    String profileId = UUID.randomUUID().toString();
    String versionId = UUID.randomUUID().toString();
    long revision = store.nextConfigurationRevision(owner);
    ModelExecutionOptions options =
        ModelProfileValidator.buildExecutionOptions(command, validatedEfforts.defaultEffort());
    ModelConfiguration configuration =
        ModelConfiguration.builder()
            .id(versionId)
            .ownerId(owner)
            .revision(revision)
            .baseUrl(provider.baseUrl())
            .modelName(command.modelName().strip())
            .enabled(command.enabled())
            .reasoningSummary(reasoningSummary)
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
            .supportedEfforts(validatedEfforts.configuredEfforts())
            .supportsVision(command.supportsVision())
            .effectiveSupportedEfforts(validatedEfforts.resolved().efforts())
            .supportedEffortsSource(validatedEfforts.resolved().source())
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
      UuidStrings.require(cursor);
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
    List<ModelProfileView> rawPage =
        hasMore ? List.copyOf(fetched.subList(0, limit)) : List.copyOf(fetched);
    List<ModelProfileView> page = rawPage.stream().map(profile -> enrich(owner, profile)).toList();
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
    String operation = UuidStrings.require(command.operationId());
    UuidStrings.require(profileId);
    String fingerprint =
        ContentDigests.sha256(
            owner
                + ":update:"
                + profileId
                + ":"
                + operation
                + ":"
                + JsonUtils.toCanonicalJson(command));
    long catalogRevision = store.lock(owner);
    Optional<ModelProfileReceipt> replay = checkReplay(owner, operation, fingerprint);
    if (replay.isPresent()) {
      return enrich(owner, replay.get().result());
    }
    ModelProfileValidator.validateCommand(command);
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
    ModelProfileValidator.ValidatedEffortOptions validatedEfforts =
        ModelProfileValidator.validateProviderOptions(provider, command);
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
            .options(
                ModelProfileValidator.buildExecutionOptions(
                    command, validatedEfforts.defaultEffort()))
            .supportedEfforts(validatedEfforts.configuredEfforts())
            .supportsVision(command.supportsVision())
            .effectiveSupportedEfforts(validatedEfforts.resolved().efforts())
            .supportedEffortsSource(validatedEfforts.resolved().source())
            .build();
    store.save(owner, catalogRevision, result, configuration);
    store.record(owner, operation, new ModelProfileReceipt(fingerprint, result, null));
    return result;
  }

  /** 默认变更独立于配置保存，按目录修订并发控制。 */
  @Transactional
  public ModelCatalogHead selectDefault(String owner, ModelDefaultCommand command) {
    String operation = UuidStrings.require(command.operationId());
    String fingerprint =
        ContentDigests.sha256(
            owner + ":default:" + operation + ":" + JsonUtils.toCanonicalJson(command));
    long revision = store.lock(owner);
    Optional<ModelProfileReceipt> replay = checkReplay(owner, operation, fingerprint);
    if (replay.isPresent()) {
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
    String operation = UuidStrings.require(command.operationId());
    UuidStrings.require(id);
    String fingerprint =
        ContentDigests.sha256(
            owner + ":archive:" + id + ":" + operation + ":" + JsonUtils.toCanonicalJson(command));
    long revision = store.lock(owner);
    Optional<ModelProfileReceipt> replay = checkReplay(owner, operation, fingerprint);
    if (replay.isPresent()) {
      return enrich(owner, replay.get().result());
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
    ModelProfileView archived =
        profile.toBuilder().archived(true).revision(profile.revision() + 1).build();
    ModelProfileView result = enrich(owner, archived);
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
    return Optional.of(enrich(owner, profile));
  }

  /** 只读查询账号当前可用默认模型配置；未配置、已归档或已禁用时安全返回空，供快照计量等只读路径使用。 */
  @Transactional(readOnly = true)
  public Optional<ModelProfileView> findDefaultProfile(String owner) {
    if (owner == null) {
      return Optional.empty();
    }
    ModelCatalogHead head = store.head(owner);
    if (head == null || head.profileId() == null) {
      return Optional.empty();
    }
    return store
        .find(owner, head.profileId())
        .filter(profile -> !profile.archived() && profile.enabled())
        .map(profile -> enrich(owner, profile));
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

  /** 返回已校验个人模型的请求选项（自动 {@code model_default} 按模型目录动态解析上限）。 */
  public ModelExecutionOptions optionsForDispatch(String owner, ModelSelection selection) {
    ModelProfileView profile =
        store
            .find(owner, selection.profileId())
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    return ModelOutputLimitPolicy.resolveEffectiveOptions(profile.modelName(), profile.options());
  }

  /** 图片支持必须来自配置声明；空值表示未知。 */
  public Boolean supportsVision(String owner, ModelSelection selection) {
    return store
        .find(owner, selection.profileId())
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND))
        .supportsVision();
  }

  /** 只读查询个人模型配置快照，供上下文窗口与思考强度策略读取模型名称、选项及生效档位。 */
  public Optional<ModelProfileView> findProfile(String owner, ModelSelection selection) {
    if (selection == null || selection.profileId() == null) {
      return Optional.empty();
    }
    return store.find(owner, selection.profileId()).map(profile -> enrich(owner, profile));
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

  private Optional<ModelProfileReceipt> checkReplay(
      String owner, String operation, String requestHash) {
    if (store.providerOperationHash(owner, operation).isPresent()) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    Optional<ModelProfileReceipt> replay = store.operation(owner, operation);
    if (replay.isPresent() && !replay.get().requestHash().equals(requestHash)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return replay;
  }

  private ModelProfileView enrich(String owner, ModelProfileView profile) {
    if (profile == null) {
      return null;
    }
    String apiStyle = resolveApiStyle(owner, profile);
    ModelReasoningEffortPolicy.ResolvedEfforts resolved =
        ModelReasoningEffortPolicy.resolve(
            apiStyle, profile.modelName(), profile.supportedEfforts());
    ModelExecutionOptions effectiveOptions =
        ModelOutputLimitPolicy.resolveEffectiveOptions(profile.modelName(), profile.options());
    return profile.toBuilder()
        .options(effectiveOptions)
        .effectiveSupportedEfforts(resolved.efforts())
        .supportedEffortsSource(resolved.source())
        .build();
  }

  private String resolveApiStyle(String owner, ModelProfileView profile) {
    if (profile.id() != null) {
      Optional<String> style = store.apiStyle(owner, profile.id());
      if (style != null && style.isPresent()) {
        return style.get();
      }
    }
    if (profile.configurationVersionId() != null) {
      Optional<ModelConfiguration> config =
          store.configuration(owner, profile.configurationVersionId());
      if (config != null && config.isPresent()) {
        return config.get().apiStyle();
      }
    }
    if (profile.providerId() != null) {
      Optional<ModelProviderRecord> provider = store.provider(owner, profile.providerId());
      if (provider != null && provider.isPresent()) {
        return provider.get().apiStyle();
      }
    }
    return null;
  }

  private ModelProviderRecord requireProvider(String owner, String id) {
    UuidStrings.require(id);
    ModelProviderRecord provider =
        store.provider(owner, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (provider.archived()) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return provider;
  }
}
