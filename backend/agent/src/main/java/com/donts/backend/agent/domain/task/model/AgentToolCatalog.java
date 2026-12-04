package com.donts.backend.agent.domain.task.model;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

/**
 * Agent 全部内置工具与执行项的单一服务端权威元数据目录。
 *
 * <p>集中维护每个工具的中文展示标签、语义分类与只读批处理折叠标记，避免 Web、Flutter 与后端各自漂移。
 */
public final class AgentToolCatalog {
  /** 模型准备工具调用参数时的活动状态前缀。 */
  private static final String PREPARING_PREFIX = "preparing:";

  /** 未知工具的默认展示标签。 */
  private static final String DEFAULT_LABEL = "工具操作";

  /** 动态 MCP 工具的默认展示标签。 */
  private static final String DYNAMIC_MCP_LABEL = "调用外部服务";

  /** Tavily 搜索工具协议名。 */
  public static final String TAVILY_SEARCH = "tavily_search";

  /** Tavily 网页提取工具协议名。 */
  public static final String TAVILY_EXTRACT = "tavily_extract";

  /** Tavily 同站爬取工具协议名。 */
  public static final String TAVILY_CRAWL = "tavily_crawl";

  /** Tavily 异步研究工具协议名。 */
  public static final String TAVILY_RESEARCH = "tavily_research";

  /** Tavily 异步研究结果读取工具协议名。 */
  public static final String TAVILY_RESEARCH_RESULT = "tavily_research_result";

  /** 框架进入任务规划模式工具名。 */
  public static final String PLAN_ENTER = "plan_enter";

  /** 框架更新任务计划工具名。 */
  public static final String PLAN_WRITE = "plan_write";

  /** 任务内 L2 自动上下文压缩执行项固定名称。 */
  public static final String CONTEXT_COMPACTION = "context_compaction";

  /** 按精确协议名索引的不可变工具元数据表。 */
  private static final Map<String, AgentToolMetadata> ENTRIES = buildEntries();

  private AgentToolCatalog() {}

  /**
   * 按精确工具名查找已登记元数据。
   *
   * @param toolName 工具协议名（可含 {@code preparing:} 前缀）
   * @return 已登记的工具元数据，未知工具返回空
   */
  public static Optional<AgentToolMetadata> find(String toolName) {
    String normalized = normalizeName(toolName);
    if (normalized.isEmpty()) {
      return Optional.empty();
    }
    return Optional.ofNullable(ENTRIES.get(normalized));
  }

  /**
   * 解析任意工具或执行项的权威展示元数据；未在静态目录登记时给出安全兜底分类与标签。
   *
   * @param toolName 工具协议名（可含 {@code preparing:} 前缀）
   * @return 不可为空的权威展示元数据
   */
  public static AgentToolMetadata resolve(String toolName) {
    String normalized = normalizeName(toolName);
    if (normalized.isEmpty()) {
      return new AgentToolMetadata("", DEFAULT_LABEL, ToolCategory.OTHER, false);
    }
    AgentToolMetadata known = ENTRIES.get(normalized);
    if (known != null) {
      return known;
    }
    if (normalized.startsWith("mcp_")) {
      return new AgentToolMetadata(normalized, DYNAMIC_MCP_LABEL, ToolCategory.MCP, false);
    }
    return new AgentToolMetadata(normalized, DEFAULT_LABEL, ToolCategory.OTHER, false);
  }

  /**
   * 返回已登记的全部静态工具元数据只读视图。
   *
   * @return 不可变工具元数据映射表
   */
  public static Map<String, AgentToolMetadata> all() {
    return ENTRIES;
  }

  private static String normalizeName(String raw) {
    if (raw == null || raw.isBlank()) {
      return "";
    }
    String trimmed = raw.strip();
    if (trimmed.startsWith(PREPARING_PREFIX)) {
      return trimmed.substring(PREPARING_PREFIX.length()).strip();
    }
    return trimmed;
  }

  private static Map<String, AgentToolMetadata> buildEntries() {
    Map<String, AgentToolMetadata> map = new LinkedHashMap<>();
    // 1. 21 个可连续折叠的只读批处理工具。
    register(map, AgentToolNames.READ_DOCUMENT_BLOCKS, "读取文章结构", ToolCategory.READ, true);
    register(map, AgentToolNames.READ_BLOCK_SOURCE, "读取图表源码", ToolCategory.READ, true);
    register(map, AgentToolNames.READ_DOCUMENT, "读取材料", ToolCategory.READ, true);
    register(map, AgentToolNames.SEARCH_KNOWLEDGE, "搜索知识库", ToolCategory.SEARCH, true);
    register(map, AgentToolNames.READ_CAPTURE, "读取收集条目", ToolCategory.READ, true);
    register(map, AgentToolNames.SEARCH_REFERENCES, "检索会话引用", ToolCategory.SEARCH, true);
    register(map, AgentToolNames.OPEN_REFERENCE, "打开引用对象", ToolCategory.READ, true);
    register(map, AgentToolNames.READ_EXECUTION_RESULT, "读取执行结果", ToolCategory.READ, true);
    register(map, AgentToolNames.READ_FILE, "读取代码文件", ToolCategory.READ, true);
    register(map, AgentToolNames.LIST_FILES, "查看工作区", ToolCategory.READ, true);
    register(map, AgentToolNames.GLOB_FILES, "查找工作区文件", ToolCategory.SEARCH, true);
    register(map, AgentToolNames.GREP_FILES, "检索工作区内容", ToolCategory.SEARCH, true);
    register(map, TAVILY_SEARCH, "搜索互联网", ToolCategory.SEARCH, true);
    register(map, TAVILY_EXTRACT, "提取网页", ToolCategory.READ, true);
    register(map, TAVILY_CRAWL, "爬取站点", ToolCategory.SEARCH, true);
    register(map, AgentToolNames.LIST_CONNECTION_TOOLS, "查看可用服务", ToolCategory.MCP, true);
    register(map, AgentToolNames.LIST_CONNECTION_ACTIONS, "检查可用服务操作", ToolCategory.MCP, true);
    register(map, AgentToolNames.QUERY_CONNECTION, "查询服务", ToolCategory.MCP, true);
    register(map, AgentToolNames.GET_DOCUMENT_CAPABILITIES, "了解文章格式", ToolCategory.READ, true);
    register(map, AgentToolNames.INSPECT_DOCUMENT_ARTIFACT, "检查图表作品", ToolCategory.READ, true);
    register(map, AgentToolNames.INSPECT_DOCUMENT_CANDIDATE, "检查文章候选", ToolCategory.READ, true);

    // 2. 沙箱写入、终端执行与工作区产物工具。
    register(map, AgentToolNames.WRITE_FILE, "编写代码文件", ToolCategory.WRITE, false);
    register(map, AgentToolNames.EDIT_FILE, "修改代码文件", ToolCategory.WRITE, false);
    register(map, AgentToolNames.EXECUTE, "运行代码", ToolCategory.TERMINAL, false);
    register(map, AgentToolNames.PUBLISH_WORKSPACE_OUTPUT, "发布工作区产物", ToolCategory.WRITE, false);
    register(map, AgentToolNames.SYNC_MATERIALS_TO_SANDBOX, "同步材料到沙箱", ToolCategory.WRITE, false);
    register(map, AgentToolNames.INSPECT_SANDBOX_IMAGE, "查看沙箱图片", ToolCategory.READ, false);

    // 3. 文档、作品与收集写入工具。
    register(map, AgentToolNames.PREPARE_DOCUMENT_ARTIFACT, "生成图表作品", ToolCategory.WRITE, false);
    register(map, AgentToolNames.REVISE_DOCUMENT_ARTIFACT, "修订图表作品", ToolCategory.WRITE, false);
    register(map, AgentToolNames.DISCARD_DOCUMENT_ARTIFACT, "放弃图表作品", ToolCategory.WRITE, false);
    register(map, AgentToolNames.PREPARE_DOCUMENT_CREATE, "生成文章候选", ToolCategory.WRITE, false);
    register(map, AgentToolNames.PREPARE_DOCUMENT_EDIT, "生成修改候选", ToolCategory.WRITE, false);
    register(map, AgentToolNames.REVISE_DOCUMENT_CANDIDATE, "修订文章候选", ToolCategory.WRITE, false);
    register(map, AgentToolNames.DISCARD_DOCUMENT_CANDIDATE, "放弃文章候选", ToolCategory.WRITE, false);
    register(map, AgentToolNames.APPLY_DOCUMENT_CANDIDATE, "保存文章", ToolCategory.WRITE, false);
    register(map, AgentToolNames.CREATE_CAPTURE_NOTE, "整理收集条目", ToolCategory.WRITE, false);

    // 4. 外部连接操作、联网研究、子任务委派、定时任务、个人记忆、交互与压缩。
    register(map, AgentToolNames.PREPARE_CONNECTION_ACTION, "准备服务操作提案", ToolCategory.MCP, false);
    register(map, AgentToolNames.REQUEST_MCP_ACCESS, "申请服务授权", ToolCategory.MCP, false);
    register(map, TAVILY_RESEARCH, "发起网络研究", ToolCategory.SEARCH, false);
    register(map, TAVILY_RESEARCH_RESULT, "查询研究结果", ToolCategory.READ, false);
    register(map, AgentToolNames.DELEGATE_TASKS, "分派子任务", ToolCategory.DELEGATION, false);
    register(map, AgentToolNames.MANAGE_SCHEDULE, "管理定时计划", ToolCategory.SCHEDULE, false);
    register(map, AgentToolNames.MEMORY_SAVE, "记住个人偏好", ToolCategory.MEMORY, false);
    register(map, AgentToolNames.MEMORY_CORRECT, "修正个人偏好", ToolCategory.MEMORY, false);
    register(map, AgentToolNames.MEMORY_FORGET, "忘记个人偏好", ToolCategory.MEMORY, false);
    register(map, AgentToolNames.RECALL_EPISODES, "回查以往任务", ToolCategory.MEMORY, false);
    register(map, AgentToolNames.ASK_USER, "向用户确认", ToolCategory.OTHER, false);
    register(map, AgentToolNames.LOAD_SKILL_THROUGH_PATH, "加载技能", ToolCategory.OTHER, false);
    register(map, PLAN_ENTER, "梳理任务目标", ToolCategory.OTHER, false);
    register(map, PLAN_WRITE, "更新工作计划", ToolCategory.OTHER, false);
    register(map, CONTEXT_COMPACTION, "自动压缩上下文", ToolCategory.COMPACTION, false);
    return Collections.unmodifiableMap(map);
  }

  private static void register(
      Map<String, AgentToolMetadata> target,
      String name,
      String label,
      ToolCategory category,
      boolean batchable) {
    AgentToolMetadata metadata = new AgentToolMetadata(name, label, category, batchable);
    if (target.put(name, metadata) != null) {
      throw new IllegalStateException("Duplicate tool metadata registration: " + name);
    }
  }
}
