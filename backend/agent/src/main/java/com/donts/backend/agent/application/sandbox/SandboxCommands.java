package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxCommandStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.common.error.*;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/**
 * 未派发拒绝没有unknown事实；已派发只能回放原结果或等待核实。
 */
@Service
@RequiredArgsConstructor
public class SandboxCommands {
  /**
   * 工具预算已在中间件预留，派发记录仍须原围栏事务。
   */
  private final TaskFence tasks;

  /**
   * 命令原调用账本。
   */
  private final SandboxCommandStore store;

  /**
   * 快照准备在围栏事务外；已存在的调用直接走原账本，不以旧 before 快照覆盖当前字节。
   */
  public SandboxCommand begin(
      ExecutionLease lease, String sandbox, String call, String hash, Runnable beforeDispatch) {
    return begin(lease, sandbox, call, hash, null, null, beforeDispatch);
  }

  public SandboxCommand begin(
      ExecutionLease lease,
      String sandbox,
      String call,
      String hash,
      String command,
      java.time.Instant startedAt,
      Runnable beforeDispatch) {
    Optional<SandboxCommand> existing =
        tasks.fenced(
            lease, () -> store.find(lease.ownerId(), lease.taskId(), lease.goalRevision(), call));
    if (existing.isEmpty()) {
      beforeDispatch.run();
    }
    return begin(lease, sandbox, call, hash, command, startedAt);
  }

  public SandboxCommand begin(ExecutionLease lease, String sandbox, String call, String hash) {
    return begin(lease, sandbox, call, hash, null, null);
  }

  public SandboxCommand begin(
      ExecutionLease lease,
      String sandbox,
      String call,
      String hash,
      String command,
      java.time.Instant startedAt) {
    if (call == null || call.isBlank() || call.length() > 200) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return tasks.fenced(
        lease,
        () -> {
          Optional<SandboxCommand> existing =
              store.find(lease.ownerId(), lease.taskId(), lease.goalRevision(), call);
          if (existing.isPresent()) {
            SandboxCommand record = existing.get();
            if (!record.inputHash().equals(hash)) {
              throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
            }
            if (record.exitCode() == null) {
              throw new SandboxFailure(SandboxFailureCode.SANDBOX_COMMAND_UNKNOWN);
            }
            return record;
          }
          SandboxCommand dispatched =
              SandboxCommand.builder()
                  .callId(call)
                  .inputHash(hash)
                  .state(SandboxCommandState.DISPATCHED.getCode())
                  .command(command)
                  .startedAt(startedAt)
                  .build();
          store.insert(lease, sandbox, dispatched);
          return dispatched;
        });
  }

  public void finish(ExecutionLease lease, String sandbox, SandboxCommand received) {
    SandboxCommand original =
        store
            .find(lease.ownerId(), lease.taskId(), lease.goalRevision(), received.callId())
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (!original.inputHash().equals(received.inputHash())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (original.exitCode() == null) {
      store.save(lease, sandbox, received);
    }
  }
}
