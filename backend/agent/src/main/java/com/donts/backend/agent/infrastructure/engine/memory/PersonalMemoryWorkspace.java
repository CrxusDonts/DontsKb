package com.donts.backend.agent.infrastructure.engine.memory;

import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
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
  private final String owner;

  public PersonalMemoryWorkspace(PersonalMemoryStore memories, String owner) {
    super(Path.of("/dontskb-agent-virtual-memory"), null, null);
    this.memories = memories;
    this.owner = owner;
  }

  @Override
  public List<String> listMemoryFilePaths(RuntimeContext c) {
    return c != null && owner.equals(c.getUserId()) ? List.of(MEMORY_FILE) : List.of();
  }

  @Override
  public String readMemoryFileUtf8(RuntimeContext c, String path) {
    return c != null && owner.equals(c.getUserId()) && MEMORY_FILE.equals(path)
        ? memories.context(owner)
        : "";
  }

  @Override
  public String readManagedWorkspaceFileUtf8(RuntimeContext c, String path) {
    return c != null && owner.equals(c.getUserId()) && MEMORY_FILE.equals(path)
        ? memories.context(owner)
        : "";
  }
}
