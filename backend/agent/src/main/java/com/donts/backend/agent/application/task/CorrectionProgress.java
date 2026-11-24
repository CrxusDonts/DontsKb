package com.donts.backend.agent.application.task;

import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.policy.port.CorrectionProgressStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 对服务器验证内容的连续相同诊断计数；不接受模型的进展声明。 */
@Component
@RequiredArgsConstructor
public class CorrectionProgress {
  /** store 的可信配置或持久化入口。 */
  private final CorrectionProgressStore store;

  /** fence 的可信配置或持久化入口。 */
  private final TaskFence fence;

  /**
   * 在租约围栏内记录一次由服务端验证产出的诊断指纹，连续 3 次无进展时返回 true。
   *
   * @param lease 当前运行租约
   * @param objectKind 对象类型（document 或 artifact）
   * @param objectId 对象标识
   * @param sourceHash 来源内容 SHA-256 摘要
   * @param diagnosticsHash 诊断内容 SHA-256 摘要
   * @param attemptKey 本次尝试幂等键
   * @return 若连续无进展达到上限返回 true
   */
  public boolean observe(
      RunLease lease,
      String objectKind,
      String objectId,
      String sourceHash,
      String diagnosticsHash,
      String attemptKey) {
    // 1. 校验对象类型与 SHA-256 指纹格式，拒绝伪造或越界输入。
    if (!Set.of("document", "artifact").contains(objectKind)
        || objectId == null
        || objectId.isBlank()
        || objectId.length() > 200
        || sourceHash == null
        || !sourceHash.matches("[0-9a-f]{64}")
        || diagnosticsHash == null
        || !diagnosticsHash.matches("[0-9a-f]{64}")
        || attemptKey == null
        || attemptKey.isBlank()
        || attemptKey.length() > 200) {
      throw new IllegalArgumentException("Invalid correction fingerprint");
    }
    // 2. 在会话锁与租约围栏内累加诊断计数，达到三次即触发停止阈值。
    return fence.fenced(
            lease,
            () ->
                store.observe(lease, objectKind, objectId, sourceHash, diagnosticsHash, attemptKey))
        >= 3;
  }
}
