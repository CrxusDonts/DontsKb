package com.donts.backend.agent.infrastructure.mcp;

import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.domain.mcp.model.McpToolResult;
import com.donts.backend.common.json.JsonUtils;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Projects an official issue_write HTML URL returned by GitHub into the standard resource list. */
final class GitHubIssueReceiptLink {
  /** Only direct issue links on the standard GitHub web and API hosts are actionable. */
  private static final Pattern ISSUE_URL =
      Pattern.compile(
          "https://(?:(github\\.com)/|api\\.github\\.com/repos/)"
              + "([A-Za-z0-9.-]+)/([A-Za-z0-9_.-]+)/issues/([1-9][0-9]{0,18})");

  private GitHubIssueReceiptLink() {}

  static McpToolResult project(McpActionContent action, McpToolResult result) {
    if (!McpGateway.GITHUB.equals(action.profile())
        || !"issue_write".equals(action.tool())
        || !result.resources().isEmpty()) {
      return result;
    }
    McpToolResult.ResourceLink link = matchResult(action, result.structuredContent());
    if (link == null) {
      for (String text : result.text()) {
        link = matchResult(action, decode(text));
        if (link != null) {
          break;
        }
      }
    }
    return link == null
        ? result
        : new McpToolResult(result.text(), List.of(link), result.structuredContent());
  }

  private static Map<?, ?> decode(String text) {
    if (!text.stripLeading().startsWith("{")) {
      return Map.of();
    }
    try {
      return JsonUtils.fromJson(text, Map.class);
    } catch (RuntimeException invalidJson) {
      return Map.of();
    }
  }

  private static McpToolResult.ResourceLink matchResult(McpActionContent action, Object value) {
    if (!(value instanceof Map<?, ?> body)) {
      return null;
    }
    Object issue = body.get("issue");
    Map<?, ?> reference = issue instanceof Map<?, ?> object ? object : body;
    McpToolResult.ResourceLink link = matchUrl(action, reference.get("html_url"));
    return link == null ? matchUrl(action, reference.get("url")) : link;
  }

  private static McpToolResult.ResourceLink matchUrl(McpActionContent action, Object value) {
    if (!(value instanceof String url)) {
      return null;
    }
    Matcher match = ISSUE_URL.matcher(url);
    if (!match.matches()
        || !match.group(2).equalsIgnoreCase(stringArgument(action, "owner"))
        || !match.group(3).equalsIgnoreCase(stringArgument(action, "repo"))) {
      return null;
    }
    String issue = match.group(4);
    Object approvedIssue = action.arguments().get("issue_number");
    if ("update".equals(action.arguments().get("method"))
        && (!(approvedIssue instanceof Number number)
            || number.doubleValue() != number.longValue()
            || !issue.equals(Long.toString(number.longValue())))) {
      return null;
    }
    String web =
        match.group(1) != null
            ? url
            : "https://github.com/" + match.group(2) + "/" + match.group(3) + "/issues/" + issue;
    return new McpToolResult.ResourceLink(web, "issue-" + issue, "GitHub Issue #" + issue);
  }

  private static String stringArgument(McpActionContent action, String name) {
    return action.arguments().get(name) instanceof String text ? text : null;
  }
}
