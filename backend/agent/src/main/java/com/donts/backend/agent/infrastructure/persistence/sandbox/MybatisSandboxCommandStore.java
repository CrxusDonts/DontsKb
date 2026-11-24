package com.donts.backend.agent.infrastructure.persistence.sandbox;

import com.donts.backend.agent.application.sandbox.dto.SandboxCommand;
import com.donts.backend.agent.application.sandbox.port.SandboxCommandStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.common.json.JsonUtils;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/**
 * SQL行映射；命令结果只是执行事实，不提交作品或业务写入。
 */
@Repository
@RequiredArgsConstructor
public class MybatisSandboxCommandStore implements SandboxCommandStore {
  /**
   * 原调用持久化。
   */
  private final SandboxCommandMapper mapper;

  @Override
  public List<SandboxCommand> run(String owner, String run) {
    return mapper.run(owner, run).stream()
        .map(s -> JsonUtils.fromJson(s, SandboxCommand.class))
        .toList();
  }

  @Override
  public List<SandboxCommand> goal(String owner, String task, long revision, int offset) {
    return mapper.goal(owner, task, revision, offset).stream()
        .map(s -> JsonUtils.fromJson(s, SandboxCommand.class))
        .toList();
  }

  @Override
  public Optional<SandboxCommand> find(String owner, String task, long revision, String call) {
    return Optional.ofNullable(mapper.find(owner, task, revision, call))
        .map(s -> JsonUtils.fromJson(s, SandboxCommand.class));
  }

  @Override
  public void insert(RunLease lease, String sandbox, SandboxCommand c) {
    mapper.insert(
        lease.ownerId(),
        lease.taskId(),
        lease.goalRevision(),
        c.callId(),
        sandbox,
        c.inputHash(),
        c.state(),
        JsonUtils.toJson(c));
  }

  @Override
  public void save(RunLease lease, String sandbox, SandboxCommand c) {
    mapper.save(
        lease.ownerId(),
        lease.taskId(),
        lease.goalRevision(),
        c.callId(),
        sandbox,
        c.inputHash(),
        c.state(),
        JsonUtils.toJson(c));
  }
}
