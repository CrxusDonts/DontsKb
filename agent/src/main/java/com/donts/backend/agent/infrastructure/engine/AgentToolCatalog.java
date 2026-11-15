package com.donts.backend.agent.infrastructure.engine;

import static com.donts.backend.agent.infrastructure.engine.AgentTool.*;

import com.donts.backend.agent.domain.task.model.TaskKind;
import java.util.Collections;
import java.util.EnumSet;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 通用 Agent 的固定工具目录；新工具须同时接入装配、权限与产品审批边界。
 */
public final class AgentToolCatalog {
  /**
   * 框架在明确的远端文件系统上注册的八个工具。
   */
  public static final Set<String> SANDBOX_FILESYSTEM_NAMES =
      codes(
          EnumSet.of(
              READ_FILE,
              WRITE_FILE,
              EDIT_FILE,
              GREP_FILES,
              GLOB_FILES,
              LIST_FILES,
              EXECUTE,
              DELIVER_ARTIFACT));

  /**
   * 通用任务按需使用的受限远端目录。
   */
  public static final Set<String> SANDBOX_NAMES =
      codes(
          EnumSet.of(
              READ_FILE,
              WRITE_FILE,
              EDIT_FILE,
              GREP_FILES,
              GLOB_FILES,
              LIST_FILES,
              EXECUTE,
              DELIVER_ARTIFACT,
              PREPARE_CODE_ARTIFACT,
              COMMIT_CODE_ARTIFACT,
              FIND_CODE_ARTIFACTS,
              LOAD_CODE_ARTIFACT,
              LOAD_SKILL));

  /**
   * 正式写入仍停在原有产品审批或收集授权边界。
   */
  public static final Set<String> WRITES =
      codes(EnumSet.of(APPLY_DOCUMENT_CANDIDATE, CREATE_CAPTURE, PREPARE_CONNECTION_ACTION));

  /**
   * 通用任务必需能力，使用工具身份而非重复的字符串白名单。
   */
  private static final Set<AgentTool> CORE =
      Collections.unmodifiableSet(
          EnumSet.of(
              READ_BLOCK_SOURCE,
              PREPARE_DOCUMENT_ARTIFACT,
              INSPECT_DOCUMENT_ARTIFACT,
              SEARCH_KNOWLEDGE,
              READ_DOCUMENT,
              READ_CAPTURE,
              CREATE_CAPTURE,
              LIST_CONNECTION_TOOLS,
              QUERY_CONNECTION,
              LIST_CONNECTION_ACTIONS,
              PREPARE_CONNECTION_ACTION,
              DOCUMENT_CAPABILITIES,
              READ_DOCUMENT_BLOCKS,
              PREPARE_DOCUMENT_CREATE,
              PREPARE_DOCUMENT_EDIT,
              INSPECT_DOCUMENT_CANDIDATE,
              APPLY_DOCUMENT_CANDIDATE));

  /**
   * 每个通用任务都必须装配的正式业务工具。
   */
  public static final Set<String> CORE_NAMES = codes(CORE);

  /**
   * 由服务端配置整体启用或缺省的Tavily能力。
   */
  private static final Set<AgentTool> TAVILY =
      Collections.unmodifiableSet(
          EnumSet.of(
              TAVILY_SEARCH,
              TAVILY_EXTRACT,
              TAVILY_CRAWL,
              TAVILY_RESEARCH,
              TAVILY_RESEARCH_RESULT));

  /**
   * 历史任务共用的研究范围，沿用现有ACL，不改变历史任务权限。
   */
  private static final Set<AgentTool> RESEARCH =
      union(
          EnumSet.of(
              PLAN_ENTER,
              PLAN_WRITE,
              LOAD_SKILL,
              SEARCH_KNOWLEDGE,
              READ_DOCUMENT,
              LIST_CONNECTION_TOOLS,
              QUERY_CONNECTION),
          TAVILY);

  /**
   * SDK研究装配/权限规则所需的名称适配，和中间件共用同一枚举集合。
   */
  public static final Set<String> RESEARCH_NAMES = codes(RESEARCH);

  /**
   * 通用任务的最大已实现目录，不包含历史框架计划工具。
   */
  private static final Set<AgentTool> UNIFIED =
      union(
          union(CORE, TAVILY),
          EnumSet.of(
              REVISE_DOCUMENT_CANDIDATE,
              REVISE_DOCUMENT_ARTIFACT,
              READ_EXECUTION_RESULT,
              DISCARD_DOCUMENT_CANDIDATE,
              DISCARD_DOCUMENT_ARTIFACT));

  /**
   * 固定最大目录；Tavily五工具按服务端配置整体启用或整体缺省。
   */
  public static final Set<String> NAMES = codes(union(CORE, TAVILY));

  /** 受版本快照约束的所有已实现模型工具。 */
  public static final Set<String> ALL_NAMES = codes(UNIFIED);

  /**
   * 历史编辑任务的附加工具范围。
   */
  private static final Set<AgentTool> EDIT =
      Collections.unmodifiableSet(EnumSet.of(READ_DOCUMENT_STRUCTURE, PREPARE_DOCUMENT_EDIT));

  /**
   * 历史收集任务的附加工具范围。
   */
  private static final Set<AgentTool> COLLECT =
      Collections.unmodifiableSet(EnumSet.of(READ_CAPTURE, CREATE_CAPTURE));

  /**
   * 历史外部操作任务的附加工具范围。
   */
  private static final Set<AgentTool> ACTION =
      Collections.unmodifiableSet(EnumSet.of(LIST_CONNECTION_ACTIONS, PREPARE_CONNECTION_ACTION));

  private AgentToolCatalog() {}

  static boolean allows(TaskKind kind, String code) {
    return AgentTool.find(code)
        .map(
            tool ->
                kind == TaskKind.AGENT
                    ? (UNIFIED.contains(tool) || SANDBOX_NAMES.contains(code))
                    : RESEARCH.contains(tool)
                        || switch (kind) {
                          case EDIT -> EDIT.contains(tool);
                          case COLLECT -> COLLECT.contains(tool);
                          case ACTION -> ACTION.contains(tool);
                          default -> false;
                        })
        .orElse(false);
  }

  private static Set<String> codes(Set<AgentTool> tools) {
    return tools.stream().map(AgentTool::getCode).collect(Collectors.toUnmodifiableSet());
  }

  private static Set<AgentTool> union(Set<AgentTool> first, Set<AgentTool> second) {
    EnumSet<AgentTool> combined = EnumSet.noneOf(AgentTool.class);
    combined.addAll(first);
    combined.addAll(second);
    return Collections.unmodifiableSet(combined);
  }
}
