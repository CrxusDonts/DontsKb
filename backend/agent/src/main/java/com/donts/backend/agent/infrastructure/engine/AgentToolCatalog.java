package com.donts.backend.agent.infrastructure.engine;

import static com.donts.backend.agent.infrastructure.engine.AgentTool.*;

import java.util.Collections;
import java.util.EnumSet;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 通用 Agent 的唯一工具目录；新工具须同时接入装配、能力快照与产品审批边界。
 */
public final class AgentToolCatalog {
  /** 框架在明确的远端文件系统上注册的七个工具。 */
  public static final Set<String> SANDBOX_FILESYSTEM_NAMES =
      codes(
          EnumSet.of(
              READ_FILE, WRITE_FILE, EDIT_FILE, GREP_FILES, GLOB_FILES, LIST_FILES, EXECUTE));

  /** 通用任务按需使用的受限远端沙箱工具目录。 */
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
              PUBLISH_WORKSPACE_OUTPUT,
              SYNC_MATERIALS_TO_SANDBOX,
              INSPECT_SANDBOX_IMAGE));

  /** 需产品审批或收集授权边界确认的正式写入工具。 */
  public static final Set<String> WRITES =
      codes(
          EnumSet.of(
              APPLY_DOCUMENT_CANDIDATE,
              CREATE_CAPTURE,
              PREPARE_CONNECTION_ACTION,
              REQUEST_MCP_ACCESS));

  /** 通用任务必需核心能力，使用工具枚举身份而非零散白名单。 */
  private static final Set<AgentTool> CORE =
      Collections.unmodifiableSet(
          EnumSet.of(
              OPEN_REFERENCE,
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

  /** 每个通用任务的基础业务工具协议名集合。 */
  public static final Set<String> CORE_NAMES = codes(CORE);

  /** 由服务端配置整体启用或缺省的 Tavily 联网能力。 */
  private static final Set<AgentTool> TAVILY =
      Collections.unmodifiableSet(
          EnumSet.of(
              TAVILY_SEARCH,
              TAVILY_EXTRACT,
              TAVILY_CRAWL,
              TAVILY_RESEARCH,
              TAVILY_RESEARCH_RESULT));

  /** 通用任务的最大已实现非沙箱目录。 */
  private static final Set<AgentTool> UNIFIED =
      union(
          union(CORE, TAVILY),
          EnumSet.of(
              REVISE_DOCUMENT_CANDIDATE,
              REVISE_DOCUMENT_ARTIFACT,
              READ_EXECUTION_RESULT,
              DISCARD_DOCUMENT_CANDIDATE,
              DISCARD_DOCUMENT_ARTIFACT,
              LOAD_SKILL,
              ASK_USER,
              REQUEST_MCP_ACCESS,
              DELEGATE_TASKS,
              MEMORY_SAVE,
              MEMORY_CORRECT,
              MEMORY_FORGET,
              RECALL_EPISODES));

  /** 固定最大基础目录；Tavily 五工具按服务端配置整体启用或整体缺省。 */
  public static final Set<String> NAMES = codes(union(CORE, TAVILY));

  /** 受能力快照约束的所有已实现非沙箱模型工具。 */
  public static final Set<String> ALL_NAMES = codes(UNIFIED);

  private AgentToolCatalog() {}

  /**
   * 校验指定工具名是否属于当前平台认可的通用任务或沙箱工具集合。
   *
   * @param code 工具协议名称
   * @return 允许时返回 true
   */
  public static boolean allows(String code) {
    return AgentTool.find(code)
        .map(tool -> UNIFIED.contains(tool) || SANDBOX_NAMES.contains(code))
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
