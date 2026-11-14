package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.common.error.BusinessException;
import java.util.List;
import org.junit.jupiter.api.Test;

class CodeArtifactVersionTest {
  @Test
  void manifestRequiresSourceAndEnvironmentAndRejectsNormalizedDuplicatePaths() {
    var source = new CodeArtifactFile(CodeFileRole.SOURCE, "main.py", "main.py", null, null);
    assertThatThrownBy(
            () ->
                CodeArtifactManifest.builder()
                    .title("Plot")
                    .entrypoint("main.py")
                    .runtime("python")
                    .files(List.of(source))
                    .build())
        .isInstanceOf(BusinessException.class);
    var environment =
        new CodeArtifactFile(CodeFileRole.ENVIRONMENT, "runtime.json", "runtime.json", null, null);
    var manifest =
        CodeArtifactManifest.builder()
            .title("Plot")
            .entrypoint("main.py")
            .runtime("python")
            .files(List.of(source, environment))
            .build();
    assertThat(manifest.files()).hasSize(2);
    var first = new CodeArtifactFile(CodeFileRole.RESOURCES, "é.txt", "a.txt", null, null);
    var same = new CodeArtifactFile(CodeFileRole.RESOURCES, "e\u0301.txt", "b.txt", null, null);
    assertThatThrownBy(
            () -> manifest.toBuilder().files(List.of(source, environment, first, same)).build())
        .isInstanceOf(BusinessException.class);
  }
}
