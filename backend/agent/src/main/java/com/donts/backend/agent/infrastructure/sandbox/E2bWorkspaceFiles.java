package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bFiles;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import io.agentscope.harness.agent.sandbox.*;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

/**
 * SDK的原生文件传输扩展点，避免stdout512KiB截断和base64命令长度限制。
 */
@Slf4j
@RequiredArgsConstructor
final class E2bWorkspaceFiles implements WorkspaceFileChannel {
  /**
   * 普通远端执行身份。
   */
  private static final String USER = "user";

  /**
   * 固定解释器命令前缀，仅在远端执行。
   */
  private static final String PYTHON = "python3 -c ";

  /**
   * 不从模型读取的固定检查程序。
   */
  private static final String CHECK =
      """
      import os,stat,sys
      root='/home/user/workspace'
      p=sys.argv[1].split('/')
      write=sys.argv[2]=='write'
      cur=root
      assert not os.path.islink(root)
      for i,part in enumerate(p):
       cur=os.path.join(cur,part)
       last=i==len(p)-1
       if not os.path.lexists(cur):
        if not write: sys.exit(73)
        if not last: os.mkdir(cur,0o700)
        continue
       st=os.lstat(cur)
       if stat.S_ISLNK(st.st_mode): sys.exit(73)
       if not last and not stat.S_ISDIR(st.st_mode): sys.exit(73)
       if last and (not stat.S_ISREG(st.st_mode) or st.st_size>6291456): sys.exit(73)
      """;

  /**
   * 固定只读投影同时保留父目录的读取和遍历权限。
   */
  private static final String SEAL =
      """
      import os,stat,sys
      root='/home/user/workspace'
      cur=root
      parts=sys.argv[1].split('/')
      assert parts[0] in ('inputs','skills')
      for i,part in enumerate(parts):
       cur=os.path.join(cur,part)
       st=os.lstat(cur)
       assert not stat.S_ISLNK(st.st_mode)
       assert stat.S_ISREG(st.st_mode) if i==len(parts)-1 else stat.S_ISDIR(st.st_mode)
       os.chown(cur,0,0,follow_symlinks=False)
       os.chmod(cur,0o444 if i==len(parts)-1 else 0o555)
      """;

  /**
   * 已启动SDK，用于固定的lstat边界检查。
   */
  private final Sandbox sandbox;

  /**
   * 只留在本会话内存里的实际SDK连接。
   */
  private final E2bFiles files;

  /**
   * 仅用于固定只读材料投影，永不交给Harness。
   */
  private final Sandbox admin;

  @Override
  public boolean supportsFileTransfer(String path) {
    return true;
  }

  @Override
  public void uploadFile(String path, byte[] bytes) throws Exception {
    String normalized = WorkspacePaths.relative(path);
    guard(normalized, true);
    files.write(WorkspacePaths.ROOT + "/" + normalized, USER, bytes);
  }

  @Override
  public byte[] downloadFile(String path) throws Exception {
    String normalized = WorkspacePaths.relative(path);
    guard(normalized, false);
    return files.read(WorkspacePaths.ROOT + "/" + normalized, USER);
  }

  private void guard(String path, boolean write) throws Exception {
    ExecResult result =
        sandbox.exec(
            null,
            PYTHON
                + WorkspacePaths.quote(CHECK)
                + " "
                + WorkspacePaths.quote(path)
                + " "
                + (write ? "write" : "read"),
            15);
    if (!result.ok() || result.truncated()) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_NOT_REGULAR_FILE);
    }
  }

  @Override
  public byte[] snapshot() throws Exception {
    String path = "/tmp/dontskb-checkpoint-" + UUID.randomUUID() + ".tar";
    try {
      String script;
      try (InputStream resource =
          E2bWorkspaceFiles.class.getResourceAsStream("/agent-sandbox/checkpoint.py")) {
        if (resource == null) {
          throw new SandboxFailure(SandboxFailureCode.WORKSPACE_EXPORT_UNAVAILABLE);
        }
        script = new String(resource.readAllBytes(), StandardCharsets.UTF_8);
      }
      ExecResult result =
          sandbox.exec(
              null, PYTHON + WorkspacePaths.quote(script) + " " + WorkspacePaths.quote(path), 30);
      if (!result.ok()) {
        log.warn(
            "Workspace checkpoint export failed: exitCode={}, reason={}",
            result.exitCode(),
            extractSafeReason(result.stderr()));
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_EXPORT_FAILED);
      }
      return files.read(path, USER);
    } finally {
      try {
        sandbox.exec(null, "rm -f -- " + WorkspacePaths.quote(path), 5);
      } catch (Exception ignored) {
        /* 远端固定临时文件随整个实例销毁。 */
      }
    }
  }

  @Override
  public String fingerprint() throws Exception {
    String script;
    try (InputStream resource =
        E2bWorkspaceFiles.class.getResourceAsStream("/agent-sandbox/fingerprint.py")) {
      if (resource == null) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_EXPORT_UNAVAILABLE);
      }
      script = new String(resource.readAllBytes(), StandardCharsets.UTF_8);
    }
    ExecResult result = sandbox.exec(null, PYTHON + WorkspacePaths.quote(script), 30);
    String value = result.stdout() == null ? "" : result.stdout().strip();
    if (!result.ok() || result.truncated() || !value.matches("[0-9a-f]{64}")) {
      log.warn(
          "Workspace fingerprint failed: exitCode={}, truncated={}, reason={}",
          result.exitCode(),
          result.truncated(),
          extractSafeReason(result.stderr()));
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_EXPORT_FAILED);
    }
    return value;
  }

  private static String extractSafeReason(String stderr) {
    if (stderr == null || stderr.isBlank()) {
      return "unknown";
    }
    String[] lines = stderr.strip().split("\\R");
    String last = lines[lines.length - 1].strip();
    if (last.length() > 160) {
      last = last.substring(0, 160);
    }
    return last.replaceAll("[^\\x20-\\x7E]", "?");
  }

  @Override
  public void projectReadOnly(String path, byte[] bytes) throws Exception {
    String normalized = WorkspacePaths.relative(path);
    if (!(normalized.startsWith("inputs/") || normalized.startsWith("skills/"))
        || bytes.length > 6291456) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_INVALID);
    }
    ExecResult checked =
        admin.exec(
            null,
            PYTHON
                + WorkspacePaths.quote(CHECK)
                + " "
                + WorkspacePaths.quote(normalized)
                + " write",
            15);
    if (!checked.ok()) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_INVALID);
    }
    files.write(WorkspacePaths.ROOT + "/" + normalized, "root", bytes);
    ExecResult sealed =
        admin.exec(
            null, PYTHON + WorkspacePaths.quote(SEAL) + " " + WorkspacePaths.quote(normalized), 15);
    if (!sealed.ok()) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_INVALID);
    }
  }
}
