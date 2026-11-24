package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.policy.port.CorrectionProgressStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/**
 * 同目标修订下对象纠错进度计数适配器。
 */
@Repository
@RequiredArgsConstructor
public class MybatisCorrectionProgressStore implements CorrectionProgressStore {
  /** 纠错观察持久化 Mapper。 */
  private final CorrectionProgressMapper mapper;

  @Override
  public int observe(
      RunLease lease, String kind, String id, String source, String diagnostics, String attempt) {
    CorrectionObservationRow previous = mapper.find(lease, kind, id, attempt);
    if (previous != null) {
      if (!previous.sourceHash().equals(source)
          || !previous.diagnosticsHash().equals(diagnostics)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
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
