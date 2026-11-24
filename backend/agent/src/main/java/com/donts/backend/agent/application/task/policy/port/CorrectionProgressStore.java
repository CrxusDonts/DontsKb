package com.donts.backend.agent.application.task.policy.port;

import com.donts.backend.agent.application.task.dto.RunLease;

/**
 * 同一目标修订下的纠错重复尝试计数存储端口。
 */
public interface CorrectionProgressStore {
  /**
   * 记录一次对象校验观察并返回同一来源与诊断指纹的连续出现次数。
   *
   * @param lease 当前运行租约
   * @param objectKind 对象类别
   * @param objectId 对象标识
   * @param sourceHash 来源摘要
   * @param diagnosticsHash 诊断结果摘要
   * @param attemptKey 幂等尝试键
   * @return 连续重复次数
   */
  int observe(
      RunLease lease,
      String objectKind,
      String objectId,
      String sourceHash,
      String diagnosticsHash,
      String attemptKey);
}
