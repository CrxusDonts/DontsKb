package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Arrays;
import java.util.List;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 服务端认可的任务类型，公开协议继续传输既有稳定编码。
 */
@Getter
@RequiredArgsConstructor
public enum TaskKind {
  /** 首次执行时由模型判断，不能直接进入工具或完成策略。 */
  AUTO("auto", "自动判断"),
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

  public static List<TaskKind> resolvable() {
    return Arrays.stream(values()).filter(kind -> kind != AUTO).toList();
  }

  public static TaskKind requireResolved(String code) {
    TaskKind kind = fromCode(code);
    if (kind == AUTO) {
      throw new IllegalStateException("Task kind auto must be resolved before execution");
    }
    return kind;
  }

  public static TaskKind fromCode(String code) {
    for (TaskKind kind : values()) {
      if (kind.code.equals(code)) {
        return kind;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
