package com.donts.backend.agent.application.sandbox.port;

import com.donts.backend.agent.application.sandbox.dto.SandboxCommand;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.List;
import java.util.Optional;

/**
 * 命令派发事实与原调用回放，跨JVM不重跑未知操作。
 */
public interface SandboxCommandStore {
  List<SandboxCommand> run(String owner, String sandboxRun);

  /** 每页最多80条；按稳定创建顺序遍历，不截断整个目标历史。 */
  List<SandboxCommand> goal(String owner, String task, long goalRevision, int offset);

  Optional<SandboxCommand> find(String owner, String task, long goalRevision, String callId);

  void insert(ExecutionLease lease, String sandboxRun, SandboxCommand command);

  void save(ExecutionLease lease, String sandboxRun, SandboxCommand command);
}
