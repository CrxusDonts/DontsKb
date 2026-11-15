package com.donts.backend.agent.application.content.dto;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 候选不是批准；状态由当前目标修订下的持久记录决定。
 */
@Getter
@RequiredArgsConstructor
public enum CandidateState {
  /**
   * 输入无效，尚可有限修正。
   */
  INVALID("needs_correction", "需要修正"),
  /**
   * 已校验，尚未请求批准。
   */
  READY("ready", "候选就绪"),
  /**
   * 修正次数或重复错误已触发停止。
   */
  STOPPED("repair_stopped", "修正已停止"),
  /**
   * 已绑定正式产品提案，模型不可原地修改。
   */
  SUBMITTED("awaiting_approval", "已提交批准"),

  /** 显式放弃，保留历史与原因。 */
  ABANDONED("abandoned", "已放弃");

  /**
   * 工具协议稳定编码。
   */
  private final String code;

  /**
   * 中文状态说明。
   */
  private final String desc;
}
