package com.donts.backend.agent.application.model;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.agent.application.model.port.TaskModelSelectionStore;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.InFlightModelRequest;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.SafeModelIdentity;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.*;
import lombok.NonNull;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** 会话模型选择按操作回执和修订原子更新。 */
@Component
@RequiredArgsConstructor
public class TaskModelSelections implements SessionModelAdmission {
  /** 会话选择持久化入口。 */
  @NonNull private final TaskModelSelectionStore store;

  /** 个人模型版本校验入口。 */
  @NonNull private final ModelProfiles profiles;

  /** 预算预留与结算的事务存储。 */
  @NonNull private final TaskBudgetStore budgets;

  /** 执行活动进展更新端口。 */
  @NonNull private final ExecutionHistoryStore history;

  /** 会话撤销状态的权威入口。 */
  @NonNull private final ExecutionIdentity identity;

  /** 在锁内固定本次选择并预留预算；重复请求只能读取回执。 */
  @Transactional
  public ModelRequestBinding beginRequest(RunLease lease, String requestId) {
    return beginRequest(lease, requestId, false);
  }

  /** 仅显式支持图片的选择可处理包含图片的上下文。 */
  @Transactional
  public ModelRequestBinding beginRequest(RunLease lease, String requestId, boolean hasImages) {
    return beginRequest(lease, requestId, hasImages, false);
  }

  /** 绑定父会话模型并使用同一预算，不改写父模型在途投影。 */
  @Transactional
  public ModelRequestBinding beginDelegatedRequest(RunLease lease, String requestId) {
    return beginRequest(lease, requestId, false, true);
  }

  private ModelRequestBinding beginRequest(
      RunLease lease, String requestId, boolean hasImages, boolean delegated) {
    UuidStrings.require(requestId);
    ExecutionBudgetRemaining remaining = budgets.remaining(lease);
    if (!identity.isActive(new SessionReference(lease.ownerId(), lease.sessionDigest()))) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    Optional<ModelRequestBinding> existing = store.binding(requestId);
    if (existing.isPresent()) {
      ModelRequestBinding binding = existing.get();
      if (!Objects.equals(binding.ownerId(), lease.ownerId())
          || !Objects.equals(binding.taskId(), lease.taskId())
          || !Objects.equals(binding.runId(), lease.runId())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return binding.toBuilder().dispatchAllowed(false).build();
    }
    Optional<ConversationModelSelection> choice =
        store.current(lease.ownerId(), lease.conversationId());
    ConversationModelSelection selected =
        choice.orElseThrow(() -> new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE));
    if (selected.selection() == null) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    ModelView model = profiles.resolveForDispatch(lease.ownerId(), selected.selection());
    if (hasImages
        && !Boolean.TRUE.equals(profiles.supportsVision(lease.ownerId(), selected.selection()))) {
      throw new BusinessException(ErrorCode.AGENT_VISION_REQUIRED);
    }
    ModelExecutionOptions options =
        resolveDispatchOptions(lease.ownerId(), lease.conversationId(), selected.selection());
    long selectionRevision = selected.revision();
    ModelRequestBinding binding =
        ModelRequestBinding.builder()
            .requestId(requestId)
            .ownerId(lease.ownerId())
            .taskId(lease.taskId())
            .runId(lease.runId())
            .selectionRevision(selectionRevision)
            .model(model)
            .options(options)
            .contextSource(model.version())
            .remaining(remaining)
            .dispatchAllowed(true)
            .build();
    store.insertBinding(binding);
    if (delegated) {
      budgets.reserveDelegatedModel(lease, requestId, options.maxOutputTokens());
      return binding;
    }
    SafeModelIdentity safeModel = new SafeModelIdentity(model.id(), model.name(), model.version());
    InFlightModelRequest inFlight =
        new InFlightModelRequest(requestId, selectionRevision, safeModel);
    store.setInFlight(lease.ownerId(), lease.taskId(), requestId, JsonUtils.toJson(inFlight));
    budgets.reserveModel(lease, requestId, options.maxOutputTokens());
    return binding;
  }

  /** 完成、错误或取消时仅清除仍匹配该请求的在途投影。 */
  @Transactional
  public void endRequest(RunLease lease, String requestId) {
    budgets.remaining(lease);
    if (store.clearInFlight(lease.ownerId(), lease.taskId(), requestId)) {
      history.progress(lease, null);
    }
  }

  /** 读取本人会话的当前显式选择，未初始化时返回空。 */
  @Transactional
  public ConversationModelSelection get(String owner, String conversation) {
    if (!store.lock(owner, conversation)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return store.current(owner, conversation).orElse(null);
  }

  /** 会话锁之后复验设备，撤销期间不得提交选择。 */
  @Transactional
  public ConversationModelSelection changeForSession(
      SessionReference session, String conversation, ModelSelectionCommand command) {
    if (!store.lock(session.ownerId(), conversation)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    return change(session.ownerId(), conversation, command);
  }

  /** 读取前在会话锁后复验设备。 */
  @Transactional
  public ConversationModelSelection getForSession(SessionReference session, String conversation) {
    if (!store.lock(session.ownerId(), conversation)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    return store.current(session.ownerId(), conversation).orElse(null);
  }

  @Transactional
  public ConversationModelSelection change(
      String owner, String conversation, ModelSelectionCommand command) {
    String operation = UuidStrings.require(command.operationId());
    if (!store.lock(owner, conversation)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    String fingerprint = fingerprint(command);
    Optional<ModelSelectionReceipt> previous = store.operation(owner, conversation, operation);
    if (previous.isPresent()) {
      if (!previous.get().fingerprint().equals(fingerprint)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return previous.get().result();
    }
    long current =
        store.current(owner, conversation).map(ConversationModelSelection::revision).orElse(0L);
    if (command.baseSelectionRevision() == null || command.baseSelectionRevision() != current) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    profiles.resolveForAdmission(owner, command.selection());
    ConversationModelSelection result =
        new ConversationModelSelection(current + 1, command.selection());
    store.save(owner, conversation, result);
    reconcileReasoningEffort(owner, conversation, command.selection());
    store.record(owner, conversation, operation, new ModelSelectionReceipt(fingerprint, result));
    return result;
  }

  /** 会话创建时在同一事务中冻结用户明确选择。 */
  @Transactional
  public void initializeForSession(
      SessionReference session, String conversation, ModelSelection initial) {
    if (!store.lock(session.ownerId(), conversation)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    if (initial != null) {
      profiles.resolveForAdmission(session.ownerId(), initial);
      store.save(session.ownerId(), conversation, new ConversationModelSelection(1, initial));
    }
  }

  /** 会话创建时在同一事务中冻结初始模型选择，并校验可选初始思考强度是否命中生效模型档位。 */
  @Override
  @Transactional
  public void initializeForSession(
      SessionReference session,
      String conversation,
      ModelSelection initial,
      String initialReasoningEffort) {
    initializeForSession(session, conversation, initial);
    if (initialReasoningEffort != null) {
      Optional<ModelProfileView> effective = effectiveProfile(session.ownerId(), conversation);
      if (effective.isEmpty()
          || !effective.get().effectiveSupportedEfforts().contains(initialReasoningEffort)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
  }

  /** 继承本人已确认的模型选择。模型可用性继续在后续请求准入和派发时复验。 */
  @Override
  @Transactional
  public void initializeForkForSession(
      SessionReference session, String destination, ConversationModelSelection sourceSelection) {
    getForSession(session, destination);
    if (sourceSelection != null) {
      ConversationModelSelection initial =
          new ConversationModelSelection(1, sourceSelection.selection());
      store.save(session.ownerId(), destination, initial);
    }
  }

  /** 持有会话锁时校验提交基于用户确认的选择修订。 */
  public void requireSelectionRevision(String owner, String conversation, Long expected) {
    if (expected == null) {
      return;
    }
    long actual =
        store.current(owner, conversation).map(ConversationModelSelection::revision).orElse(0L);
    if (expected != actual) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  /** 受理写入在持有会话锁后重新确认设备授权。 */
  @Transactional
  public ModelView admitForSession(SessionReference session, String conversation) {
    if (!store.lock(session.ownerId(), conversation)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    Optional<ConversationModelSelection> current = store.current(session.ownerId(), conversation);
    if (current.isPresent()) {
      if (current.get().selection() == null) {
        throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
      }
      return profiles.resolveForDispatch(session.ownerId(), current.get().selection());
    }
    ModelSelection initial =
        profiles
            .defaultSelection(session.ownerId())
            .orElseThrow(() -> new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE));
    ModelView model = profiles.resolveForAdmission(session.ownerId(), initial);
    store.save(session.ownerId(), conversation, new ConversationModelSelection(1, initial));
    return model;
  }

  /** 恢复任务时重新校验设备及已保存的选择。 */
  @Transactional
  public ModelView existingBindingForSession(SessionReference session, String conversation) {
    if (!identity.isActive(session)) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    return existingBinding(session.ownerId(), conversation);
  }

  @Transactional
  public ModelView existingBinding(String owner, String conversation) {
    if (!store.lock(owner, conversation)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    ConversationModelSelection selected =
        store
            .current(owner, conversation)
            .orElseThrow(() -> new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE));
    if (selected.selection() == null) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    return profiles.resolveForDispatch(owner, selected.selection());
  }

  @Transactional
  public ModelExecutionOptions initialOptions(String owner, String conversation) {
    ConversationModelSelection selected =
        store
            .current(owner, conversation)
            .orElseThrow(() -> new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE));
    if (selected.selection() == null) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    return resolveDispatchOptions(owner, conversation, selected.selection());
  }

  /** 只读查询当前会话选定模型合并会话级思考强度覆盖后的生效执行选项。 */
  @Transactional(readOnly = true)
  public Optional<ModelExecutionOptions> currentEffectiveOptions(RunLease lease) {
    if (lease == null || lease.ownerId() == null || lease.conversationId() == null) {
      return Optional.empty();
    }
    return store
        .current(lease.ownerId(), lease.conversationId())
        .map(ConversationModelSelection::selection)
        .map(
            selection ->
                resolveDispatchOptions(lease.ownerId(), lease.conversationId(), selection));
  }

  /** 判断当前会话选中的模型是否显式声明支持图片输入。 */
  @Transactional(readOnly = true)
  public boolean supportsVision(RunLease lease) {
    if (lease == null || lease.ownerId() == null || lease.conversationId() == null) {
      return false;
    }
    Optional<ConversationModelSelection> choice =
        store.current(lease.ownerId(), lease.conversationId());
    if (choice.isEmpty() || choice.get().selection() == null) {
      return false;
    }
    return Boolean.TRUE.equals(profiles.supportsVision(lease.ownerId(), choice.get().selection()));
  }

  /** 只读查询当前会话选定模型的最新配置视图（模型名与上下文窗口选项），用于任务内压缩阈值计算。 */
  @Transactional(readOnly = true)
  public Optional<ModelProfileView> currentProfile(RunLease lease) {
    if (lease == null || lease.ownerId() == null || lease.conversationId() == null) {
      return Optional.empty();
    }
    return store
        .current(lease.ownerId(), lease.conversationId())
        .map(ConversationModelSelection::selection)
        .flatMap(selection -> profiles.findProfile(lease.ownerId(), selection));
  }

  /** 只读查询当前会话生效的模型配置（优先会话显式选择，未选择时回退账号可用默认模型）。 */
  @Override
  @Transactional(readOnly = true)
  public Optional<ModelProfileView> effectiveProfile(String owner, String conversation) {
    if (owner == null || conversation == null) {
      return Optional.empty();
    }
    Optional<ModelProfileView> selected =
        store
            .current(owner, conversation)
            .map(ConversationModelSelection::selection)
            .flatMap(selection -> profiles.findProfile(owner, selection));
    if (selected.isPresent()) {
      return selected;
    }
    return profiles.findDefaultProfile(owner);
  }

  /** 只结算可信且完整的模型用量；未知或非法值保留原预留，不依赖第三方 SDK 类型。 */
  public void settle(RunLease lease, String requestId, ModelTokenUsage usage) {
    if (usage != null && usage.isTrustworthy()) {
      budgets.settleModel(
          lease, requestId, usage.inputTokens(), usage.outputTokens(), usage.cachedTokens());
    }
  }

  /** 结算子任务或压缩等派生模型调用的真实用量，不触发父会话主上下文窗口计量覆盖。 */
  public void settleDelegated(RunLease lease, String requestId, ModelTokenUsage usage) {
    if (usage != null && usage.isTrustworthy()) {
      budgets.settleDelegatedModel(
          lease, requestId, usage.inputTokens(), usage.outputTokens(), usage.cachedTokens());
    }
  }

  /** 仅转发可证明来自本次不可变模型版本的私有上下文。 */
  public boolean allowsPrivateContext(
      RunLease lease, ModelRequestBinding binding, String kind, Object value) {
    return store.hasPrivateContext(
        lease.ownerId(),
        lease.conversationId(),
        kind,
        ContentDigests.sha256(JsonUtils.toCanonicalJson(value)),
        binding.contextSource());
  }

  /** 在租约有效时登记私有上下文来源，只持久化不可逆指纹。 */
  @Transactional
  public void rememberPrivateContext(
      RunLease lease, ModelRequestBinding binding, String kind, Object value) {
    budgets.remaining(lease);
    store.rememberPrivateContext(
        lease.ownerId(),
        lease.conversationId(),
        kind,
        ContentDigests.sha256(JsonUtils.toCanonicalJson(value)),
        binding.contextSource());
  }

  private void reconcileReasoningEffort(
      String owner, String conversation, ModelSelection selection) {
    String currentEffort = store.reasoningEffort(owner, conversation);
    if (currentEffort == null) {
      return;
    }
    List<String> supported =
        profiles
            .findProfile(owner, selection)
            .map(ModelProfileView::effectiveSupportedEfforts)
            .orElse(List.of());
    if (!supported.contains(currentEffort)) {
      store.clearReasoningEffort(owner, conversation);
    }
  }

  private ModelExecutionOptions resolveDispatchOptions(
      String owner, String conversation, ModelSelection selection) {
    ModelExecutionOptions base = profiles.optionsForDispatch(owner, selection);
    if (base == null) {
      return null;
    }
    String conversationEffort = store.reasoningEffort(owner, conversation);
    Optional<ModelProfileView> profileOpt = profiles.findProfile(owner, selection);
    if (profileOpt.isEmpty()) {
      return base;
    }
    List<String> effectiveEfforts = profileOpt.get().effectiveSupportedEfforts();
    String resolvedEffort =
        resolveEffectiveReasoningEffort(
            conversationEffort, base.reasoningEffort(), effectiveEfforts);
    if (Objects.equals(resolvedEffort, base.reasoningEffort())) {
      return base;
    }
    return new ModelExecutionOptions(
        resolvedEffort,
        base.maxOutputTokens(),
        base.requestTimeoutSeconds(),
        base.outputCapSource(),
        base.contextWindowTokens());
  }

  private static String resolveEffectiveReasoningEffort(
      String conversationEffort, String modelDefaultEffort, List<String> effectiveEfforts) {
    if (conversationEffort != null && effectiveEfforts.contains(conversationEffort)) {
      return conversationEffort;
    }
    if (modelDefaultEffort != null && effectiveEfforts.contains(modelDefaultEffort)) {
      return modelDefaultEffort;
    }
    return null;
  }

  private String fingerprint(ModelSelectionCommand command) {
    return ContentDigests.sha256(JsonUtils.toCanonicalJson(command));
  }
}
