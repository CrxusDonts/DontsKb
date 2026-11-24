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
   * 仅对相同摘要和长度的旧记录填充分块摘要。
   *
   * @param lease 当前运行租约
   * @param result 原结果记录
   * @param hashes 分块 SHA-256 JSON 数组
   * @return 填充后的结果记录
   */
  StoredExecutionResult initializeChunkHashes(
      RunLease lease, StoredExecutionResult result, String hashes);

  /**
   * 在租约围栏内幂等插入不可变执行结果记录。
   *
   * @param lease 当前运行租约
   * @param result 待插入的执行结果记录
   * @return 已落库的执行结果记录
   */
  StoredExecutionResult insert(RunLease lease, StoredExecutionResult result);
}
