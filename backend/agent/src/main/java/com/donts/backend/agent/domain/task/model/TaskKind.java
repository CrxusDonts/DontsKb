package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 服务端认可的任务类型，当前统一收敛为个人助手单轨模型。
 */
@Getter
@RequiredArgsConstructor
public enum TaskKind {
  /**
   * 个人助手使用全部受控工具，由模型决定执行步骤。
   */
  AGENT("agent", "个人助手");

  /**
   * 公开接口与存储沿用的稳定字符串编码。
   */
  private final String code;

  /**
   * 任务类型的中文含义，不参与权限或流程判断。
   */
  private final String desc;

  public static TaskKind fromCode(String code) {
    for (TaskKind kind : values()) {
      if (kind.code.equals(code)) {
        return kind;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
