package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.Test;

class PromptResourceContractTest {
  @Test
  void rolePromptsAreEditableBundledMarkdownInsteadOfJavaLiterals() throws IOException {
    for (String path :
        List.of(
            "personal-agent-v2.md",
            "sandbox.md",
            "capabilities/document.md",
            "capabilities/agent-skills.md",
            "reference/rich-blocks.md",
            "context/pinned-skills.md",
            "completion/settlement-feedback.md",
            "completion/response-language.md")) {
      try (var stream = getClass().getResourceAsStream("/agent-prompts/" + path)) {
        assertThat(stream).as("bundled Markdown prompt %s", path).isNotNull();
        assertThat(new String(stream.readAllBytes(), StandardCharsets.UTF_8)).isNotBlank();
      }
    }
  }
}
