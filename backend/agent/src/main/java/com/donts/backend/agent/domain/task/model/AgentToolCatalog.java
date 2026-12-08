package com.donts.backend.agent.domain.task.model;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

/**
 * Agent 全部 24 个原语工具（含历史 create_capture 兼容项）与内置执行项的单一服务端权威元数据目录。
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
    // 1. 可连续折叠的只读批处理工具（7 个）。
    register(map, AgentToolNames.READ_DOC, "读取文档", ToolCategory.READ, true);
    register(map, AgentToolNames.SEARCH, "检索知识与引用", ToolCategory.SEARCH, true);
    register(map, AgentToolNames.READ_REF, "读取引用材料", ToolCategory.READ, true);
    register(map, AgentToolNames.READ_FILE, "读取代码文件", ToolCategory.READ, true);
    register(map, AgentToolNames.WEB_SEARCH, "搜索互联网", ToolCategory.SEARCH, true);
    register(map, AgentToolNames.WEB_FETCH, "提取网页", ToolCategory.READ, true);
    register(map, AgentToolNames.MCP_DISCOVER, "查看外部服务", ToolCategory.MCP, true);

    // 2. 沙箱写入、终端执行与工作区产物工具（4 个）。
    register(map, AgentToolNames.WRITE_FILE, "编写代码文件", ToolCategory.WRITE, false);
    register(map, AgentToolNames.EDIT_FILE, "修改代码文件", ToolCategory.WRITE, false);
    register(map, AgentToolNames.EXECUTE, "运行代码", ToolCategory.TERMINAL, false);
    register(map, AgentToolNames.PUBLISH_OUTPUT, "发布工作区产物", ToolCategory.WRITE, false);

    // 3. 文档直写、局部编辑、图表渲染与系统领域管理工具（8 个，含历史 create_capture 兼容项）。
    register(map, AgentToolNames.WRITE_DOC, "创建文档", ToolCategory.WRITE, false);
    register(map, AgentToolNames.EDIT_DOC, "编辑文档", ToolCategory.WRITE, false);
    register(map, AgentToolNames.RENDER_DIAGRAM, "渲染图表", ToolCategory.WRITE, false);
    register(map, AgentToolNames.CREATE_CAPTURE, "整理收集条目", ToolCategory.WRITE, false);
    register(map, AgentToolNames.CAPTURE, "管理收集箱", ToolCategory.WRITE, false);
    register(map, AgentToolNames.MANAGE_DOC, "管理文档", ToolCategory.WRITE, false);
    register(map, AgentToolNames.MANAGE_BLOG, "管理博客与分享", ToolCategory.WRITE, false);
    register(map, AgentToolNames.WORKSPACE, "管理工作区", ToolCategory.OTHER, false);

    // 4. 外部服务调用、子任务委派、定时任务、个人记忆、交互、技能与压缩（6 工具 + 1 内部项）。
    register(map, AgentToolNames.MCP_CALL, DYNAMIC_MCP_LABEL, ToolCategory.MCP, false);
    register(map, AgentToolNames.DELEGATE_TASKS, "分派子任务", ToolCategory.DELEGATION, false);
    register(map, AgentToolNames.MANAGE_SCHEDULE, "管理定时计划", ToolCategory.SCHEDULE, false);
    register(map, AgentToolNames.MEMORY, "管理个人记忆", ToolCategory.MEMORY, false);
    register(map, AgentToolNames.ASK_USER, "向用户确认", ToolCategory.OTHER, false);
    register(map, AgentToolNames.LOAD_SKILL, "加载技能", ToolCategory.OTHER, false);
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
