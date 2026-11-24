package com.donts.backend.agent.application.conversation.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 统一会话消息入口受理后的权威分派结果。
 */
@Getter
@RequiredArgsConstructor
public enum PostMessageResolution {
  /**
   * 已生成独立会话答复（如进度/现状回答），未创建或改动任务。
   */
  REPLIED("replied", "直接答复"),

  /**
   * 已创建新的任务（含关联既有产物版本的修改任务）。
   */
  TASK_CREATED("task_created", "已创建任务"),

  /**
   * 已对现有运行中或待批任务追加引导并推进目标修订。
   */
  TASK_STEERED("task_steered", "已引导任务"),

  /**
   * 已恢复现有受阻任务并重新入队。
   */
  TASK_RESUMED("task_resumed", "已恢复任务"),

  /**
   * 目标对象存在歧义，已向用户返回定位澄清问题，未触发写入或任务变更。
   */
  CLARIFICATION_NEEDED("clarification_needed", "需要澄清");

  /**
   * 公开接口沿用的稳定小写编码。
   */
  private final String code;

  /**
   * 分派结果的中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码解析消息分派结果；未知编码按非法输入拒绝。
   *
   * @param code 分派结果编码
   * @return 对应的消息分派结果枚举
   */
  public static PostMessageResolution fromCode(String code) {
    for (PostMessageResolution resolution : values()) {
      if (resolution.code.equals(code)) {
        return resolution;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
