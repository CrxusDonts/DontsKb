package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.agent.application.task.dto.TaskView;
import java.util.List;
import lombok.Builder;

/**
 * 会话的完整一致同步快照，在同一可重复读事务内同时对齐会话消息、任务、可引用对象与事件序号。
 *
 * @param conversation 会话元数据与待关注事项
 * @param messages 会话内按时间排序的消息历史列表
 * @param tasks 会话中可见的任务快照列表
 * @param references 会话内可打开的工作对象引用摘要列表
 * @param sequence 此快照所覆盖的最新会话事件序号
 * @param contextUsage 服务端权威计算的会话上下文窗口占用与可压缩状态，未装配时可为 null
 * @param memoryUpdates 本会话关联的个人记忆变更回执列表（含当前撤销态），无记录时为空列表
 */
@Builder(toBuilder = true)
public record ConversationSnapshot(
    ConversationView conversation,
    List<ConversationMessageView> messages,
    List<TaskView> tasks,
    List<WorkRefSummary> references,
    long sequence,
    ConversationContextUsage contextUsage,
    List<MemoryUpdateEvent> memoryUpdates) {
  public ConversationSnapshot {
    messages = messages == null ? List.of() : List.copyOf(messages);
    tasks = tasks == null ? List.of() : List.copyOf(tasks);
    references = references == null ? List.of() : List.copyOf(references);
    memoryUpdates = memoryUpdates == null ? List.of() : List.copyOf(memoryUpdates);
  }

  public ConversationSnapshot(
      ConversationView conversation,
      List<ConversationMessageView> messages,
      List<TaskView> tasks,
      List<WorkRefSummary> references,
      long sequence,
      ConversationContextUsage contextUsage) {
    this(conversation, messages, tasks, references, sequence, contextUsage, List.of());
  }

  public ConversationSnapshot(
      ConversationView conversation,
      List<ConversationMessageView> messages,
      List<TaskView> tasks,
      List<WorkRefSummary> references,
      long sequence) {
    this(conversation, messages, tasks, references, sequence, null, List.of());
  }
}
