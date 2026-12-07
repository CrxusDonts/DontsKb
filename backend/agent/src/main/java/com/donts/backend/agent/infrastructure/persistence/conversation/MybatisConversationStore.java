package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.approval.port.ApprovalSettingsStore;
import com.donts.backend.agent.application.conversation.dto.AgentEventView;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.conversation.dto.ForkAnchor;
import com.donts.backend.agent.application.conversation.dto.IndexedWorkRef;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.model.dto.ConversationModelSelection;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.agent.application.task.dto.StreamMessagePage;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.conversation.service.ConversationTitleFormatter;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.agent.domain.task.service.TaskPolicy;
import com.donts.backend.agent.infrastructure.persistence.task.StreamMessagePages;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
import com.donts.backend.agent.infrastructure.persistence.task.TaskStreamMapper;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** 会话生命周期、会话消息、一致性快照、增量事件与会话级工作引用索引的 1-to-1 MyBatis 持久化适配器。 */
@Repository
@RequiredArgsConstructor
public class MybatisConversationStore implements ConversationStore {
  /** 会话消息正文 UTF-8 字节上限（与数据库约束一致）。 */
  private static final int MAX_MESSAGE_BYTES = 65536;

  /** 会话快照默认携带的最近工作引用数量上限。 */
  private static final int SNAPSHOT_REFERENCE_LIMIT = 200;

  /** 会话、消息、事件与引用专属 Mapper。 */
  private final ConversationMapper conversations;

  /** 任务列表投影查询 Mapper。 */
  private final TaskMapper tasks;

  /** 已闭合流消息首页批量查询 Mapper。 */
  private final TaskStreamMapper streams;

  /** 同事务会话事件追加器。 */
  private final ConversationEvents events;

  /** 会话模型选择初始化入口。 */
  private final ObjectProvider<SessionModelAdmission> modelSelections;

  /** 可选注入的临时对象维护边界，用于校验沙箱检查点可恢复性。 */
  private final ObjectProvider<AssetMaintenanceApi> temporaryAssets;

  /** 可选注入的私有资产只读查询边界，用于投影任务挂载的本地输入文件摘要。 */
  private final ObjectProvider<AssetApi> ownedAssets;

  /** 可选注入的账号默认审批设置存储端口。 */
  private final ObjectProvider<ApprovalSettingsStore> approvalSettings;

  @Override
  @Transactional
  public ConversationView createConversation(
      SessionReference session, String operationId, ModelSelection initialSelection) {
    return createConversation(session, operationId, initialSelection, null);
  }

  @Override
  @Transactional
  public ConversationView createConversation(
      SessionReference session,
      String operationId,
      ModelSelection initialSelection,
      ApprovalMode initialApprovalMode,
      String initialReasoningEffort) {
    // 1. 幂等插入会话行并附带初始模型选择、审批模式与思考强度指纹。
    String encoded = initialSelection == null ? null : JsonUtils.toJson(initialSelection);
    String explicitMode = initialApprovalMode == null ? null : initialApprovalMode.getCode();
    ApprovalSettingsStore settings =
        approvalSettings == null ? null : approvalSettings.getIfAvailable();
    ApprovalMode resolvedMode =
        initialApprovalMode != null
            ? initialApprovalMode
            : (settings == null
                ? ApprovalMode.DEFAULT
                : settings
                    .find(session.ownerId())
                    .map(v -> ApprovalMode.fromCodeOrDefault(v.defaultMode()))
                    .orElse(ApprovalMode.DEFAULT));
    int inserted =
        conversations.createConversationWithSelection(
            UUID.randomUUID().toString(),
            session.ownerId(),
            operationId,
            encoded,
            resolvedMode.getCode(),
            explicitMode,
            initialReasoningEffort,
            initialReasoningEffort);
    ConversationView conversation = ordinaryCreation(session.ownerId(), operationId);
    SessionModelAdmission selections = modelSelections.getObject();
    // 2. 首次创建初始化模型选择并校验初始思考强度；重放请求核对原始指纹是否一致，冲突返回 OPERATION_CONFLICT。
    if (inserted == 1) {
      selections.initializeForSession(
          session, conversation.id(), initialSelection, initialReasoningEffort);
    } else {
      selections.getForSession(session, conversation.id());
      String stored = conversations.initialModelSelection(session.ownerId(), conversation.id());
      ModelSelection original =
          stored == null ? null : JsonUtils.fromJson(stored, ModelSelection.class);
      String storedMode = conversations.initialApprovalMode(session.ownerId(), conversation.id());
      String storedEffort =
          conversations.initialReasoningEffort(session.ownerId(), conversation.id());
      if (!Objects.equals(original, initialSelection)
          || !Objects.equals(storedMode, explicitMode)
          || !Objects.equals(storedEffort, initialReasoningEffort)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
    }
    return conversation;
  }

  @Override
  @Transactional
  public ConversationView updateApprovalMode(
      String ownerId, String conversationId, ApprovalMode approvalMode) {
    if (approvalMode == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (conversations.lockConversation(ownerId, conversationId) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    conversations.updateApprovalMode(ownerId, conversationId, approvalMode.getCode());
    EventPayload payload = EventPayload.builder().approvalMode(approvalMode.getCode()).build();
    events.appendConversationEvent(
        conversationId, ConversationEventKind.APPROVAL_MODE_CHANGED, payload);
    return requireConversation(ownerId, conversationId);
  }

  @Override
  @Transactional
  public ConversationView updateReasoningEffort(
      String ownerId, String conversationId, String reasoningEffort) {
    if (conversations.lockConversation(ownerId, conversationId) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    conversations.updateReasoningEffort(ownerId, conversationId, reasoningEffort);
    EventPayload payload = EventPayload.builder().reasoningEffort(reasoningEffort).build();
    events.appendConversationEvent(
        conversationId, ConversationEventKind.REASONING_EFFORT_CHANGED, payload);
    return requireConversation(ownerId, conversationId);
  }

  @Override
  public String reasoningEffort(String ownerId, String conversationId) {
    return conversations.reasoningEffort(ownerId, conversationId);
  }

  private ConversationView ordinaryCreation(String owner, String operation) {
    ConversationRow row = conversations.byOperation(owner, operation);
    if (row == null) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return row.view();
  }

  @Override
  @Transactional
  public ConversationView forkConversation(
      SessionReference session, String source, String operationId, ForkAnchor anchor) {
    String owner = session.ownerId();
    // 既有设备/来源授权检查也持有源会话锁，所有事件生产者按同一把锁分配序号。
    SessionModelAdmission models = modelSelections.getObject();
    ConversationModelSelection selection = models.getForSession(session, source);
    String origin = JsonUtils.toJson(List.of(source, anchor));
    String destination = UUID.randomUUID().toString();
    if (conversations.createFork(destination, owner, source, operationId, origin) == 0) {
      String existing = conversations.sameFork(owner, operationId, origin);
      if (existing == null) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return requireConversation(owner, existing);
    }

    Long ordinal =
        "message".equals(anchor.kind())
            ? conversations.inheritedOrdinal(owner, source, anchor.id())
            : null;
    if (ordinal != null) {
      conversations.copyInherited(owner, source, destination, ordinal);
    } else {
      Long cutoff = conversations.anchorSequence(owner, source, anchor);
      if (cutoff == null) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
      int inherited = conversations.copyInherited(owner, source, destination, null);
      if (conversations.copyVisible(owner, source, destination, cutoff, anchor.kind(), inherited)
          == 0) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
    }
    models.initializeForkForSession(session, destination, selection);
    return requireConversation(owner, destination);
  }

  @Override
  public List<ConversationMessageView> forkHistory(String ownerId, String conversationId) {
    return conversations.forkHistory(ownerId, conversationId).stream()
        .map(ConversationMessageRow::view)
        .toList();
  }

  @Override
  public List<ConversationView> conversations(String ownerId) {
    return conversations.conversations(ownerId).stream().map(ConversationRow::view).toList();
  }

  @Override
  @Transactional
  public ConversationView renameConversation(String ownerId, String conversationId, String title) {
    String previousTitle = conversations.lockConversationTitle(ownerId, conversationId);
    if (previousTitle == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    conversations.renameConversation(ownerId, conversationId, title);
    if (!Objects.equals(previousTitle, title)) {
      EventPayload payload = EventPayload.builder().title(title).build();
      events.appendConversationEvent(conversationId, ConversationEventKind.TITLE_CHANGED, payload);
    }
    return requireConversation(ownerId, conversationId);
  }

  @Override
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public ConversationSnapshot snapshot(String ownerId, String conversationId) {
    ConversationView conversation = requireConversation(ownerId, conversationId);
    List<ConversationMessageView> messages = new ArrayList<>(forkHistory(ownerId, conversationId));
    conversations.listMessages(ownerId, conversationId).stream()
        .map(ConversationMessageRow::view)
        .forEach(messages::add);
    List<TaskRow> rows = tasks.tasks(conversationId);
    List<TaskView> resolved = TaskRow.resolveViews(ownerId, rows, temporaryAssets, ownedAssets);
    StreamMessagePages pages = new StreamMessagePages(streams);
    Map<String, StreamMessagePage> firstPages =
        pages.firstPages(ownerId, rows, conversation.sequence());
    List<TaskView> taskViews = new ArrayList<>(rows.size());
    for (int i = 0; i < rows.size(); i++) {
      TaskRow row = rows.get(i);
      TaskView base = resolved.get(i);
      TaskView view =
          base.toBuilder()
              .messageHistory(firstPages.get(row.getId()))
              .currentMessageId(row.getCurrentMessageId())
              .build();
      taskViews.add(view);
    }
    List<WorkRefSummary> references =
        conversations
            .listReferences(ownerId, conversationId, null, null, SNAPSHOT_REFERENCE_LIMIT)
            .stream()
            .map(ConversationReferenceRow::summary)
            .toList();
    return ConversationSnapshot.builder()
        .conversation(conversation)
        .messages(messages)
        .tasks(List.copyOf(taskViews))
        .references(references)
        .sequence(conversation.sequence())
        .build();
  }

  @Override
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public List<AgentEventView> events(String ownerId, String conversationId, long afterSequence) {
    // 在可重复读快照内核对游标与最早保留序号，缺失增量时要求客户端重新拉取快照。
    long sequence = requireConversationSequence(ownerId, conversationId);
    if (TaskPolicy.needsSnapshot(
        afterSequence, conversations.firstSequence(conversationId), sequence)) {
      throw new BusinessException(ErrorCode.AGENT_RESYNC_REQUIRED);
    }
    List<EventRow> rows = conversations.events(conversationId, afterSequence);
    return rows.stream()
        .map(
            row ->
                AgentEventView.builder()
                    .schemaVersion(AgentEventView.CURRENT_SCHEMA_VERSION)
                    .eventId(row.eventId())
                    .conversationId(row.conversationId())
                    .taskId(row.taskId())
                    .sequence(row.sequence())
                    .occurredAt(row.occurredAt())
                    .kind(row.kind())
                    .payload(JsonUtils.fromJson(row.payload(), EventPayload.class))
                    .build())
        .toList();
  }

  @Override
  public long firstSequence(String ownerId, String conversationId) {
    requireConversationSequence(ownerId, conversationId);
    return conversations.firstSequence(conversationId);
  }

  @Override
  public void lockForMessage(String ownerId, String conversationId) {
    if (conversations.lockConversation(ownerId, conversationId) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  @Override
  public Optional<ConversationMessageView> findMessageByOperation(
      String ownerId, String conversationId, String operationId) {
    requireConversationSequence(ownerId, conversationId);
    ConversationMessageRow row =
        conversations.findMessageByOperation(ownerId, conversationId, operationId);
    return Optional.ofNullable(row).map(ConversationMessageRow::view);
  }

  @Override
  public Optional<ConversationMessageView> findMessageByOperationWithFingerprint(
      String ownerId, String conversationId, String operationId, String requestFingerprint) {
    requireConversationSequence(ownerId, conversationId);
    ConversationMessageRow row =
        conversations.findMessageByOperation(ownerId, conversationId, operationId);
    if (row == null) {
      return Optional.empty();
    }
    if (requestFingerprint != null
        && !Objects.equals(row.requestFingerprint(), requestFingerprint)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return Optional.of(row.view());
  }

  @Override
  public List<ConversationMessageView> messages(String ownerId, String conversationId) {
    requireConversationSequence(ownerId, conversationId);
    return conversations.listMessages(ownerId, conversationId).stream()
        .map(ConversationMessageRow::view)
        .toList();
  }

  @Override
  @Transactional
  public ConversationMessageView appendMessage(ConversationMessageCommand command) {
    // 1. 校验正文预算与必填字段，并在会话锁内保证消息顺序与事件序号单调一致。
    if (command == null
        || command.role() == null
        || command.kind() == null
        || command.content() == null
        || command.content().getBytes(StandardCharsets.UTF_8).length > MAX_MESSAGE_BYTES) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (conversations.lockConversation(command.ownerId(), command.conversationId()) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    // 2. 若携带 operationId 则先做幂等检查与指纹比对。
    if (command.operationId() != null) {
      ConversationMessageRow existing =
          conversations.findMessageByOperation(
              command.ownerId(), command.conversationId(), command.operationId());
      if (existing != null) {
        if (command.requestFingerprint() != null
            && !Objects.equals(existing.requestFingerprint(), command.requestFingerprint())) {
          throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
        }
        return existing.view();
      }
    }
    // 3. 构造并写入消息行；首条用户消息刷新默认会话标题，随后同事务追加 message 事件（taskId 可为空）。
    String id =
        command.id() == null || command.id().isBlank()
            ? UUID.randomUUID().toString()
            : command.id().strip();
    // 使用具体数组类型序列化 WorkRef 列表，避免泛型擦除导致 Jackson 丢失 @JsonTypeInfo 的 refType 鉴别字段。
    String referencesJson = JsonUtils.toJson(command.references().toArray(WorkRef[]::new));
    ConversationMessageRow row =
        ConversationMessageRow.builder()
            .id(id)
            .conversationId(command.conversationId())
            .ownerId(command.ownerId())
            .operationId(command.operationId())
            .role(command.role().getCode())
            .kind(command.kind().getCode())
            .content(command.content())
            .action(command.action() == null ? null : command.action().getCode())
            .targetTaskId(command.targetTaskId())
            .targetGoalRevision(command.targetGoalRevision())
            .linkedTaskId(command.linkedTaskId())
            .referencesJson(referencesJson)
            .sentReferencesJson(JsonUtils.toJson(command.sentReferences()))
            .requestFingerprint(command.requestFingerprint())
            .build();
    conversations.insertMessage(row);
    if (!command.content().isBlank()) {
      conversations.updateTitle(
          command.conversationId(), ConversationTitleFormatter.placeholder(command.content()));
    }
    ConversationMessageView saved =
        conversations.findMessageById(command.ownerId(), command.conversationId(), id).view();
    EventPayload payload = EventPayload.builder().message(saved).build();
    events.append(
        saved.linkedTaskId(), command.conversationId(), ConversationEventKind.MESSAGE, payload);
    return saved;
  }

  @Override
  @Transactional
  public void linkMessageTask(
      String ownerId, String conversationId, String messageId, String taskId) {
    if (conversations.lockConversation(ownerId, conversationId) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    int updated = conversations.linkMessageTask(ownerId, conversationId, messageId, taskId);
    if (updated != 1) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  @Override
  public long currentSequence(String ownerId, String conversationId) {
    return requireConversationSequence(ownerId, conversationId);
  }

  @Override
  @Transactional
  public void upsertReference(String ownerId, String conversationId, WorkRefSummary summary) {
    if (summary == null || summary.ref() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (conversations.lockConversation(ownerId, conversationId) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    WorkRef ref = summary.ref();
    ConversationReferenceRow row =
        ConversationReferenceRow.builder()
            .id(UUID.randomUUID().toString())
            .ownerId(ownerId)
            .conversationId(conversationId)
            .refType(ref.refType())
            .objectKey(ref.objectKey())
            .sourceTaskId(summary.sourceTaskId())
            .goalRevision(summary.goalRevision())
            .versionLabel(summary.versionLabel())
            .title(summary.title())
            .status(summary.status())
            .refJson(JsonUtils.toJson(ref))
            .touchedAt(summary.touchedAt())
            .build();
    ConversationReferenceRegistrar referenceRegistrar =
        new ConversationReferenceRegistrar(conversations);
    referenceRegistrar.upsertReference(row);
  }

  @Override
  public List<WorkRefSummary> listReferences(
      String ownerId, String conversationId, String query, WorkRefType type, int limit) {
    return listIndexedReferences(ownerId, conversationId, query, type, limit).stream()
        .map(IndexedWorkRef::summary)
        .toList();
  }

  @Override
  public List<IndexedWorkRef> listIndexedReferences(
      String ownerId, String conversationId, String query, WorkRefType type, int limit) {
    requireConversationSequence(ownerId, conversationId);
    int bounded = limit <= 0 ? 50 : Math.min(limit, SNAPSHOT_REFERENCE_LIMIT);
    String normalizedQuery = query == null || query.isBlank() ? null : query.strip();
    String typeCode = type == null ? null : type.getCode();
    return conversations
        .listReferences(ownerId, conversationId, normalizedQuery, typeCode, bounded)
        .stream()
        .map(row -> new IndexedWorkRef(row.id(), row.shortHandle(), row.summary()))
        .toList();
  }

  @Override
  public Optional<WorkRefSummary> findIndexedReference(
      String ownerId, String conversationId, String id) {
    ConversationReferenceRow row = conversations.findIndexedReference(ownerId, conversationId, id);
    return Optional.ofNullable(row).map(ConversationReferenceRow::summary);
  }

  @Override
  public Optional<IndexedWorkRef> findReferenceByHandle(
      String ownerId, String conversationId, String handle) {
    if (handle == null || handle.isBlank()) {
      return Optional.empty();
    }
    ConversationReferenceRow row =
        conversations.findReferenceByHandle(ownerId, conversationId, handle.strip());
    return Optional.ofNullable(row)
        .map(found -> new IndexedWorkRef(found.id(), found.shortHandle(), found.summary()));
  }

  @Override
  public Optional<String> findReferenceHandle(
      String ownerId, String conversationId, String refType, String objectKey) {
    if (refType == null || objectKey == null) {
      return Optional.empty();
    }
    String handle = conversations.findReferenceHandle(ownerId, conversationId, refType, objectKey);
    return handle == null || handle.isBlank() ? Optional.empty() : Optional.of(handle);
  }

  @Override
  public Optional<IndexedWorkRef> findReferenceByMaterialId(
      String ownerId, String conversationId, String materialId) {
    if (materialId == null || materialId.isBlank()) {
      return Optional.empty();
    }
    ConversationReferenceRow row =
        conversations.findReferenceByMaterialId(ownerId, conversationId, materialId.strip());
    return Optional.ofNullable(row)
        .map(found -> new IndexedWorkRef(found.id(), found.shortHandle(), found.summary()));
  }

  @Override
  public Map<String, String> findMaterialHandleMap(String ownerId, String conversationId) {
    List<MaterialHandleRow> rows = conversations.listMaterialHandles(ownerId, conversationId);
    if (rows == null || rows.isEmpty()) {
      return Map.of();
    }
    Map<String, String> map = new java.util.LinkedHashMap<>(rows.size());
    for (MaterialHandleRow row : rows) {
      if (row.handle() != null && row.materialId() != null) {
        map.put(row.handle().toLowerCase(java.util.Locale.ROOT), row.materialId());
      }
    }
    return Map.copyOf(map);
  }

  private ConversationView requireConversation(String ownerId, String conversationId) {
    ConversationRow row = conversations.conversation(ownerId, conversationId);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row.view();
  }

  private long requireConversationSequence(String ownerId, String conversationId) {
    Long sequence = conversations.conversationSequence(ownerId, conversationId);
    if (sequence == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return sequence;
  }
}
