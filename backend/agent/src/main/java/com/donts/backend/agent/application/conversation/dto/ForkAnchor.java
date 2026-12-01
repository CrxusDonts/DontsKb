package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 标识服务端已持久化的会话消息、任务目标修订、已提交回答或闭合模型消息。
 *
 * @param kind 稳定锚点类别
 * @param id 消息或任务标识
 * @param goalRevision 仅目标和正式回答要求的目标修订号
 */
public record ForkAnchor(String kind, String id, Long goalRevision) {
  public void validate() {
    if (kind == null || id == null || id.isBlank() || id.length() > 64) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    boolean revisionRequired =
        switch (kind) {
          case "task_goal", "task_answer" -> true;
          case "message", "task_message" -> false;
          default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
        };
    if (revisionRequired != (goalRevision != null) || (goalRevision != null && goalRevision < 1)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
