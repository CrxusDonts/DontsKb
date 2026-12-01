package com.donts.backend.agent.infrastructure.mcp;

import com.donts.backend.agent.application.mcp.dto.McpToolRisk;
import java.util.Set;

/** GitHub's official tool names provide stable semantics independently of remote hints. */
final class GitHubToolRisk {
  /** Known official GitHub queries. */
  private static final Set<String> READ =
      Set.of(
          "get_me",
          "get_file_contents",
          "get_commit",
          "get_tag",
          "get_latest_release",
          "get_release_by_tag",
          "get_label",
          "get_discussion",
          "get_discussion_comments",
          "get_issue",
          "issue_read",
          "pull_request_read",
          "get_pull_request",
          "list_branches",
          "list_commits",
          "list_issues",
          "list_pull_requests",
          "list_releases",
          "list_tags",
          "list_issue_types",
          "list_discussions",
          "list_discussion_categories",
          "list_notifications",
          "list_workflow_runs",
          "get_workflow_run",
          "get_job_logs",
          "search_code",
          "search_issues",
          "search_pull_requests",
          "search_repositories",
          "search_users",
          "get_teams",
          "get_team_members");

  /** Known operations that change data outside routine issue and discussion edits. */
  private static final Set<String> HIGH =
      Set.of(
          "push_files",
          "create_or_update_file",
          "delete_file",
          "merge_pull_request",
          "create_repository",
          "fork_repository",
          "create_branch",
          "run_workflow",
          "rerun_workflow_run",
          "rerun_failed_jobs",
          "cancel_workflow_run",
          "delete_workflow_run");

  private GitHubToolRisk() {}

  static McpToolRisk classify(String name) {
    if (READ.contains(name)) {
      return McpToolRisk.READ;
    }
    if (HIGH.contains(name) || name.startsWith("delete_") || name.startsWith("remove_")) {
      return McpToolRisk.HIGH;
    }
    return McpToolRisk.CONTENT;
  }
}
