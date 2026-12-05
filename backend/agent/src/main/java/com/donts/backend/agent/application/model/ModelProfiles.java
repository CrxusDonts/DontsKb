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
      return enrich(owner, previous.get().result());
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
    boolean reasoningSummary = resolveCreateReasoningSummary(provider, command);
    ValidatedEffortOptions validatedEfforts =
        validateModelOptions(
            provider.apiStyle(),
            command.modelName().strip(),
            reasoningSummary,
            command.reasoningEffort(),
            command.supportedEfforts());
    String profileId = UUID.randomUUID().toString();
    String versionId = UUID.randomUUID().toString();
    long revision = store.nextConfigurationRevision(owner);
    ModelExecutionOptions options = options(command, validatedEfforts.defaultEffort());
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
      return enrich(owner, replay.get().result());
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
    ValidatedEffortOptions validatedEfforts = validateProviderOptions(provider, command);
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
            .options(options(command, validatedEfforts.defaultEffort()))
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
    ModelProfileView result =
        enrich(owner, profile.toBuilder().archived(true).revision(profile.revision() + 1).build());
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

  private static String operationId(String value) {
    return UuidStrings.require(value);
  }

  private ModelExecutionOptions options(ModelProfileCommand command, String normalizedEffort) {
    ModelExecutionOptions defaults = ModelExecutionOptions.defaults();
    Integer requested = command.maxOutputTokens();
    int output = requested == null ? defaults.maxOutputTokens() : requested;
    String source = requested == null ? defaults.outputCapSource() : "explicit";
    int timeout =
        command.requestTimeoutSeconds() == null
            ? defaults.requestTimeoutSeconds()
            : command.requestTimeoutSeconds();
    try {
      return new ModelExecutionOptions(
          normalizedEffort, output, timeout, source, command.contextWindowTokens());
    } catch (IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private void validate(ModelProfileCommand command) {
    validateIdentity(command);
    validateEffortSyntax(command);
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

  private void validateEffortSyntax(ModelProfileCommand command) {
    if (command.reasoningEffort() != null
        && !ModelReasoningEffortPolicy.isCanonicalEffort(command.reasoningEffort())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (command.supportedEfforts() != null) {
      for (String effort : command.supportedEfforts()) {
        if (!ModelReasoningEffortPolicy.isCanonicalEffort(effort)) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
      }
    }
  }

  private static boolean resolveCreateReasoningSummary(
      ModelProviderRecord provider, ModelProfileCommand command) {
    if (command.reasoningSummary() != null) {
      return command.reasoningSummary();
    }
    if (!ModelReasoningEffortPolicy.API_STYLE_GEMINI.equals(provider.apiStyle())) {
      return false;
    }
    String modelName = command.modelName().strip();
    return ModelReasoningEffortPolicy.geminiThinkingMode(modelName)
        != ModelReasoningEffortPolicy.GeminiThinkingMode.UNSUPPORTED;
  }

  private ValidatedEffortOptions validateProviderOptions(
      ModelProviderRecord provider, ModelProfileCommand command) {
    return validateModelOptions(
        provider.apiStyle(),
        command.modelName().strip(),
        Boolean.TRUE.equals(command.reasoningSummary()),
        command.reasoningEffort(),
        command.supportedEfforts());
  }

  /**
   * 校验模型名、推理摘要开关、显式支持档位与默认思考强度是否与目标协议及模型族能力兼容。
   *
   * @param apiStyle 服务商协议风格（responses | gemini）
   * @param modelName 已去除首尾空白的模型名称
   * @param reasoningSummary 是否开启推理摘要
   * @param rawReasoningEffort 可选默认思考强度
   * @param rawSupportedEfforts 可选用户显式声明的支持档位集合
   * @return 规范化后的配置档位、默认思考强度与三级解析结果
   */
  static ValidatedEffortOptions validateModelOptions(
      String apiStyle,
      String modelName,
      boolean reasoningSummary,
      String rawReasoningEffort,
      Collection<String> rawSupportedEfforts) {
    boolean isGemini = ModelReasoningEffortPolicy.API_STYLE_GEMINI.equals(apiStyle);
    if (isGemini && !validGeminiModelName(modelName)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ModelReasoningEffortPolicy.GeminiThinkingMode geminiMode =
        ModelReasoningEffortPolicy.geminiThinkingMode(modelName);
    if (isGemini
        && reasoningSummary
        && geminiMode == ModelReasoningEffortPolicy.GeminiThinkingMode.UNSUPPORTED) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Set<String> configuredEfforts = new LinkedHashSet<>();
    if (rawSupportedEfforts != null && !rawSupportedEfforts.isEmpty()) {
      for (String effort : rawSupportedEfforts) {
        if (!ModelReasoningEffortPolicy.isAllowedEffort(apiStyle, modelName, effort)) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        configuredEfforts.add(ModelReasoningEffortPolicy.normalizeEffort(effort));
      }
    }
    ModelReasoningEffortPolicy.ResolvedEfforts resolved =
        ModelReasoningEffortPolicy.resolve(apiStyle, modelName, configuredEfforts);
    String defaultEffort = null;
    if (rawReasoningEffort != null) {
      defaultEffort = ModelReasoningEffortPolicy.normalizeEffort(rawReasoningEffort);
      if (defaultEffort.isEmpty() || !resolved.efforts().contains(defaultEffort)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return new ValidatedEffortOptions(Set.copyOf(configuredEfforts), defaultEffort, resolved);
  }

  private ModelProfileView enrich(String owner, ModelProfileView profile) {
    if (profile == null) {
      return null;
    }
    String apiStyle = resolveApiStyle(owner, profile);
    ModelReasoningEffortPolicy.ResolvedEfforts resolved =
        ModelReasoningEffortPolicy.resolve(
            apiStyle, profile.modelName(), profile.supportedEfforts());
    return profile.toBuilder()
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

  private static String hash(String input) {
    return ContentDigests.sha256(input);
  }

  /**
   * 模型配置校验完成后的规范化思考强度与三级解析结果。
   *
   * @param configuredEfforts 用户显式声明的规范化思考强度集合
   * @param defaultEffort 规范化后的默认思考强度，未指定时为 null
   * @param resolved 三级策略解析结果
   */
  record ValidatedEffortOptions(
      Set<String> configuredEfforts,
      String defaultEffort,
      ModelReasoningEffortPolicy.ResolvedEfforts resolved) {}
}
