package com.donts.backend.agent.application.conversation.port;

import com.donts.backend.agent.application.conversation.dto.FrozenConversationContext;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import java.util.List;
import java.util.Optional;

/**
 * 读取与冻结当前本人会话可信工作引用事实的持久化端口。
 */
public interface ConversationWorkingSetStore {
  /**
   * 在会话锁下读取会话任务快照列表。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @return 任务快照列表
   */
  List<TaskView> tasks(String ownerId, String conversationId);

  /**
   * 读取会话内已完结或已决断的审批提案工作引用摘要。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @return 提案类引用摘要列表
   */
  List<WorkRefSummary> productFacts(String ownerId, String conversationId);

  /**
   * 读取会话内各任务已冻结材料的工作引用摘要。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @return 材料类引用摘要列表
   */
  List<WorkRefSummary> materialFacts(String ownerId, String conversationId);

  /**
   * 读取会话内登记的正式文档阅读记录引用摘要。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @return 文档类引用摘要列表
   */
  List<WorkRefSummary> documentReads(String ownerId, String conversationId);

  /**
   * 读取会话内已持久化工作区产物的工作引用摘要。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @return 产物类引用摘要列表
   */
  List<WorkRefSummary> outputFacts(String ownerId, String conversationId);

  /**
   * 在租约保护下登记当前任务读取到的正式知识文档及修订。
   *
   * @param lease 当前运行租约
   * @param documentId 知识文档标识
   * @param title 文档标题
   * @param revision 文档修订号
   */
  void recordRead(RunLease lease, String documentId, String title, long revision);

  /**
   * 查询指定任务与目标修订已冻结的会话历史与可见引用快照。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   * @return 冻结上下文快照，首次执行时返回空
   */
  Optional<FrozenConversationContext> frozen(String ownerId, String taskId, long goalRevision);

  /**
   * 为指定任务与目标修订幂等写入冻结的会话历史与可见短引用快照。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   * @param context 待冻结的上下文快照
   */
  void freeze(String ownerId, String taskId, long goalRevision, FrozenConversationContext context);
}
