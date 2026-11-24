package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 会话内可引用工作对象的稳定类型枚举。
 */
@Getter
@RequiredArgsConstructor
public enum WorkRefType {
  /**
   * 冻结在某次任务中的研究或文档材料。
   */
  MATERIAL("material", "冻结材料", "m"),

  /**
   * 知识库正式文档页面。
   */
  DOCUMENT("document", "知识文档", "d"),

  /**
   * 收集模块卡片条目。
   */
  CAPTURE("capture", "收集卡片", "c"),

  /**
   * 工作区发布或采集的文件产物。
   */
  OUTPUT("output", "工作区产物", "o"),

  /**
   * 审批或用户澄清提案。
   */
  PROPOSAL("proposal", "审批提案", "p"),

  /**
   * 会话中的历史或当前任务。
   */
  TASK("task", "会话任务", "t");

  /**
   * 数据库、JSON 与公开契约沿用的稳定小写类型编码。
   */
  private final String code;

  /**
   * 引用类型的中文说明。
   */
  private final String desc;

  /**
   * 模型可见短句柄的稳定字母前缀。
   */
  private final String handlePrefix;

  /**
   * 按稳定编码解析引用类型；未知编码按非法输入拒绝。
   *
   * @param code 引用类型编码
   * @return 对应的引用类型枚举
   */
  public static WorkRefType fromCode(String code) {
    for (WorkRefType type : values()) {
      if (type.code.equals(code)) {
        return type;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
