package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 服务端认可的任务类型，公开协议继续传输既有稳定编码。
 */
@Getter
@RequiredArgsConstructor
public enum TaskKind {
  /**
   * 新任务使用全部受控工具，由模型决定执行步骤。
   */
  AGENT("agent", "个人助手"),
  /**
   * 无上下文材料的普通问答。
   */
  ANSWER("answer", "普通问答"),
  /**
   * 基于冻结材料开展研究并校验来源。
   */
  RESEARCH("research", "材料研究"),
  /**
   * 生成待用户批准的正文编辑提案。
   */
  EDIT("edit", "正文编辑"),
  /**
   * 生成收集条目并遵循收集授权。
   */
  COLLECT("collect", "收集条目"),
  /**
   * 通过审批执行外部 MCP 操作。
   */
  ACTION("action", "外部操作");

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
