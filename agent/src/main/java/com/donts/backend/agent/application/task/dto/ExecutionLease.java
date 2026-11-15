package com.donts.backend.agent.application.task.dto;

import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Builder;

/**
 * 执行者持有的可信任务上下文与持久化租约。
 *
 * @param runId          本次执行运行标识
 * @param taskId         所属任务标识
 * @param conversationId 所属会话标识
 * @param ownerId        可信执行身份所对应的账号标识
 * @param sessionDigest  原始授权会话的不可逆摘要，不是会话凭据
 * @param fencing        持久化租约的隔离令牌，拒绝失租执行者写入
 * @param goal           当前执行目标
 * @param goalRevision   目标修订号，防止旧目标结果覆盖新目标
 * @param modelId        固定到本次任务的模型标识
 * @param modelVersion   固定到本次任务的模型部署版本
 * @param history        执行开始时冻结的完整历史问答窗口
 * @param kind           任务类型枚举
 * @param previousOutput 恢复前的模型输出，可为空
 * @param workingSet 本目标冻结的只读事实
 * @param policy policy 的值
 */
@Builder(toBuilder = true)
public record ExecutionLease(
    String runId,
    String taskId,
    String conversationId,
    String ownerId,
    String sessionDigest,
    long fencing,
    String goal,
    long goalRevision,
    String modelId,
    String modelVersion,
    HistoryWindow history,
    TaskKind kind,
    String previousOutput,
    ExecutionPolicySnapshot policy,
    com.donts.backend.agent.application.conversation.dto.ConversationContextSnapshot workingSet) {
  /**
   * 获取必填的任务类型；若租约缺失任务类型则按非法输入拒绝。
   *
   * @return 当前租约关联的任务类型
   */
  public TaskKind requireKind() {
    if (kind == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return kind;
  }
}
