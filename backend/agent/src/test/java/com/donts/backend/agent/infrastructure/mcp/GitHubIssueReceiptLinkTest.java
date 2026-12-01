package com.donts.backend.agent.infrastructure.mcp;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.domain.mcp.model.McpToolResult;
import com.donts.backend.common.json.JsonUtils;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class GitHubIssueReceiptLinkTest {
  @Test
  void officialIssueWriteTextOrStructureExposesOnlyTheReturnedApprovedRepositoryLink() {
    var create = action("github", Map.of("owner", "Org", "repo", "Demo", "method", "create"));
    String url = "https://github.com/org/demo/issues/123";
    assertThat(GitHubIssueReceiptLink.project(create, text(url)).resources())
        .extracting(McpToolResult.ResourceLink::uri)
        .containsExactly(url);
    var structured =
        new McpToolResult(
            List.of(),
            List.of(),
            Map.of(
                "issue", Map.of("html_url", "https://api.github.com/repos/org/demo/issues/123")));
    assertThat(GitHubIssueReceiptLink.project(create, structured).resources())
        .extracting(McpToolResult.ResourceLink::uri)
        .containsExactly(url);
  }

  @Test
  void arbitraryHostsDifferentRepositoryMissingUrlAndMismatchedUpdateAreNotActionableLinks() {
    var update =
        action(
            "github",
            Map.of("owner", "org", "repo", "demo", "method", "update", "issue_number", 123));
    for (String url :
        List.of(
            "https://github.com/org/other/issues/123",
            "https://github.com/org/demo/issues/124",
            "https://github.com.evil.test/org/demo/issues/123",
            "https://github.com@evil.test/org/demo/issues/123",
            "https://github.com/org/demo/issues/123#x",
            "https://api.github.com/repos/org/demo/issues/123?secret=abc")) {
      assertThat(GitHubIssueReceiptLink.project(update, text(url)).resources()).isEmpty();
    }
    var numberOnly = new McpToolResult(List.of("{\"id\":\"123\"}"), List.of(), null);
    assertThat(GitHubIssueReceiptLink.project(update, numberOnly).resources()).isEmpty();
    var malformed = new McpToolResult(List.of("{not a valid JSON object"), List.of(), null);
    assertThat(GitHubIssueReceiptLink.project(update, malformed)).isSameAs(malformed);
    var generic = action("custom", update.arguments());
    assertThat(
            GitHubIssueReceiptLink.project(generic, text("https://github.com/org/demo/issues/123")))
        .isEqualTo(text("https://github.com/org/demo/issues/123"));
  }

  private static McpActionContent action(String profile, Map<String, Object> args) {
    return McpActionContent.builder().profile(profile).tool("issue_write").arguments(args).build();
  }

  private static McpToolResult text(String url) {
    return new McpToolResult(
        List.of(JsonUtils.toJson(Map.of("id", "123", "url", url))), List.of(), null);
  }
}
