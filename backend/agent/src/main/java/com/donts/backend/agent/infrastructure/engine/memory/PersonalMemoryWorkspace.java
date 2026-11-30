package com.donts.backend.agent.infrastructure.engine.memory;

import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.harness.agent.workspace.WorkspaceManager;
import java.nio.file.Path;
import java.util.List;

/**
 * Native Memory工具的只读虚拟工作区。覆盖Memory工具使用的读取入口，不打开SQLite或宿主文件。
 */
public final class PersonalMemoryWorkspace extends WorkspaceManager {
  /** 唯一允许投影的记忆文件。 */
  private static final String MEMORY_FILE = "MEMORY.md";

  /**
   * 读取已确认的个人记忆。
   */
  private final PersonalMemoryStore memories;

  /**
   * 从执行租约传入的可信账号标识。
   */
  private final RunLease lease;

  /** 同会话冻结的上轮目标，仅用于作用域读取。 */
  private final String previousGoal;

  public PersonalMemoryWorkspace(
      PersonalMemoryStore memories, RunLease lease, String previousGoal) {
    super(Path.of("/dontskb-agent-virtual-memory"), null, null);
    this.memories = memories;
    this.lease = lease;
    this.previousGoal = previousGoal;
  }

  @Override
  public List<String> listMemoryFilePaths(RuntimeContext c) {
    return c != null && lease.ownerId().equals(c.getUserId()) ? List.of(MEMORY_FILE) : List.of();
  }

  @Override
  public String readMemoryFileUtf8(RuntimeContext c, String path) {
    return c != null && lease.ownerId().equals(c.getUserId()) && MEMORY_FILE.equals(path)
        ? memories.recall(lease, previousGoal)
        : "";
  }

  @Override
  public void appendMemoryFileUtf8(RuntimeContext context, String path, String content) {
    throw new UnsupportedOperationException("Read-only personal memory projection");
  }

  @Override
  public void writeMemoryFileUtf8(RuntimeContext context, String path, String content) {
    throw new UnsupportedOperationException("Read-only personal memory projection");
  }

  @Override
  public String readManagedWorkspaceFileUtf8(RuntimeContext c, String path) {
    return readMemoryFileUtf8(c, path);
  }
}
