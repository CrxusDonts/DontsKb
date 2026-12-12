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
            "core.md",
            "interaction.md",
            "capabilities/knowledge.md",
            "sandbox.md",
            "capabilities/approval-bypass.md",
            "capabilities/agent-skills.md",
            "capabilities/schedule.md",
            "capabilities/delegated-task.md",
            "context/pinned-skills.md",
            "completion/response-language.md")) {
      try (var stream = getClass().getResourceAsStream("/agent-prompts/" + path)) {
        assertThat(stream).as("bundled Markdown prompt %s", path).isNotNull();
        assertThat(new String(stream.readAllBytes(), StandardCharsets.UTF_8)).isNotBlank();
      }
    }
  }
}
