package com.donts.backend.agent.application.material.port;

import com.donts.backend.agent.application.material.dto.StoredExecutionResult;
import com.donts.backend.agent.application.task.dto.RunLease;
import java.util.Optional;

/** 执行结果记录；所有方法以租约围栏约束任务与目标修订。 */
public interface ExecutionResultStore {
  /**
   * 按工具调用标识查询当前租约已落库的不可变执行结果。
   *
   * @param lease 当前运行租约
   * @param callId 工具调用标识
   * @return 既有结果记录，不存在时返回空
   */
  Optional<StoredExecutionResult> byCall(RunLease lease, String callId);

  /**
   * 按不透明引用标识查找当前租约下的不可变执行结果。
   *
   * @param lease 当前运行租约
   * @param ref 不透明结果引用标识
   * @return 匹配的结果记录，不存在时返回空
   */
  Optional<StoredExecutionResult> find(RunLease lease, String ref);

  /**
   * 按可信账号、任务标识与目标修订只读查询历史不可变执行结果（不要求活跃运行租约）。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param goalRevision 目标修订
   * @param ref 不透明结果引用标识
   * @return 匹配的结果记录，不存在或无权访问时返回空
   */
  Optional<StoredExecutionResult> findOwned(
      String ownerId, String taskId, long goalRevision, String ref);

  /**
   * 在租约围栏内幂等插入不可变执行结果记录。
   *
   * @param lease 当前运行租约
   * @param result 待插入的执行结果记录
   * @return 已落库的执行结果记录
   */
  StoredExecutionResult insert(RunLease lease, StoredExecutionResult result);
}
