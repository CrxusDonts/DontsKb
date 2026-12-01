package com.donts.backend.agent.mcp;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.domain.mcp.service.McpBusinessResource;
import com.donts.backend.common.error.BusinessException;
import java.util.Map;
import org.junit.jupiter.api.Test;

class McpBusinessResourceTest {
  @Test
  void githubResourceBindsActualToolArgumentsToAConcreteRepository() {
    String resource = McpBusinessResource.normalize("github", "Acme/Notes");
    assertThat(resource).isEqualTo("acme/notes");
    assertThat(
            McpBusinessResource.fromArguments(
                "github",
                "get_file_contents",
                Map.of(
                    "owner",
                    "ACME",
                    "repo",
                    "notes",
                    "ref",
                    "refs/heads/main",
                    "path",
                    "docs/guide.md")))
        .isEqualTo(resource);
    assertThat(
            McpBusinessResource.fromArguments(
                "github", "get_file_contents", Map.of("owner", "acme", "repo", "another")))
        .isNotEqualTo(resource);
    assertThatThrownBy(
            () ->
                McpBusinessResource.fromArguments(
                    "github",
                    "search_code",
                    Map.of("owner", "acme", "repo", "notes", "query", "token")))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                McpBusinessResource.fromArguments(
                    "github",
                    "get_file_contents",
                    Map.of("owner", "acme", "repo", "notes", "path", "%2e%2e/docs")))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void issueParentsMustStayInsideTheApprovedRepository() {
    assertThat(
            McpBusinessResource.fromArguments(
                "github",
                "issue_write",
                Map.of(
                    "owner",
                    "acme",
                    "repo",
                    "notes",
                    "parent_owner",
                    "Acme",
                    "parent_repo",
                    "NOTES")))
        .isEqualTo("acme/notes");
    assertThatThrownBy(
            () ->
                McpBusinessResource.fromArguments(
                    "github",
                    "issue_write",
                    Map.of(
                        "owner",
                        "acme",
                        "repo",
                        "notes",
                        "parent_owner",
                        "acme",
                        "parent_repo",
                        "private")))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                McpBusinessResource.fromArguments(
                    "github",
                    "issue_write",
                    Map.of("owner", "acme", "repo", "notes", "parent_owner", "acme")))
        .isInstanceOf(BusinessException.class);
  }
}
