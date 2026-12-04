package com.donts.backend.agent.application.task.dto;

/**
 * 从父任务发起的独立调研分工。
 *
 * @param goal 本项分工的可展示目标
 * @param context 仅供派生执行使用的背景材料，可为空
 * @param role 子 Agent 角色短标签（1～40 字符），可为空
 */
public record DelegatedAssignment(String goal, String context, String role) {
  /**
   * 兼容省略角色短标签的分工构造入口。
   *
   * @param goal 本项分工的可展示目标
   * @param context 仅供派生执行使用的背景材料，可为空
   */
  public DelegatedAssignment(String goal, String context) {
    this(goal, context, null);
  }

  @Override
  public String toString() {
    return "DelegatedAssignment[redacted]";
  }
}
