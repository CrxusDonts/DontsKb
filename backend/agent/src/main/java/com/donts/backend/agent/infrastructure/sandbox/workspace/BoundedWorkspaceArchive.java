package com.donts.backend.agent.infrastructure.sandbox.workspace;

import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.WorkspaceArchives;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import java.io.*;
import java.util.*;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.compress.archivers.tar.*;
import org.springframework.stereotype.Component;

/**
 * 不解压到宿主目录，只返回完整校验的普通文件；过滤常见运行时缓存目录，拒绝链接、设备、稀疏和超量归档。
 */
@Component
@Slf4j
public final class BoundedWorkspaceArchive implements WorkspaceArchives {
  /**
   * 单归档硬上限（6 MiB，与临时对象存储及数据库约束一致）。
   */
  private static final int LIMIT = 6291456;

  /**
   * 常见运行时缓存与环境目录（与远端 checkpoint.py / fingerprint.py 保持一致）。
   */
  private static final Set<String> RUNTIME_CACHE_DIRS =
      Set.of(
          ".cache",
          ".matplotlib",
          ".config",
          ".local",
          ".fontconfig",
          ".npm",
          ".pnpm-store",
          ".yarn",
          ".pip",
          "__pycache__",
          ".pytest_cache",
          ".mypy_cache",
          ".ruff_cache",
          ".ipynb_checkpoints",
          "node_modules",
          ".venv",
          "venv",
          ".git",
          ".playwright",
          ".puppeteer",
          ".tmp");

  @Override
  public List<WorkspaceFile> unpack(byte[] archive) {
    envelope(archive);
    List<WorkspaceFile> files = new ArrayList<>();
    Set<String> paths = new HashSet<>();
    long total = 0;
    int entries = 0;
    try (TarArchiveInputStream tar = new TarArchiveInputStream(new ByteArrayInputStream(archive))) {
      TarArchiveEntry entry;
      while ((entry = tar.getNextEntry()) != null) {
        if (++entries > 128) {
          throw invalid("tar entry count exceeded limit (>128)");
        }
        String path = path(entry);
        if (!paths.add(path)) {
          throw invalid("duplicate archive entry path");
        }
        if (isRuntimeCachePath(path)) {
          continue;
        }
        if (entry.isDirectory()) {
          continue;
        }
        total += entry.getSize();
        if (files.size() >= 32) {
          throw invalid("regular file count exceeded limit (>32)");
        }
        size(entry.getSize(), total);
        byte[] bytes = tar.readNBytes((int) entry.getSize());
        if (bytes.length != entry.getSize()) {
          throw invalid("truncated tar entry payload");
        }
        files.add(new WorkspaceFile(path, bytes));
      }
      return List.copyOf(files);
    } catch (IOException | IllegalArgumentException failure) {
      throw invalid("tar stream parse error: " + failure.getClass().getSimpleName());
    }
  }

  /** 判断归档路径是否位于常见运行时缓存目录下。 */
  public static boolean isRuntimeCachePath(String relativePath) {
    if (relativePath == null || relativePath.isEmpty()) {
      return false;
    }
    for (String segment : relativePath.split("/")) {
      if (RUNTIME_CACHE_DIRS.contains(segment)) {
        return true;
      }
    }
    return false;
  }

  private void envelope(byte[] archive) {
    if (archive == null) {
      throw invalid("archive is null");
    }
    if (archive.length < 1024 || archive.length > LIMIT || archive.length % 512 != 0) {
      throw invalid("archive envelope size invalid: bytes=" + archive.length + ", limit=" + LIMIT);
    }
    for (int i = archive.length - 1024; i < archive.length; i++) {
      if (archive[i] != 0) {
        throw invalid("archive missing 1024-byte zero trailer");
      }
    }
  }

  private String path(TarArchiveEntry entry) {
    if (!entry.isCheckSumOK()
        || entry.isSymbolicLink()
        || entry.isLink()
        || entry.isSparse()
        || !entry.isFile() && !entry.isDirectory()) {
      throw invalid("non-regular or malformed tar entry");
    }
    String name = entry.getName();
    if (entry.isDirectory() && name.endsWith("/")) {
      name = name.substring(0, name.length() - 1);
    }
    String path = WorkspacePaths.relative(name);
    if (path.startsWith("inputs/")
        || path.equals("inputs")
        || path.startsWith("skills/")
        || path.equals("skills")) {
      throw invalid("archive contains read-only inputs or skills directory");
    }
    return path;
  }

  private void size(long entry, long total) {
    if (entry < 0 || entry > LIMIT || total > 33554432) {
      throw invalid("entry or total size exceeded limit: entry=" + entry + ", total=" + total);
    }
  }

  private SandboxFailure invalid(String reason) {
    log.warn("Workspace archive rejected: {}", reason);
    return new SandboxFailure(SandboxFailureCode.WORKSPACE_ARCHIVE_INVALID);
  }
}
