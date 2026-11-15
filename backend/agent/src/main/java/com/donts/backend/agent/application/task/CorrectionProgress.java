package com.donts.backend.agent.application.task;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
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

  public boolean observe(
      ExecutionLease lease,
      String objectKind,
      String objectId,
      String sourceHash,
      String diagnosticsHash,
      String attemptKey) {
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
    return fence.fenced(
            lease,
            () ->
                store.observe(lease, objectKind, objectId, sourceHash, diagnosticsHash, attemptKey))
        >= 3;
  }
}
