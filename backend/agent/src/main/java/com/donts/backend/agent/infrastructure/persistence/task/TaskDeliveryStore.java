package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.ActionRequirement;
import com.donts.backend.agent.domain.task.model.AnswerRequirement;
import com.donts.backend.agent.domain.task.model.CaptureRequirement;
import com.donts.backend.agent.domain.task.model.CreateDocumentRequirement;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.DeliveryStatus;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.EditRequirement;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.OutputRequirement;
import com.donts.backend.agent.domain.task.model.ProposalRef;
import com.donts.backend.agent.domain.task.model.RequestedOutput;
import com.donts.backend.agent.domain.task.service.RequestedOutputs;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;

/** 任务交付要求声明、初始待办写入与逐项交付状态更新的持久化协作者。 */
@RequiredArgsConstructor
class TaskDeliveryStore {
  /** 默认答复交付项名称。 */
  private static final String DEFAULT_ANSWER_LABEL = "回答用户问题";

  /** 任务、运行与交付专属 Mapper。 */
  private final TaskMapper tasks;

  /** 会话行锁 Mapper。 */
  private final ConversationMapper conversations;

  /** 同事务会话事件追加器。 */
  private final ConversationEvents events;

  /** 运行租约围栏端口。 */
  private final TaskFence fence;

  /** 可选注入的临时对象维护边界。 */
  private final ObjectProvider<AssetMaintenanceApi> temporaryAssets;

  /** 可选注入的私有资产查询边界。 */
  private final ObjectProvider<AssetApi> ownedAssets;

  List<DeliveryRequirement> deliveryRequirements(String ownerId, String taskId, long goalRevision) {
    requireTask(ownerId, taskId);
    return tasks.listDeliveries(ownerId, taskId, goalRevision).stream()
        .map(TaskDeliveryRow::requirement)
        .toList();
  }

  List<DeliveryItem> deliveries(String ownerId, String taskId, long goalRevision) {
    requireTask(ownerId, taskId);
    return tasks.listDeliveries(ownerId, taskId, goalRevision).stream()
        .map(TaskDeliveryRow::item)
        .toList();
  }

  void saveDeliveries(
      RunLease lease, List<DeliveryRequirement> requirements, List<DeliveryItem> items) {
    fence.assertActive(lease);
    Map<String, DeliveryRequirement> requirementById = new LinkedHashMap<>();
    if (requirements != null) {
      for (DeliveryRequirement requirement : requirements) {
        requirementById.put(requirement.deliveryId(), requirement);
      }
    }
    List<DeliveryItem> safeItems = items == null ? List.of() : List.copyOf(items);
    for (int i = 0; i < safeItems.size(); i++) {
      DeliveryItem item = safeItems.get(i);
      DeliveryRequirement requirement = requirementById.get(item.deliveryId());
      TaskDeliveryRow row =
          toDeliveryRow(
              lease.ownerId(), lease.taskId(), lease.goalRevision(), i, requirement, item);
      tasks.upsertDelivery(row);
    }
    TaskRow saved = requireTask(lease.ownerId(), lease.taskId());
    TaskView view = TaskRow.resolveView(saved, temporaryAssets, ownedAssets);
    EventPayload payload = EventPayload.builder().task(view).deliveries(safeItems).build();
    events.append(saved, ConversationEventKind.DELIVERY, payload);
  }

  void saveInitialDeliveries(
      String ownerId, String taskId, long goalRevision, List<DeliveryRequirement> requirements) {
    TaskRow row = requireTask(ownerId, taskId);
    if (conversations.lockConversation(ownerId, row.getConversationId()) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    List<TaskDeliveryRow> existing = tasks.listDeliveries(ownerId, taskId, goalRevision);
    persistInitialDeliveriesInternal(ownerId, taskId, goalRevision, requirements, existing);
  }

  void declareInitialDeliveries(
      String ownerId,
      String taskId,
      long goalRevision,
      String goal,
      List<DeliveryRequirement> initialDeliveries,
      List<RequestedOutput> requestedOutputs) {
    List<DeliveryRequirement> initial =
        initialDeliveries.isEmpty()
            ? List.of(
                new AnswerRequirement(
                    UUID.randomUUID().toString(), goalRevision, DEFAULT_ANSWER_LABEL, true))
            : initialDeliveries;
    List<DeliveryRequirement> requirements =
        RequestedOutputs.declare(taskId, goalRevision, goal, initial, requestedOutputs);
    persistInitialDeliveriesInternal(ownerId, taskId, goalRevision, requirements, List.of());
  }

  void persistInitialDeliveriesInternal(
      String ownerId,
      String taskId,
      long goalRevision,
      List<DeliveryRequirement> requirements,
      List<TaskDeliveryRow> existing) {
    Set<String> existingIds =
        existing.stream().map(TaskDeliveryRow::id).collect(Collectors.toSet());
    int ordinal = existing.stream().mapToInt(TaskDeliveryRow::ordinal).max().orElse(-1) + 1;
    for (DeliveryRequirement requirement : requirements) {
      if (existingIds.contains(requirement.deliveryId())) {
        continue;
      }
      DeliveryItem pendingItem =
          DeliveryItem.builder()
              .deliveryId(requirement.deliveryId())
              .kind(requirement.deliveryKind().getCode())
              .label(requirement.label())
              .required(requirement.required())
              .status(DeliveryStatus.PENDING.getCode())
              .build();
      TaskDeliveryRow row =
          toDeliveryRow(ownerId, taskId, goalRevision, ordinal, requirement, pendingItem);
      tasks.upsertDelivery(row);
      ordinal++;
    }
  }

  void upsertDeliveryItemsInternal(
      String ownerId, String taskId, long goalRevision, List<DeliveryItem> items) {
    List<TaskDeliveryRow> existingRows = tasks.listDeliveries(ownerId, taskId, goalRevision);
    Map<String, DeliveryRequirement> requirementById = new LinkedHashMap<>();
    for (TaskDeliveryRow row : existingRows) {
      requirementById.put(row.id(), row.requirement());
    }
    for (int i = 0; i < items.size(); i++) {
      DeliveryItem item = items.get(i);
      DeliveryRequirement requirement = requirementById.get(item.deliveryId());
      TaskDeliveryRow row = toDeliveryRow(ownerId, taskId, goalRevision, i, requirement, item);
      tasks.upsertDelivery(row);
    }
  }

  private TaskRow requireTask(String ownerId, String taskId) {
    TaskRow row = tasks.task(ownerId, taskId);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row;
  }

  private TaskDeliveryRow toDeliveryRow(
      String ownerId,
      String taskId,
      long goalRevision,
      int ordinal,
      DeliveryRequirement requirement,
      DeliveryItem item) {
    DeliveryRequirement resolvedRequirement =
        requirement != null ? requirement : fallbackRequirement(goalRevision, item);
    String workRefJson = item.ref() == null ? null : JsonUtils.toJson(item.ref());
    return TaskDeliveryRow.builder()
        .id(item.deliveryId())
        .taskId(taskId)
        .ownerId(ownerId)
        .goalRevision(goalRevision)
        .ordinal(ordinal)
        .kind(item.kind())
        .label(item.label())
        .required(item.required())
        .status(item.status())
        .requirementJson(JsonUtils.toJson(resolvedRequirement))
        .workRefJson(workRefJson)
        .reason(item.reason())
        .nextAction(item.nextAction())
        .receiptOperationId(item.receiptOperationId())
        .build();
  }

  private static DeliveryRequirement fallbackRequirement(long goalRevision, DeliveryItem item) {
    return switch (item.kindEnum()) {
      case ANSWER ->
          new AnswerRequirement(item.deliveryId(), goalRevision, item.label(), item.required());
      case OUTPUT ->
          new OutputRequirement(
              item.deliveryId(),
              goalRevision,
              item.label(),
              item.ref() instanceof OutputRef output ? output.relativePath() : null,
              item.required());
      case DOCUMENT_EDIT -> {
        // 优先从正式文档引用或提案目标提取真实文档 ID；已交付项的基准修订需低于已保存修订，避免重评失败。
        String documentId = resolveEditDocumentId(item);
        long baseRevision = resolveEditBaseRevision(item);
        yield EditRequirement.builder()
            .deliveryId(item.deliveryId())
            .goalRevision(goalRevision)
            .label(item.label())
            .documentId(documentId)
            .baseRevision(baseRevision)
            .required(item.required())
            .build();
      }
      case DOCUMENT_CREATE ->
          new CreateDocumentRequirement(
              item.deliveryId(), goalRevision, item.label(), item.required());
      case CAPTURE_NOTE ->
          new CaptureRequirement(item.deliveryId(), goalRevision, item.label(), item.required());
      case MCP_ACTION ->
          ActionRequirement.builder()
              .deliveryId(item.deliveryId())
              .goalRevision(goalRevision)
              .label(item.label())
              .required(item.required())
              .build();
    };
  }

  private static String resolveEditDocumentId(DeliveryItem item) {
    if (item.ref() instanceof DocumentRef doc) {
      return doc.documentId();
    }
    if (item.ref() instanceof ProposalRef proposal && proposal.targetId() != null) {
      return proposal.targetId();
    }
    return item.deliveryId();
  }

  private static long resolveEditBaseRevision(DeliveryItem item) {
    if (item.ref() instanceof DocumentRef doc) {
      return item.isDelivered() ? Math.max(0L, doc.revision() - 1L) : doc.revision();
    }
    return 0L;
  }
}
