package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/** 在调用方事务内写入一次，重放必须与原快照一致。 */
@Repository
@RequiredArgsConstructor
public class MybatisCapabilityStore implements CapabilityStore {
  /** 只提供插入及按归属读取。 */
  private final CapabilityMapper mapper;

  @Override
  public void insert(String ownerId, CapabilitySnapshot snapshot) {
    mapper.insert(ownerId, snapshot.taskId(), JsonUtils.toJson(snapshot));
    if (!find(ownerId, snapshot.taskId()).filter(snapshot::equals).isPresent()) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  @Override
  public Optional<CapabilitySnapshot> find(String ownerId, String taskId) {
    return Optional.ofNullable(mapper.find(ownerId, taskId))
        .map(json -> JsonUtils.fromJson(json, CapabilitySnapshot.class));
  }
}
