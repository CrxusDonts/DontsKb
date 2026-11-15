package com.donts.backend.agent.infrastructure.sandbox.workspace;

import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.WorkspaceArchives;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import java.io.*;
import java.util.*;
import org.apache.commons.compress.archivers.tar.*;
import org.springframework.stereotype.Component;

/**
 * 不解压到宿主目录，只返回完整校验的普通文件；拒绝链接、设备、稀疏和超量归档。
 */
@Component
public final class BoundedWorkspaceArchive implements WorkspaceArchives {
  /**
   * 单归档硬上限。
   */
  private static final int LIMIT = 6291456;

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
          throw invalid();
        }
        String path = path(entry);
        if (!paths.add(path)) {
          throw invalid();
        }
        if (entry.isDirectory()) {
          continue;
        }
        total += entry.getSize();
        if (files.size() >= 32) {
          throw invalid();
        }
        size(entry.getSize(), total);
        byte[] bytes = tar.readNBytes((int) entry.getSize());
        if (bytes.length != entry.getSize()) {
          throw invalid();
        }
        files.add(new WorkspaceFile(path, bytes));
      }
      return List.copyOf(files);
    } catch (IOException | IllegalArgumentException failure) {
      throw invalid();
    }
  }

  private void envelope(byte[] archive) {
    if (archive == null
        || archive.length < 1024
        || archive.length > LIMIT
        || archive.length % 512 != 0) {
      throw invalid();
    }
    for (int i = archive.length - 1024; i < archive.length; i++) {
      if (archive[i] != 0) {
        throw invalid();
      }
    }
  }

  private String path(TarArchiveEntry entry) {
    if (!entry.isCheckSumOK()
        || entry.isSymbolicLink()
        || entry.isLink()
        || entry.isSparse()
        || !entry.isFile() && !entry.isDirectory()) {
      throw invalid();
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
      throw invalid();
    }
    return path;
  }

  private void size(long entry, long total) {
    if (entry < 0 || entry > LIMIT || total > 33554432) {
      throw invalid();
    }
  }

  private SandboxFailure invalid() {
    return new SandboxFailure(SandboxFailureCode.WORKSPACE_ARCHIVE_INVALID);
  }
}
