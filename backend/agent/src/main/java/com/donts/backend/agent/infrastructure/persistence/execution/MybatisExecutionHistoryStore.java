package com.donts.backend.agent.infrastructure.persistence.execution;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemKind;
import com.donts.backend.agent.application.execution.dto.ExecutionItemPage;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMetaRow;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Objects;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 工具执行轨迹、沙箱事件、阶段进展与任务计划的 1-to-1 MyBatis 持久化适配器。
 */
@Repository
@RequiredArgsConstructor
public class MybatisExecutionHistoryStore implements ExecutionHistoryStore {
  /** 执行记录列表单页上限。 */
  private static final int PAGE_LIMIT = 20;

  /** 任务计划正文 UTF-8 字节上限。 */
  private static final int MAX_PLAN_BYTES = 32768;

  /** 工具调用标识最大字符数。 */
  private static final int MAX_CALL_ID_LENGTH = 200;

  /** 执行记录专属 Mapper。 */
  private final ExecutionHistoryMapper mapper;

  /** 任务行查询 Mapper。 */
  private final TaskMapper tasks;

  /** 运行租约围栏端口。 */
  private final TaskFence fence;

  /** 同事务会话事件追加器。 */
  private final ConversationEvents events;

  /** 可选注入的临时对象维护边界。 */
  private final ObjectProvider<AssetMaintenanceApi> temporaryAssets;

  /** 可选注入的私有资产查询边界。 */
  private final ObjectProvider<AssetApi> ownedAssets;

  @Override
  @Transactional
  public void toolExecution(RunLease lease, ExecutionItemDetail detail) {
    // 1. 校验租约围栏及执行项身份归属。
    fence.assertActive(lease);
    ExecutionItem item = detail.item();
    if (!lease.taskId().equals(item.taskId())
        || item.id() == null
        || item.callId() == null
        || item.callId().length() > MAX_CALL_ID_LENGTH) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 2. 追踪同一调用标识的重试链，确保修订推进时保留原始 retryOf 引用。
    if (item.revision() == 1 && ExecutionItemKind.TOOL.getCode().equals(item.kind())) {
      String previous = mapper.previousExecution(lease, item.callId());
      item = item.toBuilder().retryOf(previous).build();
    } else if (ExecutionItemKind.TOOL.getCode().equals(item.kind())) {
      ExecutionItemRow previous = mapper.executionItem(lease.ownerId(), lease.taskId(), item.id());
      if (previous != null) {
        item = item.toBuilder().retryOf(previous.item().retryOf()).build();
      }
    }
    // 3. 按单调修订幂等落库，仅当本次写入胜出时向会话流发布 activity 事件。
    ExecutionItemDetail saved =
        new ExecutionItemDetail(
            item,
            detail.input(),
            detail.output(),
            detail.inputTruncated(),
            detail.outputTruncated());
    String summary = JsonUtils.toJson(item);
    String payload = JsonUtils.toJson(saved);
    if (mapper.upsertExecution(lease, saved, summary, payload) == 1) {
      TaskMetaRow meta = requireTaskMeta(lease.ownerId(), lease.taskId());
      ExecutionItem published = item;
      if (AgentToolNames.WRITE_DOC.equals(item.name())
          || AgentToolNames.EDIT_DOC.equals(item.name())) {
        ExecutionItemRow authoritative =
            mapper.executionItem(lease.ownerId(), lease.taskId(), item.id());
        if (authoritative != null) {
          published = authoritative.item();
        }
      }
      EventPayload eventPayload = EventPayload.builder().executionItem(published).build();
      events.append(meta.id(), meta.conversationId(), ConversationEventKind.ACTIVITY, eventPayload);
    }
  }

  @Override
  public ExecutionItemPage executionItems(String ownerId, String taskId, String cursor) {
    requireTaskMeta(ownerId, taskId);
    if (cursor != null) {
      executionItem(ownerId, taskId, cursor);
    }
    List<ExecutionItemRow> rows = mapper.executionItems(ownerId, taskId, cursor);
    List<ExecutionItem> items =
        rows.stream().limit(PAGE_LIMIT).map(ExecutionItemRow::item).toList();
    return new ExecutionItemPage(items, rows.size() > PAGE_LIMIT ? items.getLast().id() : null);
  }

  @Override
  public ExecutionItemDetail executionItem(String ownerId, String taskId, String itemId) {
    requireTaskMeta(ownerId, taskId);
    ExecutionItemRow row = mapper.executionItem(ownerId, taskId, itemId);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row.detail();
  }

  @Override
  @Transactional
  public void sandboxEvent(RunLease lease, SandboxEventView event) {
    fence.assertActive(lease);
    TaskRow row = requireTask(lease.ownerId(), lease.taskId());
    TaskView view = TaskRow.resolveView(row, temporaryAssets, ownedAssets);
    EventPayload payload =
        EventPayload.builder().task(view).sandbox(event).code(event.code()).build();
    events.append(row, event.kind(), payload);
  }

  @Override
  @Transactional
  public void progress(RunLease lease, String action) {
    fence.assertActive(lease);
    TaskMetaRow meta = requireTaskMeta(lease.ownerId(), lease.taskId());
    if (Objects.equals(meta.currentAction(), action)) {
      return;
    }
    mapper.setActivity(lease.taskId(), action);
    EventPayload payload =
        EventPayload.builder().currentAction(action == null ? "" : action).build();
    events.append(meta.id(), meta.conversationId(), ConversationEventKind.ACTIVITY, payload);
  }

  @Override
  @Transactional
  public void plan(RunLease lease, String text) {
    fence.assertActive(lease);
    if (text == null
        || text.isBlank()
        || text.getBytes(StandardCharsets.UTF_8).length > MAX_PLAN_BYTES) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    mapper.setPlan(lease.taskId(), text);
    TaskRow row = requireTask(lease.ownerId(), lease.taskId());
    TaskView view = TaskRow.resolveView(row, temporaryAssets, ownedAssets);
    EventPayload payload = new EventPayload(view, null, null);
    events.append(row, ConversationEventKind.ACTIVITY, payload);
  }

  private TaskMetaRow requireTaskMeta(String ownerId, String taskId) {
    TaskMetaRow meta = tasks.findTaskMeta(ownerId, taskId);
    if (meta == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return meta;
  }

  private TaskRow requireTask(String ownerId, String taskId) {
    TaskRow row = tasks.task(ownerId, taskId);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row;
  }
}
