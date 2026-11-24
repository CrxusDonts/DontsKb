package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.task.dto.RunLease;
import java.util.function.Supplier;

/**
 * 持久化租约围栏端口；统一固定“先会话锁、再任务/运行隔离令牌校验”的事务执行边界。
 * 跨多步且必须与租约同事务原子提交的操作通过本端口组合，避免端口多重继承。
 */
public interface TaskFence {
  /**
   * 在会话锁与运行租约校验保护下执行原子回调；失租或目标修订已漂移时抛出 AGENT_LEASE_LOST。
   *
   * @param lease 当前运行持有的可信租约
   * @param work 必须在租约有效期内同事务执行的持久化逻辑
   * @param <T> 回调返回值类型
   * @return 回调执行结果
   */
  <T> T fenced(RunLease lease, Supplier<T> work);

  /**
   * 仅校验并锁定当前会话及运行租约，供同一事务内的相邻持久化组件复用。
   *
   * @param lease 当前运行持有的可信租约
   */
  void assertActive(RunLease lease);
}
