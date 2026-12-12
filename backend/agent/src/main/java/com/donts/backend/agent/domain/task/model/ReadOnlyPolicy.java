package com.donts.backend.agent.domain.task.model;

import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/** 正向列出能够证明无业务写入的查询。未登记的工具与动作一律不开放。 */
public final class ReadOnlyPolicy {
  /** 只提供查询的工具。 */
  private static final Set<String> QUERIES =
      Set.of(
          AgentToolNames.SEARCH,
          AgentToolNames.READ_DOC,
          AgentToolNames.READ_REF,
          AgentToolNames.WEB_SEARCH,
          AgentToolNames.WEB_FETCH,
          AgentToolNames.TOOL_SEARCH,
          AgentToolNames.LOAD_SKILL);

  /** 混合工具只开放列出的查询动作。 */
  private static final Map<String, Set<String>> ACTIONS =
      Map.of(
          AgentToolNames.CAPTURE, Set.of("list", "stats", "get", "list_tags"),
          AgentToolNames.MANAGE_DOC,
              Set.of(
                  "tree",
                  "tags_list",
                  "doc_tags",
                  "links",
                  "versions",
                  "version_detail",
                  "attachments_list",
                  "trash_list"),
          AgentToolNames.MANAGE_BLOG, Set.of("list", "get", "tags_list", "share_list"),
          AgentToolNames.WORKSPACE,
              Set.of(
                  "activity",
                  "navigation",
                  "preferences_get",
                  "skills_list",
                  "conversations_list",
                  "references_list",
                  "schedules_list"));

  private ReadOnlyPolicy() {}

  public static Set<String> restrict(Set<String> available) {
    return available.stream()
        .filter(name -> QUERIES.contains(name) || ACTIONS.containsKey(name))
        .collect(Collectors.toUnmodifiableSet());
  }

  public static Set<String> actions(String tool) {
    return ACTIONS.getOrDefault(tool, Set.of());
  }

  public static boolean allows(String tool, Map<String, Object> args) {
    return QUERIES.contains(tool)
        || (args != null
            && args.get("action") instanceof String action
            && actions(tool).contains(action));
  }
}
