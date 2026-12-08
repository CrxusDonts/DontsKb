package com.donts.backend.agent.application.sandbox.port;

import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.task.dto.TaskView;
import java.util.*;

/**
 * 运行账本、owner槽与加密状态的持久化边界。
 */
public interface SandboxStore {
  void activate(String owner, String task, String template);

  OptionalLong claimCleanup(String id);

  long remainingMillis(String owner, String task);

  void admit(String owner, String task, ExecutionInputs options, String template);

  ExecutionInputs options(String owner, String task);

  String template(String owner, String task);

  int epoch(String owner, String task);

  Optional<SandboxRun> activeOwner(String owner);

  Optional<SandboxRun> find(String owner, String id);

  Optional<SandboxRun> latest(String owner, String task);

  void insert(SandboxRun run);

  boolean save(SandboxRun run, long expectedRevision);

  List<SandboxRun> cleanupCandidates();

  default Optional<TaskView> task(String owner, String task) {
    return Optional.empty();
  }

  default boolean isTaskSuperseded(String ownerId, String taskId) {
    return false;
  }
}
