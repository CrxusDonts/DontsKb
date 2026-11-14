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
}
