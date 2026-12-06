package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.application.sandbox.dto.ArchiveRestoreTarget;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceFile;
import com.donts.backend.agent.application.skill.dto.SkillMountTarget;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bFiles;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.harness.agent.sandbox.ExecResult;
import io.agentscope.harness.agent.sandbox.Sandbox;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

/**
 * SDK的原生文件传输扩展点，避免stdout512KiB截断和base64命令长度限制。
 */
@Slf4j
@RequiredArgsConstructor
final class E2bWorkspaceFiles implements WorkspaceFileChannel {
  /** 普通远端执行身份。 */
  private static final String USER = "user";

  /** 固定解释器命令前缀，仅在远端执行。 */
  private static final String PYTHON = "python3 -c ";

  /** 单文件最大字节数（6 MiB）。 */
  private static final int MAX_FILE_BYTES = 6_291_456;

  /** 单次只读批量投影最大文件条目数。 */
  private static final int MAX_PROJECTION_ENTRIES = 1000;

  /** 单次只读批量投影最大未压缩总字节数（32 MiB）。 */
  private static final long MAX_PROJECTION_TOTAL_BYTES = 33_554_432L;

  /** 单次分块上传 ZIP 最大字节数（4 MiB）。 */
  private static final int MAX_ZIP_CHUNK_BYTES = 4 * 1024 * 1024;

  /** 安全余量阈值，低于该未压缩字节估算值时无需重复压缩试探。 */
  private static final long SAFE_UNCOMPRESSED_FAST_PATH_BYTES = 4_050_000L;

  /** 远端批量脚本执行超时秒数。 */
  private static final int BATCH_SCRIPT_TIMEOUT_SECONDS = 60;

  /** 64 位小写 SHA-256 十六进制格式。 */
  private static final Pattern HEX_SHA256 = Pattern.compile("[0-9a-f]{64}");

  private static boolean isSha256(String value) {
    return value != null && HEX_SHA256.matcher(value).matches();
  }

  /** 只读输入目录相对前缀。 */
  private static final String PREFIX_INPUTS = "inputs/";

  /** 只读技能目录相对前缀。 */
  private static final String PREFIX_SKILLS = "skills/";

  /** 确定性 ZIP 条目固定时间戳，消除时区与打包时间差异。 */
  private static final LocalDateTime DETERMINISTIC_ZIP_TIME = LocalDateTime.of(1980, 1, 1, 0, 0);

  /** 合法技能目录名称格式。 */
  private static final Pattern SKILL_NAME_PATTERN = Pattern.compile("^[a-z0-9][a-z0-9_-]{0,63}$");

  /** 不从模型读取的固定检查程序。 */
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

  /** 固定只读投影同时保留父目录的读取和遍历权限。 */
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

  /** 已启动SDK，用于固定的lstat边界检查。 */
  private final Sandbox sandbox;

  /** 只留在本会话内存里的实际SDK连接。 */
  private final E2bFiles files;

  /** 仅用于固定只读材料投影，永不交给Harness。 */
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
      String script =
          loadScript(
              "/agent-sandbox/checkpoint.py", SandboxFailureCode.WORKSPACE_EXPORT_UNAVAILABLE);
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
  public WorkspaceSnapshotOutcome snapshotIfChanged(
      String knownFingerprint, boolean stableDoubleScan) throws Exception {
    String path = "/tmp/dontskb-checkpoint-" + UUID.randomUUID() + ".tar";
    String normalizedKnown = isSha256(knownFingerprint) ? knownFingerprint : "";
    boolean cleanupNeeded = true;
    try {
      String script =
          loadScript(
              "/agent-sandbox/snapshot_if_changed.py",
              SandboxFailureCode.WORKSPACE_EXPORT_UNAVAILABLE);
      ExecResult result =
          sandbox.exec(
              null,
              PYTHON
                  + WorkspacePaths.quote(script)
                  + " "
                  + WorkspacePaths.quote(path)
                  + " "
                  + WorkspacePaths.quote(normalizedKnown)
                  + " "
                  + (stableDoubleScan ? "1" : "0"),
              30);
      String stdout = result.stdout() == null ? "" : result.stdout().strip();
      if (!result.ok() || result.truncated()) {
        log.warn(
            "Workspace conditional snapshot failed: exitCode={}, truncated={}, reason={}",
            result.exitCode(),
            result.truncated(),
            extractSafeReason(result.stderr()));
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_EXPORT_FAILED);
      }
      if (stdout.startsWith("UNCHANGED:")) {
        String digest = stdout.substring("UNCHANGED:".length()).strip();
        if (!isSha256(digest) || !digest.equals(normalizedKnown)) {
          throw new SandboxFailure(SandboxFailureCode.WORKSPACE_EXPORT_FAILED);
        }
        cleanupNeeded = false;
        return new WorkspaceSnapshotOutcome(digest, null);
      }
      if (stdout.startsWith("CHANGED:")) {
        String digest = stdout.substring("CHANGED:".length()).strip();
        if (!isSha256(digest)) {
          throw new SandboxFailure(SandboxFailureCode.WORKSPACE_EXPORT_FAILED);
        }
        byte[] archive = files.read(path, USER);
        return new WorkspaceSnapshotOutcome(digest, archive);
      }
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_EXPORT_FAILED);
    } finally {
      if (cleanupNeeded) {
        try {
          sandbox.exec(null, "rm -f -- " + WorkspacePaths.quote(path), 5);
        } catch (Exception ignored) {
          /* 远端固定临时文件随整个实例销毁。 */
        }
      }
    }
  }

  @Override
  public String fingerprint() throws Exception {
    String script =
        loadScript(
            "/agent-sandbox/fingerprint.py", SandboxFailureCode.WORKSPACE_EXPORT_UNAVAILABLE);
    ExecResult result = sandbox.exec(null, PYTHON + WorkspacePaths.quote(script), 30);
    String value = result.stdout() == null ? "" : result.stdout().strip();
    if (!result.ok() || result.truncated() || !isSha256(value)) {
      log.warn(
          "Workspace fingerprint failed: exitCode={}, truncated={}, reason={}",
          result.exitCode(),
          result.truncated(),
          extractSafeReason(result.stderr()));
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_EXPORT_FAILED);
    }
    return value;
  }

  @Override
  public void projectReadOnly(String path, byte[] bytes) throws Exception {
    String normalized = WorkspacePaths.relative(path);
    if (!(normalized.startsWith(PREFIX_INPUTS) || normalized.startsWith(PREFIX_SKILLS))
        || bytes == null
        || bytes.length > MAX_FILE_BYTES) {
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
    files.write(WorkspacePaths.ROOT + "/" + normalized, E2bFiles.ROOT_USER, bytes);
    ExecResult sealed =
        admin.exec(
            null, PYTHON + WorkspacePaths.quote(SEAL) + " " + WorkspacePaths.quote(normalized), 15);
    if (!sealed.ok()) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_INVALID);
    }
  }

  @Override
  public void projectReadOnlyBatch(List<WorkspaceFile> batch) throws Exception {
    if (batch == null || batch.isEmpty()) {
      return;
    }
    Map<String, byte[]> sortedFiles = validateProjectionBatch(batch);
    String script =
        loadScript(
            "/agent-sandbox/project_readonly_zip.py",
            SandboxFailureCode.WORKSPACE_PROJECTION_INVALID);
    List<Map.Entry<String, byte[]>> currentChunk = new ArrayList<>();
    long currentRawBytes = 0L;

    for (Map.Entry<String, byte[]> entry : sortedFiles.entrySet()) {
      long entryEstimate = entry.getValue().length + 256L;
      if (currentChunk.size() < MAX_PROJECTION_ENTRIES
          && currentRawBytes + entryEstimate + 256L <= SAFE_UNCOMPRESSED_FAST_PATH_BYTES) {
        currentChunk.add(entry);
        currentRawBytes += entryEstimate;
        continue;
      }
      List<Map.Entry<String, byte[]>> candidate = new ArrayList<>(currentChunk);
      candidate.add(entry);
      if (candidate.size() <= MAX_PROJECTION_ENTRIES
          && buildDeterministicZip(candidate).length <= MAX_ZIP_CHUNK_BYTES) {
        currentChunk.add(entry);
        currentRawBytes += entryEstimate;
        continue;
      }
      if (!currentChunk.isEmpty()) {
        uploadAndExtractProjectionChunk(script, buildDeterministicZip(currentChunk));
        currentChunk.clear();
        currentRawBytes = 0L;
      }
      byte[] singleZip = buildDeterministicZip(List.of(entry));
      if (singleZip.length <= MAX_ZIP_CHUNK_BYTES) {
        currentChunk.add(entry);
        currentRawBytes = entryEstimate;
      } else if (singleZip.length <= MAX_FILE_BYTES) {
        uploadAndExtractProjectionChunk(script, singleZip);
      } else {
        projectReadOnly(entry.getKey(), entry.getValue());
      }
    }
    if (!currentChunk.isEmpty()) {
      uploadAndExtractProjectionChunk(script, buildDeterministicZip(currentChunk));
    }
  }

  @Override
  public void mountSkills(List<SkillMountTarget> targets, Set<String> keepNames, boolean pruneStale)
      throws Exception {
    List<SkillMountTarget> safeTargets = targets == null ? List.of() : List.copyOf(targets);
    Set<String> safeKeepNames = keepNames == null ? Set.of() : Set.copyOf(keepNames);
    if (!pruneStale && safeTargets.isEmpty()) {
      return;
    }
    for (String keepName : safeKeepNames) {
      if (keepName == null || !SKILL_NAME_PATTERN.matcher(keepName).matches()) {
        throw new IllegalArgumentException("Invalid keep skill name");
      }
    }
    List<Map<String, Object>> skillSpecs = new ArrayList<>(safeTargets.size());
    for (SkillMountTarget target : safeTargets) {
      if (target == null) {
        throw new IllegalArgumentException("SkillMountTarget must not be null");
      }
      Map<String, Object> skillSpec = new LinkedHashMap<>();
      skillSpec.put("name", target.name());
      skillSpec.put("mountDigest", target.mountDigest());
      skillSpec.put("skillMd", target.skillMd());
      if (target.hasBundle()) {
        skillSpec.put("bundleSha256", target.bundleSha256());
        byte[] inlineBytes = target.inlineZipBytes();
        if (inlineBytes != null) {
          String zipPath = "/tmp/dontskb-skill-" + UUID.randomUUID() + ".zip";
          files.write(zipPath, E2bFiles.ROOT_USER, inlineBytes);
          skillSpec.put("localZip", zipPath);
        } else {
          skillSpec.put("url", target.presignedUrl().toString());
        }
      }
      skillSpecs.add(skillSpec);
    }

    Map<String, Object> spec = new LinkedHashMap<>();
    spec.put("pruneStale", pruneStale);
    spec.put("keepNames", new ArrayList<>(new TreeSet<>(safeKeepNames)));
    spec.put("skills", skillSpecs);
    byte[] specBytes = JsonUtils.toJson(spec).getBytes(StandardCharsets.UTF_8);
    String specPath = "/tmp/dontskb-skill-spec-" + UUID.randomUUID() + ".json";
    files.write(specPath, E2bFiles.ROOT_USER, specBytes);

    String script =
        loadScript(
            "/agent-sandbox/mount_skills.py", SandboxFailureCode.WORKSPACE_PROJECTION_INVALID);
    ExecResult result =
        admin.exec(
            null,
            PYTHON + WorkspacePaths.quote(script) + " " + WorkspacePaths.quote(specPath),
            BATCH_SCRIPT_TIMEOUT_SECONDS);
    if (!result.ok()) {
      log.warn(
          "Sandbox skill mount failed: exitCode={}, reason={}",
          result.exitCode(),
          extractSafeReason(result.stderr()));
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_INVALID);
    }
  }

  @Override
  public void restoreArchive(ArchiveRestoreTarget target) throws Exception {
    Objects.requireNonNull(target);
    Map<String, Object> spec = new LinkedHashMap<>();
    spec.put("url", target.presignedUrl().toString());
    spec.put("expectedSize", target.expectedSize());
    spec.put("sha256", target.sha256());
    byte[] specBytes = JsonUtils.toJson(spec).getBytes(StandardCharsets.UTF_8);
    String specPath = "/tmp/dontskb-restore-spec-" + UUID.randomUUID() + ".json";
    files.write(specPath, E2bFiles.ROOT_USER, specBytes);

    String script =
        loadScript(
            "/agent-sandbox/restore_archive.py", SandboxFailureCode.WORKSPACE_RESTORE_FAILED);
    ExecResult result =
        admin.exec(
            null,
            PYTHON + WorkspacePaths.quote(script) + " " + WorkspacePaths.quote(specPath),
            BATCH_SCRIPT_TIMEOUT_SECONDS);
    if (!result.ok()) {
      log.warn(
          "Workspace archive restore failed: exitCode={}, reason={}",
          result.exitCode(),
          extractSafeReason(result.stderr()));
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_RESTORE_FAILED);
    }
  }

  private Map<String, byte[]> validateProjectionBatch(List<WorkspaceFile> batch) {
    if (batch.size() > MAX_PROJECTION_ENTRIES) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_INVALID);
    }
    Map<String, byte[]> sortedFiles = new TreeMap<>();
    long totalBytes = 0L;
    for (WorkspaceFile file : batch) {
      if (file == null) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_INVALID);
      }
      String normalized = WorkspacePaths.relative(file.relativePath());
      byte[] bytes = file.bytes();
      if (!(normalized.startsWith(PREFIX_INPUTS) || normalized.startsWith(PREFIX_SKILLS))
          || bytes == null
          || bytes.length > MAX_FILE_BYTES) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_INVALID);
      }
      totalBytes += bytes.length;
      if (totalBytes > MAX_PROJECTION_TOTAL_BYTES || sortedFiles.put(normalized, bytes) != null) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_INVALID);
      }
    }
    return sortedFiles;
  }

  private void uploadAndExtractProjectionChunk(String script, byte[] zipBytes) throws Exception {
    String zipPath = "/tmp/dontskb-proj-" + UUID.randomUUID() + ".zip";
    files.write(zipPath, E2bFiles.ROOT_USER, zipBytes);
    ExecResult result =
        admin.exec(
            null,
            PYTHON + WorkspacePaths.quote(script) + " " + WorkspacePaths.quote(zipPath),
            BATCH_SCRIPT_TIMEOUT_SECONDS);
    if (!result.ok()) {
      log.warn(
          "Workspace batch projection failed: exitCode={}, reason={}",
          result.exitCode(),
          extractSafeReason(result.stderr()));
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_INVALID);
    }
  }

  private static byte[] buildDeterministicZip(List<Map.Entry<String, byte[]>> entries)
      throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (ZipOutputStream zip = new ZipOutputStream(out, StandardCharsets.UTF_8)) {
      for (Map.Entry<String, byte[]> item : entries) {
        ZipEntry entry = new ZipEntry(item.getKey());
        entry.setTimeLocal(DETERMINISTIC_ZIP_TIME);
        zip.putNextEntry(entry);
        zip.write(item.getValue());
        zip.closeEntry();
      }
    }
    return out.toByteArray();
  }

  private static String loadScript(String resourcePath, SandboxFailureCode missingCode)
      throws IOException {
    try (InputStream resource = E2bWorkspaceFiles.class.getResourceAsStream(resourcePath)) {
      if (resource == null) {
        throw new SandboxFailure(missingCode);
      }
      return new String(resource.readAllBytes(), StandardCharsets.UTF_8);
    }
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
}
