package com.donts.backend.agent.application.task.port;

/**
 * 进程内活跃派生子任务的取消信号通知端口，用于用户单停后立即中断对应子运行流。
 */
public interface DelegatedRunCancellation {
  /**
   * 向指定子任务发出取消信号；若该子任务当前不在本进程活跃列表中则静默忽略。
   *
   * @param childId 派生子任务 UUID 标识
   */
  void cancel(String childId);
}
