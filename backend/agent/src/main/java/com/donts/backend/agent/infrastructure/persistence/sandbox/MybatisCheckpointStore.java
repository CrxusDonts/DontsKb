package com.donts.backend.agent.infrastructure.persistence.sandbox;

import com.donts.backend.agent.application.sandbox.dto.CheckpointView;
import com.donts.backend.agent.application.sandbox.port.CheckpointStore;
import com.donts.backend.common.json.JsonUtils;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/**
 * 仅做检查点行映射；可恢复判定在应用层。
 */
@Repository
@RequiredArgsConstructor
public class MybatisCheckpointStore implements CheckpointStore {
  /**
   * 短事务SQL。
   */
  private final CheckpointMapper mapper;

  public Optional<CheckpointView> operation(String owner, String task, String operation) {
    return read(mapper.operation(owner, task, operation));
  }

  public Optional<CheckpointView> find(String owner, String id) {
    return read(mapper.find(owner, id));
  }

  public Optional<CheckpointView> latest(String owner, String task, long revision) {
    return read(mapper.latest(owner, task, revision));
  }

  public void insert(CheckpointView view) {
    mapper.insert(
        view.id(),
        view.ownerId(),
        view.taskId(),
        view.sandboxRunId(),
        view.goalRevision(),
        view.operationId(),
        view.state(),
        view.expiresAt(),
        JsonUtils.toJson(view));
  }

  public void save(CheckpointView view) {
    mapper.save(
        view.ownerId(),
        view.id(),
        view.temporaryObjectId(),
        view.state(),
        view.expiresAt(),
        JsonUtils.toJson(view));
  }

  public List<CheckpointView> expired() {
    return mapper.expired().stream().map(s -> JsonUtils.fromJson(s, CheckpointView.class)).toList();
  }

  public boolean claimExpiration(CheckpointView view) {
    return mapper.claimExpiration(view.ownerId(), view.taskId(), view.id()) == 1;
  }

  public void deferExpiration(CheckpointView view) {
    mapper.deferExpiration(view.ownerId(), view.id());
  }

  private Optional<CheckpointView> read(String data) {
    return Optional.ofNullable(data).map(s -> JsonUtils.fromJson(s, CheckpointView.class));
  }
}
