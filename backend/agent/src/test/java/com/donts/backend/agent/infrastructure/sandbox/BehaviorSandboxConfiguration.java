package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.application.sandbox.SandboxRuns;
import com.donts.backend.agent.application.sandbox.dto.RemoteSandboxRef;
import com.donts.backend.agent.application.sandbox.dto.SandboxRun;
import com.donts.backend.agent.application.sandbox.port.SandboxControl;
import com.donts.backend.agent.application.skill.dto.SkillMountTarget;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.harness.agent.sandbox.ExecResult;
import io.agentscope.harness.agent.sandbox.Sandbox;
import io.agentscope.harness.agent.sandbox.SandboxState;
import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.apache.commons.compress.archivers.tar.TarArchiveEntry;
import org.apache.commons.compress.archivers.tar.TarArchiveOutputStream;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.context.annotation.Profile;

/**
 * 仅由 behavior 验收将本测试类加入隔离 JVM。远端文件保存在内存，绝不执行模型命令。
 * 使用正常的任务围栏、归档、产物服务、数据库及对象存储。
 */
@Configuration(proxyBeanMethods = false)
@Profile("agent-behavior-test")
public class BehaviorSandboxConfiguration {
  @Bean
  @Primary
  SandboxControl memoryControl() {
    return new SandboxControl() {
      public List<RemoteSandboxRef> findCreation(String owner, String version, String operation) {
        return List.of();
      }

      public Instant renew(String owner, String version, String remoteId, int seconds) {
        return Instant.now().plusSeconds(seconds);
      }

      public void kill(String owner, String version, String remoteId) {}
    };
  }

  @Bean
  @Primary
  E2bSessionBridge memoryBridge(SandboxRuns runs) {
    return new E2bSessionBridge(null, runs, null, null, null) {
      @Override
      public E2bRunSession open(RunLease lease) {
        var run = runs.begin(lease);
        if (!runs.dispatching(lease, run.id())) {
          throw new IllegalStateException("评测工作区需要新任务");
        }
        SandboxRun confirmed =
            runs.confirmedConnection(
                lease, run.id(), "fixture-" + run.id(), "fixture", Instant.now().plusSeconds(600));
        runs.running(lease, confirmed.id());
        var files = new MemoryFiles();
        var fenced =
            new FencedSandbox(files, lease, runs.require(lease.ownerId(), run.id()), runs, files);
        var session =
            new E2bExecutionSession(files, null, null, null, null, null) {
              @Override
              public void close(Runnable release) {
                release.run();
              }
            };
        return new E2bRunSession(fenced, confirmed, runs, session);
      }
    };
  }

  private static final class MemoryFiles implements Sandbox, WorkspaceFileChannel {
    private static final String REPORT = "outputs/pi-report.md";
    private final Map<String, byte[]> files = new LinkedHashMap<>();

    @Override
    public ExecResult exec(RuntimeContext context, String command, Integer timeout) {
      // AgentScope write_file 的独占创建探测。只返回模拟结果，不启动 shell。
      if (command.contains("if (set -C;") && command.contains(REPORT)) {
        return files.containsKey(REPORT)
            ? new ExecResult(1, "EXISTS", "", false)
            : new ExecResult(0, "", "", false);
      }
      return new ExecResult(1, "", "评测环境仅支持 write_file 生成指定报告", false);
    }

    public boolean supportsFileTransfer(String path) {
      return true;
    }

    public void uploadFile(String path, byte[] bytes) throws IOException {
      if (!REPORT.equals(WorkspacePaths.relative(path))) {
        throw new IOException("文件超出评测范围");
      }
      files.put(REPORT, bytes.clone());
    }

    public byte[] downloadFile(String path) throws IOException {
      byte[] value = files.get(WorkspacePaths.relative(path));
      if (value == null) {
        throw new FileNotFoundException();
      }
      return value.clone();
    }

    public byte[] snapshot() throws IOException {
      var bytes = new ByteArrayOutputStream();
      try (var tar = new TarArchiveOutputStream(bytes)) {
        for (var file : files.entrySet()) {
          if (!REPORT.equals(file.getKey())) {
            continue;
          }
          var entry = new TarArchiveEntry(file.getKey());
          entry.setSize(file.getValue().length);
          tar.putArchiveEntry(entry);
          tar.write(file.getValue());
          tar.closeArchiveEntry();
        }
      }
      return bytes.toByteArray();
    }

    public void mountSkills(List<SkillMountTarget> targets, Set<String> names, boolean prune) {}

    public void projectReadOnly(String path, byte[] bytes) {
      String relative = WorkspacePaths.relative(path);
      if (!relative.startsWith("inputs/")) {
        throw new IllegalArgumentException("预期只读输入");
      }
      files.put(relative, bytes.clone());
    }

    public void start() {}

    public void stop() {}

    public void close() {
      files.clear();
    }

    public boolean isRunning() {
      return true;
    }

    public SandboxState getState() {
      throw new UnsupportedOperationException();
    }

    public InputStream persistWorkspace() {
      throw new UnsupportedOperationException();
    }

    public void hydrateWorkspace(InputStream archive) {
      throw new UnsupportedOperationException();
    }
  }
}
