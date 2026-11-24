package com.donts.backend.agent.infrastructure.persistence.content;

import com.donts.backend.agent.application.content.dto.ModelToolCall;
import com.donts.backend.agent.application.content.port.ModelToolCallStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisModelToolCallStore implements ModelToolCallStore {
  /** 调用指纹 SQL 映射。 */
  private final ModelToolCallMapper mapper;

  @Override
  public void insert(RunLease lease, String call, ModelToolCall value) {
    mapper.insert(lease, call, value);
  }

  @Override
  public Optional<ModelToolCall> find(RunLease lease, String call) {
    return Optional.ofNullable(mapper.find(lease, call));
  }
}
