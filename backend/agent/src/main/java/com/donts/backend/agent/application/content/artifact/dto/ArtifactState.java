package com.donts.backend.agent.application.content.artifact.dto;

import lombok.*;

/**
 * 作品账本状态；READY不等于正式文章已写入。
 */
@Getter
@RequiredArgsConstructor
public enum ArtifactState {
  /**
   * 尚在校验/渲染/核实上传。
   */
  PREPARING("preparing", "准备中"),
  /**
   * 可修正内容错误。
   */
  INVALID("needs_correction", "需修正"),
  /**
   * 不可变资产及完整预览已核实。
   */
  READY("ready", "已就绪"),
  /**
   * 正式文章事务已绑定。
   */
  BOUND("bound", "已写入"),
  /**
   * 修复次数耗尽。
   */
  STOPPED("repair_stopped", "已停止"),
  /**
   * 环境缺项，不消费内容重试。
   */
  UNAVAILABLE("unavailable", "不可用"),
  /** 显式放弃未绑定作品。 */
  ABANDONED("abandoned", "已放弃");

  /**
   * 协议编码。
   */
  private final String code;

  /**
   * 业务说明。
   */
  private final String desc;
}
