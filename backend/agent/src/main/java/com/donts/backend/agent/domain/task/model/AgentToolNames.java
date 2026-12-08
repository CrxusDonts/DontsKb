package com.donts.backend.agent.domain.task.model;

import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.Set;

/** 引擎与准入共用的 24 原语稳定工具协议名常量；不含框架依赖。 */
public final class AgentToolNames {
  /** 读取知识文档正文、大纲或单块工具。 */
  public static final String READ_DOC = "read_doc";

  /** 一步创建知识文档工具。 */
  public static final String WRITE_DOC = "write_doc";

  /** 局部编辑知识文档工具。 */
  public static final String EDIT_DOC = "edit_doc";

  /** 离线渲染 Mermaid / DrawIO / HTML 预览图并生成永久资产工具（仅 E2B 配置时挂载）。 */
  public static final String RENDER_DIAGRAM = "render_diagram";

  /** 远端工作区读取工具。 */
  public static final String READ_FILE = "read_file";

  /** 远端工作区写入工具。 */
  public static final String WRITE_FILE = "write_file";

  /** 远端工作区局部编辑工具。 */
  public static final String EDIT_FILE = "edit_file";

  /** 远端受控代码与 Shell 命令执行工具。 */
  public static final String EXECUTE = "execute";

  /** 主动将沙箱文件推送至右侧工作台产物视图。 */
  public static final String PUBLISH_OUTPUT = "publish_output";

  /** 统一检索本人知识文档、收集卡片与会话工作集引用。 */
  public static final String SEARCH = "search";

  /** 按工作集短句柄、收集 ID 或文档 ID 分页读取引用材料并附来源链接。 */
  public static final String READ_REF = "read_ref";

  /** 历史纯文字收集条目工具名（仅保留历史任务与轨迹兼容，新任务由 {@link #CAPTURE} 替代）。 */
  public static final String CREATE_CAPTURE = "create_capture";

  /** 收集箱统一读写与治理工具（列表、统计、详情、标签、条目、归档/恢复、晋升与快照刷新）。 */
  public static final String CAPTURE = "capture";

  /** 文档结构、标签、双向链接、版本快照、收藏、回收站与附件管理工具。 */
  public static final String MANAGE_DOC = "manage_doc";

  /** 博客公开文章、标签与分享链接管理工具（发布与创建公开分享强制人工确认）。 */
  public static final String MANAGE_BLOG = "manage_blog";

  /** 工作区活动、导航、偏好设置、技能、会话与定时计划管理工具。 */
  public static final String WORKSPACE = "workspace";

  /** 基于 Tavily 的公开互联网搜索工具。 */
  public static final String WEB_SEARCH = "web_search";

  /** 基于 Tavily Extract 的公开网页正文提取工具（最多 3 个 URL）。 */
  public static final String WEB_FETCH = "web_fetch";

  /** 向用户发起结构化确认或澄清工具。 */
  public static final String ASK_USER = "ask_user";

  /** 一层只读并行子任务委派工具。 */
  public static final String DELEGATE_TASKS = "delegate_tasks";

  /** 创建或管理本会话的定时任务工具。 */
  public static final String MANAGE_SCHEDULE = "manage_schedule";

  /** 按需加载 Agent Skill 及其附带文件工具。 */
  public static final String LOAD_SKILL = "load_skill";

  /** 统一管理个人偏好记忆与跨会话情景召回工具。 */
  public static final String MEMORY = "memory";

  /** 发现当前账号与任务可用的 MCP 连接及工具 Schema。 */
  public static final String MCP_DISCOVER = "mcp_discover";

  /** 统一执行 MCP 只读查询、写入提案或权限申请工具。 */
  public static final String MCP_CALL = "mcp_call";

  /** 框架在远端文件系统上注册的四个核心工具（目录检索由 execute shell 命令替代）。 */
  public static final Set<String> SANDBOX_FILESYSTEM_NAMES =
      Set.of(READ_FILE, WRITE_FILE, EDIT_FILE, EXECUTE);

  /** 通用任务按需使用的受限远端沙箱工具目录（5 个）。 */
  public static final Set<String> SANDBOX_NAMES =
      union(SANDBOX_FILESYSTEM_NAMES, Set.of(PUBLISH_OUTPUT));

  /** 仅在配置 E2B 渲染环境时挂载的图表离线渲染工具集合（1 个）。 */
  public static final Set<String> DIAGRAM_RENDER_NAMES = Set.of(RENDER_DIAGRAM);

  /** 仅在账号配置 Tavily 时挂载的联网检索工具集合（2 个）。 */
  public static final Set<String> WEB_NAMES = Set.of(WEB_SEARCH, WEB_FETCH);

  /** 仅在账号存在 MCP 连接或任务授权时挂载的外部连接工具集合（2 个）。 */
  public static final Set<String> MCP_NAMES = Set.of(MCP_DISCOVER, MCP_CALL);

  /** 需产品审批或授权边界确认的正式写入工具集合。 */
  public static final Set<String> WRITES =
      Set.of(
          WRITE_DOC,
          EDIT_DOC,
          CREATE_CAPTURE,
          CAPTURE,
          MANAGE_DOC,
          MANAGE_BLOG,
          WORKSPACE,
          MCP_CALL);

  /** 所有任务必选的 9 个核心知识、引用与系统领域原语工具（交互、子任务与定时任务按准入策略附加）。 */
  public static final Set<String> MANDATORY_CORE_NAMES =
      Set.of(
          READ_DOC,
          WRITE_DOC,
          EDIT_DOC,
          SEARCH,
          READ_REF,
          CAPTURE,
          MANAGE_DOC,
          MANAGE_BLOG,
          WORKSPACE);

  /** 非定时任务默认常驻的 12 个核心原语工具集合。 */
  public static final Set<String> CORE_NAMES =
      union(MANDATORY_CORE_NAMES, Set.of(ASK_USER, DELEGATE_TASKS, MANAGE_SCHEDULE));

  private AgentToolNames() {}

  /**
   * 取本次已授权工具中需要产品审批或授权确认的子集。
   *
   * @param toolNames 本次准入冻结的工具名集合
   * @return 对应的正式写入审批工具子集
   */
  public static Set<String> approvalsFor(Set<String> toolNames) {
    Set<String> approvals = new HashSet<>(WRITES);
    approvals.retainAll(toolNames);
    return Set.copyOf(approvals);
  }

  /**
   * 合并两个不可变字符串集合并保持顺序。
   *
   * @param first 第一个集合
   * @param second 第二个集合
   * @return 不可变并集
   */
  public static Set<String> union(Set<String> first, Set<String> second) {
    Set<String> combined = new LinkedHashSet<>(first);
    combined.addAll(second);
    return Collections.unmodifiableSet(combined);
  }
}
