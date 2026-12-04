package com.donts.backend.agent.domain.mcp.service;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Arrays;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/** 将服务器已识别的业务资源定义映射到实际工具参数。 */
public final class McpBusinessResource {
  /** 内置固定 GitHub 服务档案。 */
  public static final String GITHUB = "github";

  /** 无受信仓库协议的自定义连接，其授权范围明确为整个连接。 */
  public static final String CONNECTION = "connection";

  /** 仓库名称含单个路径分隔符，禁止 URL、空段与遍历。 */
  private static final Pattern REPOSITORY =
      Pattern.compile("[a-zA-Z0-9][a-zA-Z0-9-]{0,38}/[a-zA-Z0-9_.-]{1,100}");

  /** 由官方 GitHub 协议明确用单仓库 owner/repo 定位，且不会使用第二个目标仓库的工具。 */
  private static final Set<String> GITHUB_REPOSITORY_TOOLS =
      Set.of(
          "get_file_contents",
          "list_branches",
          "list_commits",
          "get_commit",
          "list_issues",
          "issue_read",
          "list_pull_requests",
          "pull_request_read",
          "list_tags",
          "get_tag",
          "list_releases",
          "get_latest_release",
          "get_release_by_tag",
          "list_workflows",
          "list_workflow_runs",
          "list_workflow_jobs",
          "get_workflow_run",
          "get_workflow_run_logs",
          "get_job_logs",
          "get_repository_tree",
          "issue_write",
          "add_issue_comment",
          "update_issue",
          "create_issue");

  private McpBusinessResource() {}

  public static String normalize(String profile, String resource) {
    if (resource == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String value = resource.strip();
    if (!GITHUB.equals(profile)) {
      if (CONNECTION.equals(value)) {
        return value;
      }
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (!REPOSITORY.matcher(value).matches() || value.endsWith("/.") || value.endsWith("/..")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return value.toLowerCase(Locale.ROOT);
  }

  public static boolean exposes(String profile, String tool, Map<String, Object> schema) {
    if (!GITHUB.equals(profile)) {
      return true;
    }
    return GITHUB_REPOSITORY_TOOLS.contains(tool)
        && schema.get("properties") instanceof Map<?, ?> properties
        && properties.containsKey("owner")
        && properties.containsKey("repo");
  }

  public static String fromArguments(String profile, String tool, Map<String, Object> args) {
    if (!GITHUB.equals(profile)) {
      return CONNECTION;
    }
    if (!GITHUB_REPOSITORY_TOOLS.contains(tool)
        || !(args.get("owner") instanceof String owner)
        || !(args.get("repo") instanceof String repo)
        || !owner.equals(owner.strip())
        || !repo.equals(repo.strip())
        || owner.contains("/")
        || repo.contains("/")) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (!safePathArgument(args.get("path"))
        || !safePathArgument(args.get("ref"))
        || !safePathArgument(args.get("sha"))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if ("issue_read".equals(tool)
        && (!(args.get("method") instanceof String method)
            || !Set.of("get", "get_comments", "get_labels").contains(method))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    String resource = normalize(profile, owner + "/" + repo);
    if ("issue_write".equals(tool) && !sameParentRepository(args, resource)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return resource;
  }

  private static boolean sameParentRepository(Map<String, Object> args, String resource) {
    Object owner = args.get("parent_owner");
    Object repo = args.get("parent_repo");
    if (owner == null && repo == null) {
      return true;
    }
    if (!(owner instanceof String name)
        || !(repo instanceof String repository)
        || name.contains("/")
        || repository.contains("/")) {
      return false;
    }
    String candidate = name + "/" + repository;
    return REPOSITORY.matcher(candidate).matches()
        && resource.equals(candidate.toLowerCase(Locale.ROOT));
  }

  private static boolean safePathArgument(Object value) {
    if (value == null) {
      return true;
    }
    if (!(value instanceof String text)
        || text.indexOf('%') >= 0
        || text.indexOf(92) >= 0
        || text.indexOf('?') >= 0
        || text.indexOf('#') >= 0
        || text.chars().anyMatch(Character::isISOControl)) {
      return false;
    }
    return Arrays.stream(text.split("/", -1))
        .noneMatch(segment -> segment.equals(".") || segment.equals(".."));
  }
}
