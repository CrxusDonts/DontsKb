package com.donts.backend.agent.domain.task.model;

import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.Set;

/** 引擎与准入共用的稳定工具协议名常量；不含框架依赖。 */
public final class AgentToolNames {
  /** 远端工作区读取工具。 */
  public static final String READ_FILE = "read_file";

  /** 远端工作区写入工具。 */
  public static final String WRITE_FILE = "write_file";

  /** 远端工作区编辑工具。 */
  public static final String EDIT_FILE = "edit_file";

  /** 远端工作区检索工具。 */
  public static final String GREP_FILES = "grep_files";

  /** 远端工作区路径匹配工具。 */
  public static final String GLOB_FILES = "glob_files";

  /** 远端工作区目录工具。 */
  public static final String LIST_FILES = "list_files";

  /** 远端受控代码执行工具。 */
  public static final String EXECUTE = "execute";

  /** 加载 Agent Skill 工具。 */
  public static final String LOAD_SKILL_THROUGH_PATH = "load_skill_through_path";

  /** 主动将沙箱文件推送至右侧工作台产物视图。 */
  public static final String PUBLISH_WORKSPACE_OUTPUT = "publish_workspace_output";

  /** 将任务中途新读取的文章/收集材料及图片同步进沙箱 inputs/。 */
  public static final String SYNC_MATERIALS_TO_SANDBOX = "sync_materials_to_sandbox";

  /** 只读视觉检查沙箱工作区内的图片文件（不创建文档作品）。 */
  public static final String INSPECT_SANDBOX_IMAGE = "inspect_sandbox_image";

  /** 读取文章特殊块源码工具。 */
  public static final String READ_BLOCK_SOURCE = "read_block_source";

  /** 准备受控文档作品工具。 */
  public static final String PREPARE_DOCUMENT_ARTIFACT = "prepare_document_artifact";

  /** 检查受控文档作品工具。 */
  public static final String INSPECT_DOCUMENT_ARTIFACT = "inspect_document_artifact";

  /** 修正受控文档作品工具。 */
  public static final String REVISE_DOCUMENT_ARTIFACT = "revise_document_artifact";

  /** 放弃受控文档作品工具。 */
  public static final String DISCARD_DOCUMENT_ARTIFACT = "discard_document_artifact";

  /** 搜索知识库工具。 */
  public static final String SEARCH_KNOWLEDGE = "search_knowledge";

  /** 读取冻结知识材料工具。 */
  public static final String READ_DOCUMENT = "read_document";

  /** 读取收集条目工具。 */
  public static final String READ_CAPTURE = "read_capture";

  /** 创建收集条目提案工具。 */
  public static final String CREATE_CAPTURE_NOTE = "create_capture_note";

  /** 读取历史只读执行结果工具。 */
  public static final String READ_EXECUTION_RESULT = "read_execution_result";

  /** 查看已授权只读连接工具目录。 */
  public static final String LIST_CONNECTION_TOOLS = "list_connection_tools";

  /** 执行受控只读连接查询工具。 */
  public static final String QUERY_CONNECTION = "query_connection";

  /** 查看受控连接操作工具目录。 */
  public static final String LIST_CONNECTION_ACTIONS = "list_connection_actions";

  /** 准备受控连接操作提案工具。 */
  public static final String PREPARE_CONNECTION_ACTION = "prepare_connection_action";

  /** 申请任务所需外部连接业务范围。 */
  public static final String REQUEST_MCP_ACCESS = "request_mcp_access";

  /** 一层并行子任务工具。 */
  public static final String DELEGATE_TASKS = "delegate_tasks";

  /** 创建或管理原会话的定时任务。 */
  public static final String MANAGE_SCHEDULE = "manage_schedule";

  /** 查询文章原生能力工具。 */
  public static final String GET_DOCUMENT_CAPABILITIES = "get_document_capabilities";

  /** 读取文章目录和原生块工具。 */
  public static final String READ_DOCUMENT_BLOCKS = "read_document_blocks";

  /** 准备新建文档候选工具。 */
  public static final String PREPARE_DOCUMENT_CREATE = "prepare_document_create";

  /** 修正文档候选工具。 */
  public static final String REVISE_DOCUMENT_CANDIDATE = "revise_document_candidate";

  /** 放弃文档候选工具。 */
  public static final String DISCARD_DOCUMENT_CANDIDATE = "discard_document_candidate";

  /** 准备修改文档候选工具。 */
  public static final String PREPARE_DOCUMENT_EDIT = "prepare_document_edit";

  /** 检查文档候选工具。 */
  public static final String INSPECT_DOCUMENT_CANDIDATE = "inspect_document_candidate";

  /** 提交文章候选审批工具。 */
  public static final String APPLY_DOCUMENT_CANDIDATE = "apply_document_candidate";

  /** 向用户发起结构化确认或澄清工具。 */
  public static final String ASK_USER = "ask_user";

  /** 按服务端签发的可见短引用统一只读打开材料、文档、收集、产物、提案或任务。 */
  public static final String OPEN_REFERENCE = "open_reference";

  /** 检索会话已登记的工作对象。 */
  public static final String SEARCH_REFERENCES = "search_references";

  /** 从本轮用户原话观察稳定偏好。 */
  public static final String MEMORY_SAVE = "memory_save";

  /** 用本轮用户原话修正指定版本的偏好。 */
  public static final String MEMORY_CORRECT = "memory_correct";

  /** 按本轮用户明确要求撤回指定版本的偏好。 */
  public static final String MEMORY_FORGET = "memory_forget";

  /** 有界检索其他会话的已结束任务。 */
  public static final String RECALL_EPISODES = "recall_episodes";

  /** 新任务成组冻结的分层记忆工具。 */
  public static final Set<String> MEMORY_NAMES =
      Set.of(MEMORY_SAVE, MEMORY_CORRECT, MEMORY_FORGET, RECALL_EPISODES);

  /** 框架在远端文件系统上注册的七个工具。 */
  public static final Set<String> SANDBOX_FILESYSTEM_NAMES =
      Set.of(READ_FILE, WRITE_FILE, EDIT_FILE, GREP_FILES, GLOB_FILES, LIST_FILES, EXECUTE);

  /** 通用任务按需使用的受限远端工具目录。 */
  public static final Set<String> SANDBOX_NAMES =
      union(
          SANDBOX_FILESYSTEM_NAMES,
          Set.of(PUBLISH_WORKSPACE_OUTPUT, SYNC_MATERIALS_TO_SANDBOX, INSPECT_SANDBOX_IMAGE));

  /** 需产品审批或授权边界确认的正式写入工具。 */
  public static final Set<String> WRITES =
      Set.of(
          APPLY_DOCUMENT_CANDIDATE,
          CREATE_CAPTURE_NOTE,
          PREPARE_CONNECTION_ACTION,
          REQUEST_MCP_ACCESS);

  /** 通用任务的基础必需业务工具集合。 */
  public static final Set<String> CORE_NAMES =
      Set.of(
          OPEN_REFERENCE,
          READ_BLOCK_SOURCE,
          PREPARE_DOCUMENT_ARTIFACT,
          INSPECT_DOCUMENT_ARTIFACT,
          SEARCH_KNOWLEDGE,
          READ_DOCUMENT,
          READ_CAPTURE,
          CREATE_CAPTURE_NOTE,
          LIST_CONNECTION_TOOLS,
          QUERY_CONNECTION,
          LIST_CONNECTION_ACTIONS,
          PREPARE_CONNECTION_ACTION,
          GET_DOCUMENT_CAPABILITIES,
          READ_DOCUMENT_BLOCKS,
          PREPARE_DOCUMENT_CREATE,
          PREPARE_DOCUMENT_EDIT,
          INSPECT_DOCUMENT_CANDIDATE,
          APPLY_DOCUMENT_CANDIDATE);

  /** 只读连接查询工具名集合。 */
  public static final Set<String> MCP_READ_NAMES = Set.of(LIST_CONNECTION_TOOLS, QUERY_CONNECTION);

  /** 外部连接操作提案工具名集合。 */
  public static final Set<String> MCP_ACTION_NAMES =
      Set.of(LIST_CONNECTION_ACTIONS, PREPARE_CONNECTION_ACTION);

  /** 基础作品工具名集合。 */
  public static final Set<String> DOCUMENT_ARTIFACT_BASE_NAMES =
      Set.of(PREPARE_DOCUMENT_ARTIFACT, INSPECT_DOCUMENT_ARTIFACT);

  /** 修正与恢复相关的统一增强工具名集合。 */
  public static final Set<String> REFINEMENT_NAMES =
      Set.of(
          REVISE_DOCUMENT_CANDIDATE,
          REVISE_DOCUMENT_ARTIFACT,
          READ_EXECUTION_RESULT,
          DISCARD_DOCUMENT_CANDIDATE,
          DISCARD_DOCUMENT_ARTIFACT);

  /** 完整的作品候选工具组；未配置作品存储时整组省略。 */
  public static final Set<String> DOCUMENT_ARTIFACT_NAMES =
      union(
          DOCUMENT_ARTIFACT_BASE_NAMES,
          Set.of(REVISE_DOCUMENT_ARTIFACT, DISCARD_DOCUMENT_ARTIFACT));

  /** 不依赖联网、技能或沙箱的当前产品工具目录，作品工具另按可用类型裁剪。 */
  public static final Set<String> STANDARD_NAMES =
      union(
          union(CORE_NAMES, REFINEMENT_NAMES),
          union(
              MEMORY_NAMES,
              Set.of(
                  ASK_USER,
                  REQUEST_MCP_ACCESS,
                  DELEGATE_TASKS,
                  SEARCH_REFERENCES,
                  MANAGE_SCHEDULE)));

  private AgentToolNames() {}

  /** 取本次已授权工具中需要产品审批的子集。 */
  public static Set<String> approvalsFor(Set<String> toolNames) {
    Set<String> approvals = new HashSet<>(WRITES);
    approvals.retainAll(toolNames);
    return Set.copyOf(approvals);
  }

  /** 合并两个不可变字符串集合。 */
  public static Set<String> union(Set<String> first, Set<String> second) {
    Set<String> combined = new LinkedHashSet<>(first);
    combined.addAll(second);
    return Collections.unmodifiableSet(combined);
  }
}
