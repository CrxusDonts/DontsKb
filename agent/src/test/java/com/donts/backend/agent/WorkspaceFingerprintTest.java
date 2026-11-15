package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.sandbox.dto.WorkspaceFile;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.Test;

class WorkspaceFingerprintTest {
  @Test
  void stableFingerprintIgnoresFileOrderingButIncludesPathsAndContents() throws Exception {
    var type = Class.forName("com.donts.backend.agent.application.sandbox.WorkspaceFingerprint");
    var method = type.getMethod("of", List.class);
    var first = new WorkspaceFile("a.txt", "one".getBytes(StandardCharsets.UTF_8));
    var second = new WorkspaceFile("dir/b.txt", "two".getBytes(StandardCharsets.UTF_8));
    String hash = (String) method.invoke(null, List.of(first, second));
    assertThat(method.invoke(null, List.of(second, first))).isEqualTo(hash);
    assertThat(
            method.invoke(
                null,
                List.of(
                    first,
                    new WorkspaceFile("dir/b.txt", "changed".getBytes(StandardCharsets.UTF_8)))))
        .isNotEqualTo(hash);
    assertThat(
            method.invoke(
                null,
                List.of(
                    first, new WorkspaceFile("other.txt", "two".getBytes(StandardCharsets.UTF_8)))))
        .isNotEqualTo(hash);
  }
}
