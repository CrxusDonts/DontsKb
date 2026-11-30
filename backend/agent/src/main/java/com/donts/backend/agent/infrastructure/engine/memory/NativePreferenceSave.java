package com.donts.backend.agent.infrastructure.engine.memory;

import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.PreferenceOutcome;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.harness.agent.tool.MemorySaveTool;
import io.agentscope.harness.agent.workspace.WorkspaceManager;
import java.nio.file.Path;
import java.util.function.Function;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** 将 AgentScope 原生记忆工具的主文件追加映射到受控偏好观察。 */
@Component
@RequiredArgsConstructor
public class NativePreferenceSave {
  /** 校验证据并原子提交偏好观察。 */
  private final PersonalMemoryStore memories;

  /** 主文件追加和原生工具结果同时确认；SDK 行为变化时令观察事务回滚。 */
  @Transactional
  public PreferenceOutcome observe(RunLease lease, PreferenceEvidence evidence) {
    RuntimeContext context =
        RuntimeContext.builder().userId(lease.ownerId()).sessionId(lease.runId()).build();
    Function<String, PreferenceOutcome> append =
        content -> {
          if (!evidence.quote().equals(content)) {
            throw new IllegalStateException("Unexpected AgentScope memory append");
          }
          PreferenceEvidence candidate =
              new PreferenceEvidence(
                  evidence.topic(), evidence.scope(), evidence.assertion(), content);
          return memories.observe(lease, candidate);
        };
    try (AppendProjection workspace = new AppendProjection(context, append)) {
      MemorySaveTool tool = new MemorySaveTool(workspace);
      tool.memorySave(context, evidence.quote());
      if (workspace.outcome == null) {
        throw new IllegalStateException("AgentScope did not append personal memory");
      }
      return workspace.outcome;
    }
  }

  /** 单次调用的虚拟工作区，主追加映射到 PostgreSQL，日账副本不会产生宿主文件。 */
  private static final class AppendProjection extends WorkspaceManager {
    /** AgentScope 记忆的主投影文件名。 */
    private static final String MEMORY_FILE = "MEMORY.md";

    /** 绑定可信账号和运行的临时命名空间。 */
    private final RuntimeContext context;

    /** 接收且验证原生工具主追加的应用写入命令。 */
    private final Function<String, PreferenceOutcome> append;

    /** 权威存储回执，用于代替原生文本。 */
    private PreferenceOutcome outcome;

    private AppendProjection(RuntimeContext context, Function<String, PreferenceOutcome> append) {
      super(Path.of("/dontskb-agent-virtual-memory"));
      this.context = context;
      this.append = append;
    }

    @Override
    public void appendMemoryFileUtf8(RuntimeContext runtime, String path, String content) {
      if (runtime != context) {
        throw new IllegalStateException("Unexpected AgentScope memory namespace");
      }
      if (MEMORY_FILE.equals(path) && outcome == null) {
        outcome = append.apply(content.strip());
        return;
      }
      // 服务端证据与偏好同事务写入，日账仅是 SDK 重复投影。
      if (outcome == null || !path.matches("memory/\\d{4}-\\d{2}-\\d{2}\\.md")) {
        throw new IllegalStateException("Unexpected AgentScope memory destination");
      }
    }

    @Override
    public void writeMemoryFileUtf8(RuntimeContext runtime, String path, String content) {
      throw new UnsupportedOperationException("Personal memory only accepts verified appends");
    }
  }
}
