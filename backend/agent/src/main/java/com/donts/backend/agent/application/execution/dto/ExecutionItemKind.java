package com.donts.backend.agent.application.execution.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 执行时间线条目的类型枚举。
 */
@Getter
@RequiredArgsConstructor
public enum ExecutionItemKind {
  /**
   * 一次具体的工具调用及其观察结果。
   */
  TOOL("tool", "工具调用"),

  /**
   * 模型在执行过程中生成的响应消息片段。
   */
  MESSAGE("message", "模型消息"),

  /**
   * 任务执行期间由系统自动触发的上下文压缩交接节点。
   */
  COMPACTION("compaction", "上下文压缩");

  /**
   * 持久化字段与公开协议沿用的稳定小写编码。
   */
  private final String code;

  /**
   * 条目类型的中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码解析执行条目类型，未匹配时抛出业务异常。
   *
   * @param code 条目类型编码
   * @return 解析后的条目类型枚举
   */
  public static ExecutionItemKind fromCode(String code) {
    return findByCode(code).orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
  }

  /**
   * 按稳定编码查找匹配的条目类型枚举。
   *
   * @param code 条目类型编码
   * @return 匹配的条目类型枚举，未匹配时返回空
   */
  public static Optional<ExecutionItemKind> findByCode(String code) {
    for (ExecutionItemKind value : values()) {
      if (value.code.equals(code)) {
        return Optional.of(value);
      }
    }
    return Optional.empty();
  }
}
