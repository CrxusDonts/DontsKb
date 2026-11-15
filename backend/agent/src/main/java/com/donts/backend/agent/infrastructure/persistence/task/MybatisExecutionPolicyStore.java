package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionSettingsReceipt;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyStore;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisExecutionPolicyStore implements ExecutionPolicyStore {
  /** mapper 的可信配置或持久化入口。 */
  private final ExecutionPolicyMapper mapper;

  public long revision(String owner) {
    return mapper.revision(owner);
  }

  public long lock(String owner) {
    mapper.initialize(owner, JsonUtils.toJson(ExecutionLimits.defaults()));
    return mapper.lock(owner);
  }

  public Optional<ExecutionSettingsReceipt> operation(String owner, String operation) {
    return Optional.ofNullable(mapper.operation(owner, operation))
        .map(json -> JsonUtils.fromJson(json, ExecutionSettingsReceipt.class));
  }

  public void save(String owner, long revision, ExecutionLimits limits) {
    if (mapper.save(owner, revision, JsonUtils.toJson(limits)) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  public void record(String owner, String operation, ExecutionSettingsReceipt receipt) {
    mapper.record(owner, operation, JsonUtils.toJson(receipt));
  }

  public Optional<ExecutionLimits> requested(String owner) {
    return Optional.ofNullable(mapper.requested(owner))
        .map(json -> JsonUtils.fromJson(json, ExecutionLimits.class));
  }

  public void insert(ExecutionPolicySnapshot snapshot) {
    mapper.insert(
        snapshot.ownerId(), snapshot.taskId(), snapshot.budgetEpoch(), JsonUtils.toJson(snapshot));
  }

  public Optional<ExecutionPolicySnapshot> find(String owner, String task, int epoch) {
    return Optional.ofNullable(mapper.find(owner, task, epoch))
        .map(json -> JsonUtils.fromJson(json, ExecutionPolicySnapshot.class));
  }
}
