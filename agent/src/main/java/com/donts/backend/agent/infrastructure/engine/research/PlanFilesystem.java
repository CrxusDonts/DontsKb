package com.donts.backend.agent.infrastructure.engine.research;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.harness.agent.filesystem.AbstractFilesystem;
import io.agentscope.harness.agent.filesystem.model.EditResult;
import io.agentscope.harness.agent.filesystem.model.FileData;
import io.agentscope.harness.agent.filesystem.model.FileDownloadResponse;
import io.agentscope.harness.agent.filesystem.model.FileUploadResponse;
import io.agentscope.harness.agent.filesystem.model.GlobResult;
import io.agentscope.harness.agent.filesystem.model.GrepResult;
import io.agentscope.harness.agent.filesystem.model.LsResult;
import io.agentscope.harness.agent.filesystem.model.ReadResult;
import io.agentscope.harness.agent.filesystem.model.WriteResult;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Map.Entry;
import lombok.RequiredArgsConstructor;

/**
 * 只允许框架计划对象；从不接触宿主机文件系统。
 */
@RequiredArgsConstructor
public class PlanFilesystem implements AbstractFilesystem {
  /**
   * 当前协议中表示拒绝访问或未获授权的稳定编码。
   */
  private static final String DENIED = "denied";

  /**
   * 权威任务存储，负责租约隔离、执行预算及任务进度。
   */
  private final TaskStore tasks;

  /**
   * 当前执行的可信身份、目标修订与租约边界。
   */
  private final ExecutionLease lease;

  private boolean valid(RuntimeContext ctx, String path) {
    return ctx != null
        && lease.ownerId().equals(ctx.getUserId())
        && lease.runId().equals(ctx.getSessionId())
        && ("plans/PLAN.md".equals(path) || "/plans/PLAN.md".equals(path));
  }

  public ReadResult read(RuntimeContext ctx, String path, int offset, int limit) {
    if (!valid(ctx, path)) {
      return ReadResult.fail("not_found");
    }
    String plan =
        tasks.snapshot(lease.ownerId(), lease.conversationId()).tasks().stream()
            .filter(t -> t.id().equals(lease.taskId()))
            .findFirst()
            .orElseThrow()
            .plan();
    return ReadResult.success(FileData.create(plan));
  }

  public List<FileUploadResponse> uploadFiles(
      RuntimeContext ctx, List<Map.Entry<String, byte[]>> files) {
    // 只接受当前owner/run的单个计划对象，拒绝宿主路径和批量文件操作。
    if (files.size() != 1 || !valid(ctx, files.getFirst().getKey())) {
      throw new IllegalArgumentException("Unsupported plan object");
    }
    Entry<String, byte[]> entry = files.getFirst();
    tasks.plan(lease, new String(entry.getValue(), StandardCharsets.UTF_8));
    return List.of(FileUploadResponse.success(entry.getKey()));
  }

  public WriteResult write(RuntimeContext c, String p, String body) {
    if (!valid(c, p)) {
      return WriteResult.fail(DENIED);
    }
    tasks.plan(lease, body);
    return WriteResult.ok(p);
  }

  public boolean exists(RuntimeContext c, String p) {
    return valid(c, p);
  }

  public LsResult ls(RuntimeContext c, String p) {
    return LsResult.fail(DENIED);
  }

  public EditResult edit(RuntimeContext c, String p, String old, String next, boolean all) {
    return EditResult.fail(DENIED);
  }

  public GrepResult grep(RuntimeContext c, String q, String p, String glob) {
    return GrepResult.fail(DENIED);
  }

  public GlobResult glob(RuntimeContext c, String glob, String p) {
    return GlobResult.fail(DENIED);
  }

  public List<FileDownloadResponse> downloadFiles(RuntimeContext c, List<String> paths) {
    return paths.stream().map(p -> FileDownloadResponse.fail(p, DENIED)).toList();
  }

  public WriteResult delete(RuntimeContext c, String p) {
    return WriteResult.fail(DENIED);
  }

  public WriteResult move(RuntimeContext c, String from, String to) {
    return WriteResult.fail(DENIED);
  }
}
