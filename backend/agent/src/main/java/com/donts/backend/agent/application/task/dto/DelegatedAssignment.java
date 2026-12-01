package com.donts.backend.agent.application.task.dto;

/**
 * 从父任务发起的独立调研分工。
 *
 * @param goal 本项分工的可展示目标
 * @param context 仅供派生执行使用的上下文
 */
public record DelegatedAssignment(String goal, String context) {
  @Override
  public String toString() {
    return "DelegatedAssignment[redacted]";
  }
}
