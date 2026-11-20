package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventKind;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.infrastructure.events.EventSignal;
import com.donts.backend.agent.infrastructure.persistence.task.AgentMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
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
 * 在业务写入所在事务内追加会话事件，统一序号分配与事件载荷编码。
 * 调用者继续负责归属校验和会话锁；这里不另开事务，避免状态提交与事件脱节。
 */
@Component
@Transactional(propagation = Propagation.MANDATORY)
public class ConversationEvents {
  /**
   * 参与调用方事务的会话序号与事件存储入口。
   */
  private final AgentMapper mapper;

  /**
   * 事务提交后唤醒本进程的会话观察者。
   */
  private final EventSignal signal;

  /**
   * 可选注入的临时对象维护边界，用于投影任务视图时的 {@code resumable} 状态核验。
   */
  private final ObjectProvider<AssetMaintenanceApi> temporaryAssets;

  /**
   * 可选注入的私有资产只读查询边界，用于投影任务视图时的本地输入文件摘要。
   */
  private final ObjectProvider<com.donts.backend.asset.api.AssetApi> ownedAssets;

  public ConversationEvents(AgentMapper mapper, EventSignal signal) {
    this(mapper, signal, null, null);
  }

  public ConversationEvents(
      AgentMapper mapper, EventSignal signal, ObjectProvider<AssetMaintenanceApi> temporaryAssets) {
    this(mapper, signal, temporaryAssets, null);
  }

  @Autowired
  public ConversationEvents(
      AgentMapper mapper,
      EventSignal signal,
      ObjectProvider<AssetMaintenanceApi> temporaryAssets,
      ObjectProvider<com.donts.backend.asset.api.AssetApi> ownedAssets) {
    this.mapper = mapper;
    this.signal = signal;
    this.temporaryAssets = temporaryAssets;
    this.ownedAssets = ownedAssets;
  }

  /**
   * 追加核心会话生命周期事件。
   *
   * @param task 所属任务记录
   * @param kind 会话事件类别
   * @param payload 事件载荷
   */
  public void append(TaskRow task, ConversationEventKind kind, EventPayload payload) {
    append(task.getId(), task.getConversationId(), kind.getCode(), payload);
  }

  /** Append a stream event using the identifiers from the locked minimal projection. */
  public void append(
      String taskId, String conversationId, ConversationEventKind kind, EventPayload payload) {
    append(taskId, conversationId, kind.getCode(), payload);
  }

  /**
   * Append a stream boundary and return its committed-transaction sequence.
   *
   * @param taskId owning task
   * @param conversationId owning conversation
   * @param kind event kind
   * @param payload event payload
   * @return allocated conversation sequence
   */
  public long appendWithSequence(
      String taskId, String conversationId, ConversationEventKind kind, EventPayload payload) {
    return append(taskId, conversationId, kind.getCode(), payload);
  }

  /**
   * 追加受控沙箱事件。
   *
   * @param task 所属任务记录
   * @param kind 沙箱事件类别
   * @param payload 事件载荷
   */
  public void append(TaskRow task, SandboxEventKind kind, EventPayload payload) {
    append(task.getId(), task.getConversationId(), kind.getCode(), payload);
  }

  /**
   * 按内部事件编码追加载荷，供强类型枚举重载统一委派。
   */
  private long append(String taskId, String conversationId, String kind, EventPayload payload) {
    // 序号推进与事件插入共同提交；插入失败时连同调用方业务修改一起回滚。
    long sequence = mapper.sequence(conversationId);
    mapper.event(
        UUID.randomUUID().toString(),
        conversationId,
        taskId,
        sequence,
        kind,
        JsonUtils.toJson(payload));
    // SQL 执行成功尚不代表提交成功；回滚不通知，避免观察者提前续读后漏掉事件。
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

  /**
   * 在审批或外部操作改变任务后重新读取投影，再追加包含最新任务状态的事件。
   *
   * @param task 所属任务记录
   * @param kind 会话事件类别
   */
  public void appendTask(TaskRow task, ConversationEventKind kind) {
    TaskRow saved = mapper.task(task.getOwnerId(), task.getId());
    TaskView resolved = TaskRow.resolveView(saved, temporaryAssets, ownedAssets);
    append(task, kind, new EventPayload(resolved, null, null));
  }
}
