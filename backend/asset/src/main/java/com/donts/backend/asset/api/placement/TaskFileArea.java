package com.donts.backend.asset.api.placement;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/** 任务材料与临时执行目录。 */
@Getter
@RequiredArgsConstructor
public enum TaskFileArea {
  /**
   * 任务冻结的只读输入材料。
   */
  INPUTS("inputs", "冻结输入"),

  /**
   * 任务工作区自动采集或主动发布的不可变产物。
   */
  OUTPUTS("outputs", "任务工作区产物"),

  /**
   * 任务单次沙箱临时运行产物。
   */
  RUNS("runs", "临时运行"),

  /**
   * 工作区检查点临时归档。
   */
  SNAPSHOTS("snapshots", "工作区检查点");

  /** 稳定目录。 */
  private final String code;

  /** 展示说明。 */
  private final String desc;
}
