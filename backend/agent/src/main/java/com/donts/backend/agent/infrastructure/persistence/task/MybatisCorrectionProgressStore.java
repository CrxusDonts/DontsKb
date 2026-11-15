package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.policy.port.CorrectionProgressStore;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisCorrectionProgressStore implements CorrectionProgressStore {
  /** mapper 的可信配置或持久化入口。 */
  private final CorrectionProgressMapper mapper;

  public int observe(
      ExecutionLease lease,
      String kind,
      String id,
      String source,
      String diagnostics,
      String attempt) {
    CorrectionObservationRow previous = mapper.find(lease, kind, id, attempt);
    if (previous != null) {
      if (!previous.sourceHash().equals(source)
          || !previous.diagnosticsHash().equals(diagnostics)) {
        throw new com.donts.backend.common.error.BusinessException(
            com.donts.backend.common.error.ErrorCode.OPERATION_CONFLICT);
      }
      return previous.consecutive();
    }
    Integer value = mapper.observe(lease, kind, id, source, diagnostics);
    if (value == null) {
      throw new IllegalStateException("Correction progress owner mismatch");
    }
    mapper.insert(lease, kind, id, attempt, source, diagnostics, value);
    return value;
  }
}
