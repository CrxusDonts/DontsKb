package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.infrastructure.sandbox.workspace.BoundedWorkspaceArchive;
import java.io.*;
import org.apache.commons.compress.archivers.tar.*;
import org.junit.jupiter.api.Test;

class WorkspaceCheckpointTest {
  byte[] archive(String name, byte type) throws Exception {
    var out = new ByteArrayOutputStream();
    try (var tar = new TarArchiveOutputStream(out)) {
      var entry = new TarArchiveEntry(name, type, true);
      if (type == TarConstants.LF_NORMAL) {
        entry.setSize(3);
      } else {
        entry.setLinkName("/etc/shadow");
      }
      tar.putArchiveEntry(entry);
      if (type == TarConstants.LF_NORMAL) {
        tar.write(new byte[] {1, 2, 3});
      }
      tar.closeArchiveEntry();
    }
    return out.toByteArray();
  }

  @Test
  void archiveIsValidatedBeforeExtractionAndOnlyContainsOrdinaryOwnedWorkspaceFiles()
      throws Exception {
    var validator = new BoundedWorkspaceArchive();
    var files = validator.unpack(archive("source/main.py", TarConstants.LF_NORMAL));
    assertThat(files).hasSize(1);
    assertThat(files.get(0).relativePath()).isEqualTo("source/main.py");
    assertThat(files.get(0).bytes()).containsExactly(1, 2, 3);
    for (String name :
        new String[] {
          "../escape",
          "/etc/secret",
          "inputs/material.txt",
          "skills/private.txt",
          ".env",
          "source/.ssh/key"
        }) {
      byte[] bad = archive(name, TarConstants.LF_NORMAL);
      assertThatThrownBy(() -> validator.unpack(bad)).isInstanceOf(RuntimeException.class);
    }
    byte[] symlink = archive("source/link", TarConstants.LF_SYMLINK),
        hardlink = archive("source/hard", TarConstants.LF_LINK);
    assertThatThrownBy(() -> validator.unpack(symlink)).isInstanceOf(RuntimeException.class);
    assertThatThrownBy(() -> validator.unpack(hardlink)).isInstanceOf(RuntimeException.class);
    assertThatThrownBy(() -> validator.unpack(new byte[6291457]))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(() -> validator.unpack(new byte[] {1, 2, 3}))
        .isInstanceOf(RuntimeException.class);
  }

  @Test
  void runtimeCacheDirectoriesAreFilteredOutWhileUserFilesRemainIntact() throws Exception {
    var out = new ByteArrayOutputStream();
    try (var tar = new TarArchiveOutputStream(out)) {
      tar.setLongFileMode(TarArchiveOutputStream.LONGFILE_POSIX);
      addFile(tar, "outputs/piagent_architecture.png", new byte[] {(byte) 0x89, 0x50, 0x4E, 0x47});
      addFile(tar, "draw.py", "print('ok')".getBytes());
      for (String cacheFile :
          new String[] {
            ".cache/pip/http/data.bin",
            ".matplotlib/fontlist-v390.json",
            ".config/matplotlib/matplotlibrc",
            ".local/share/fonts/cache.bin",
            ".fontconfig/abc123.cache-7",
            ".npm/_cacache/index.json",
            ".pip/selfcheck.json",
            "__pycache__/draw.cpython-312.pyc",
            ".pytest_cache/v/cache/lastfailed",
            "node_modules/pkg/index.js"
          }) {
        addFile(tar, cacheFile, "cache-noise".getBytes());
      }
    }
    var validator = new BoundedWorkspaceArchive();
    var files = validator.unpack(out.toByteArray());
    assertThat(files)
        .extracting(com.donts.backend.agent.application.sandbox.dto.WorkspaceFile::relativePath)
        .containsExactly("outputs/piagent_architecture.png", "draw.py");
  }

  @Test
  void remoteCheckpointAndFingerprintScriptsExcludeCommonRuntimeCacheDirectories()
      throws Exception {
    for (String resource :
        new String[] {"/agent-sandbox/checkpoint.py", "/agent-sandbox/fingerprint.py"}) {
      try (var stream = getClass().getResourceAsStream(resource)) {
        assertThat(stream).isNotNull();
        String script = new String(stream.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
        assertThat(script)
            .contains(
                "'.cache'",
                "'.matplotlib'",
                "'.config'",
                "'.local'",
                "'.fontconfig'",
                "'.npm'",
                "'.pip'",
                "'__pycache__'",
                "'.pytest_cache'",
                "'node_modules'");
      }
    }
  }

  private static void addFile(TarArchiveOutputStream tar, String name, byte[] bytes)
      throws IOException {
    var entry = new TarArchiveEntry(name, TarConstants.LF_NORMAL, true);
    entry.setSize(bytes.length);
    tar.putArchiveEntry(entry);
    tar.write(bytes);
    tar.closeArchiveEntry();
  }
}
