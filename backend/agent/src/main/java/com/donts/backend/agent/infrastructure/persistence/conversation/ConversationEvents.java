package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventKind;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.infrastructure.events.EventSignal;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.common.json.JsonUtils;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * 在业务写入所在事务内追加会话事件，统一序号分配、可空 taskId 支持与事件载荷编码。
 * 调用者继续负责归属校验和会话锁；这里不另开事务，避免状态提交与事件脱节。
 */
@Component
@Transactional(propagation = Propagation.MANDATORY)
public class ConversationEvents {
  /**
   * 参与调用方事务的会话序号与事件存储入口。
   */
  private final ConversationMapper conversations;

  /**
   * 用于刷新最新任务快照投影的任务查询入口。
   */
  private final TaskMapper tasks;

  /**
   * 事务提交后唤醒本进程的会话观察者。
   */
  private final EventSignal signal;

  /**
   * 可选注入的临时对象维护边界，用于投影任务视图时的 resumable 状态核验。
   */
  private final ObjectProvider<AssetMaintenanceApi> temporaryAssets;

  /**
   * 可选注入的私有资产只读查询边界，用于投影任务视图时的本地输入文件摘要。
   */
  private final ObjectProvider<AssetApi> ownedAssets;

  public ConversationEvents(
      ConversationMapper conversations, TaskMapper tasks, EventSignal signal) {
    this(conversations, tasks, signal, null, null);
  }

  @Autowired
  public ConversationEvents(
      ConversationMapper conversations,
      TaskMapper tasks,
      EventSignal signal,
      ObjectProvider<AssetMaintenanceApi> temporaryAssets,
      ObjectProvider<AssetApi> ownedAssets) {
    this.conversations = conversations;
    this.tasks = tasks;
    this.signal = signal;
    this.temporaryAssets = temporaryAssets;
    this.ownedAssets = ownedAssets;
  }

  /**
   * 追加不绑定任务的独立会话事件（如状态查询答复或澄清消息，taskId 为 null）。
   *
   * @param conversationId 所属会话标识
   * @param kind 会话事件类别
   * @param payload 事件载荷
   * @return 分配的单调递增会话序号
   */
  public long appendConversationEvent(
      String conversationId, ConversationEventKind kind, EventPayload payload) {
    return appendInternal(null, conversationId, kind.getCode(), payload);
  }

  /**
   * 追加绑定任务的核心会话生命周期事件。
   *
   * @param task 所属任务记录
   * @param kind 会话事件类别
   * @param payload 事件载荷
   */
  public void append(TaskRow task, ConversationEventKind kind, EventPayload payload) {
    appendInternal(task.getId(), task.getConversationId(), kind.getCode(), payload);
  }

  /**
   * 使用显式任务与会话标识追加事件（支持流式或轻量投影写路径）。
   *
   * @param taskId 所属任务标识，独立消息事件可为 null
   * @param conversationId 所属会话标识
   * @param kind 会话事件类别
   * @param payload 事件载荷
   */
  public void append(
      String taskId, String conversationId, ConversationEventKind kind, EventPayload payload) {
    appendInternal(taskId, conversationId, kind.getCode(), payload);
  }

  /**
   * 追加事件并返回本事务内分配的会话序号（用于闭合流消息记录 closed_sequence）。
   *
   * @param taskId 所属任务标识，可为空
   * @param conversationId 所属会话标识
   * @param kind 会话事件类别
   * @param payload 事件载荷
   * @return 分配的会话序号
   */
  public long appendWithSequence(
      String taskId, String conversationId, ConversationEventKind kind, EventPayload payload) {
    return appendInternal(taskId, conversationId, kind.getCode(), payload);
  }

  /**
   * 追加受控沙箱事件。
   *
   * @param task 所属任务记录
   * @param kind 沙箱事件类别
   * @param payload 事件载荷
   */
  public void append(TaskRow task, SandboxEventKind kind, EventPayload payload) {
    appendInternal(task.getId(), task.getConversationId(), kind.getCode(), payload);
  }

  /**
   * 在审批或外部操作改变任务后重新读取权威投影，再追加包含最新任务状态的事件。
   *
   * @param task 所属任务记录
   * @param kind 会话事件类别
   */
  public void appendTask(TaskRow task, ConversationEventKind kind) {
    appendTask(task.getOwnerId(), task.getId(), kind);
  }

  public void appendTask(String ownerId, String taskId, ConversationEventKind kind) {
    TaskRow saved = tasks.task(ownerId, taskId);
    TaskView resolved = TaskRow.resolveView(saved, temporaryAssets, ownedAssets);
    EventPayload payload = new EventPayload(resolved, null, null);
    append(saved, kind, payload);
  }

  private long appendInternal(
      String taskId, String conversationId, String kind, EventPayload payload) {
    // 1. 推进会话序号与写入事件同事务提交；任一步失败整体回滚。
    long sequence = conversations.nextSequence(conversationId);
    conversations.insertEvent(
        UUID.randomUUID().toString(),
        conversationId,
        taskId,
        sequence,
        kind,
        JsonUtils.toJson(payload));
    // 2. 仅在事务成功提交后唤醒本进程 SSE 观察者，防止回滚后提前续读漏事件。
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              signal.signal(conversationId);
            }
          });
    } else {
      signal.signal(conversationId);
    }
    return sequence;
  }
}
