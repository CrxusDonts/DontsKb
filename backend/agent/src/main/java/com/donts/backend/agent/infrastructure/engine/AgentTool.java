package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactTool;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentTool;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 引擎认可的固定工具身份；能力工具仍负责schema/执行，目录统一负责分组与任务ACL。
 */
@Getter
@RequiredArgsConstructor
public enum AgentTool {
  /**
   * 远端工作区读取。
   */
  READ_FILE(AgentToolNames.READ_FILE, "读取沙箱文件"),
  /**
   * 远端工作区写入。
   */
  WRITE_FILE(AgentToolNames.WRITE_FILE, "写入沙箱文件"),
  /**
   * 远端工作区局部编辑。
   */
  EDIT_FILE(AgentToolNames.EDIT_FILE, "修正沙箱文件"),
  /**
   * 远端工作区检索。
   */
  GREP_FILES(AgentToolNames.GREP_FILES, "检索沙箱文件"),
  /**
   * 远端工作区路径匹配。
   */
  GLOB_FILES(AgentToolNames.GLOB_FILES, "查找沙箱路径"),
  /**
   * 远端工作区目录。
   */
  LIST_FILES(AgentToolNames.LIST_FILES, "列出沙箱文件"),
  /**
   * 明确授权的远端代码执行。
   */
  EXECUTE(AgentToolNames.EXECUTE, "执行沙箱代码"),

  /**
   * 受控源码读取。
   */
  READ_BLOCK_SOURCE(ArtifactTool.SOURCE.getCode(), "读取实际块源码"),
  /**
   * 作品准备。
   */
  PREPARE_DOCUMENT_ARTIFACT(
      ArtifactTool.PREPARE.getCode(), "准备受控作品", AgentPrompt.DOCUMENT_ARTIFACT),
  /**
   * 作品核对。
   */
  INSPECT_DOCUMENT_ARTIFACT(ArtifactTool.INSPECT.getCode(), "检查作品"),
  /** 根据精确引用修正作品。 */
  REVISE_DOCUMENT_ARTIFACT(AgentToolNames.REVISE_DOCUMENT_ARTIFACT, "修正作品"),
  /** 显式放弃尚未绑定的作品。 */
  DISCARD_DOCUMENT_ARTIFACT(AgentToolNames.DISCARD_DOCUMENT_ARTIFACT, "放弃作品"),
  /**
   * 搜索本人知识库。
   */
  SEARCH_KNOWLEDGE(KnowledgeTools.SEARCH, "搜索知识库"),
  /**
   * 读取冻结知识材料。
   */
  READ_DOCUMENT(KnowledgeTools.READ, "读取知识材料", AgentPrompt.KNOWLEDGE),
  /**
   * 读取收集上下文。
   */
  READ_CAPTURE(CaptureTools.READ, "读取收集条目"),
  /** 读取本任务内已持久化的原始只读结果。 */
  READ_EXECUTION_RESULT(AgentToolNames.READ_EXECUTION_RESULT, "读取历史只读结果"),
  /**
   * 准备受控收集写入。
   */
  CREATE_CAPTURE(CaptureTools.CREATE, "创建收集条目"),
  /**
   * 查看已授权只读连接目录。
   */
  LIST_CONNECTION_TOOLS(McpTools.LIST, "查看连接查询工具"),
  /**
   * 执行受控只读连接查询。
   */
  QUERY_CONNECTION(McpTools.QUERY, "查询连接"),
  /**
   * 查看受控连接操作目录。
   */
  LIST_CONNECTION_ACTIONS(McpActionTools.LIST, "查看连接操作"),
  /**
   * 准备外部操作提案。
   */
  PREPARE_CONNECTION_ACTION(McpActionTools.PREPARE, "准备连接操作提案"),

  /** 按需申请当前任务的连接业务授权。 */
  REQUEST_MCP_ACCESS(AgentToolNames.REQUEST_MCP_ACCESS, "申请连接业务授权"),

  /** 管理本会话的定时任务。 */
  MANAGE_SCHEDULE(AgentToolNames.MANAGE_SCHEDULE, "管理定时任务", AgentPrompt.SCHEDULE),

  /** 按独立任务分工的单层子 Agent。 */
  DELEGATE_TASKS(AgentToolNames.DELEGATE_TASKS, "委派并行子任务", AgentPrompt.DELEGATE_TASKS),
  /**
   * 查询当前文章内容规则。
   */
  DOCUMENT_CAPABILITIES(DocumentTool.CAPABILITIES.getCode(), "查询文章格式能力"),
  /**
   * 读取文章目录和原生块。
   */
  READ_DOCUMENT_BLOCKS(DocumentTool.READ.getCode(), "读取文章结构"),
  /**
   * 准备原生新建候选。
   */
  PREPARE_DOCUMENT_CREATE(DocumentTool.CREATE.getCode(), "准备新建文章候选"),
  /** 根据精确引用修正文档候选。 */
  REVISE_DOCUMENT_CANDIDATE(AgentToolNames.REVISE_DOCUMENT_CANDIDATE, "修正文档候选"),
  /** 显式放弃尚未提交的候选。 */
  DISCARD_DOCUMENT_CANDIDATE(AgentToolNames.DISCARD_DOCUMENT_CANDIDATE, "放弃文档候选"),
  /**
   * 准备原生修改候选；历史编辑任务沿用相同协议名。
   */
  PREPARE_DOCUMENT_EDIT(DocumentTool.EDIT.getCode(), "准备文章修改候选", AgentPrompt.DOCUMENT),
  /**
   * 检查已保存的候选。
   */
  INSPECT_DOCUMENT_CANDIDATE(DocumentTool.INSPECT.getCode(), "检查文章候选"),
  /**
   * 请求正式产品审批。
   */
  APPLY_DOCUMENT_CANDIDATE(DocumentTool.REQUEST.getCode(), "执行文章候选"),
  /**
   * Tavily有界搜索。
   */
  TAVILY_SEARCH(TavilyOperation.SEARCH.getCode(), "搜索互联网", AgentPrompt.TAVILY),
  /**
   * Tavily网页提取。
   */
  TAVILY_EXTRACT(TavilyOperation.EXTRACT.getCode(), "提取公开网页"),
  /**
   * Tavily同站爬取。
   */
  TAVILY_CRAWL(TavilyOperation.CRAWL.getCode(), "爬取公开站点"),
  /**
   * Tavily异步研究。
   */
  TAVILY_RESEARCH(TavilyOperation.RESEARCH.getCode(), "发起网络研究"),
  /**
   * Tavily研究结果读取。
   */
  TAVILY_RESEARCH_RESULT(TavilyOperation.RESULT.getCode(), "读取网络研究结果"),
  /**
   * 加载受信任的固定个人技能。
   */
  LOAD_SKILL(AgentToolNames.LOAD_SKILL_THROUGH_PATH, "加载可信技能", AgentPrompt.AGENT_SKILLS),
  /**
   * 主动推送工作区文件至右侧工作台产物区。
   */
  PUBLISH_WORKSPACE_OUTPUT(AgentToolNames.PUBLISH_WORKSPACE_OUTPUT, "发布工作区产物", AgentPrompt.SANDBOX),
  /**
   * 按需将新读取的文章和收集材料同步进沙箱 inputs/。
   */
  SYNC_MATERIALS_TO_SANDBOX(AgentToolNames.SYNC_MATERIALS_TO_SANDBOX, "同步阅读材料进沙箱"),
  /**
   * 只读视觉检查沙箱工作区内的图片文件，不创建文档作品。
   */
  INSPECT_SANDBOX_IMAGE(AgentToolNames.INSPECT_SANDBOX_IMAGE, "视觉检查沙箱图片"),
  /**
   * 按服务端签发的短句柄统一只读打开或检索本会话中的工作对象。
   */
  OPEN_REFERENCE(AgentToolNames.OPEN_REFERENCE, "打开本会话引用"),
  /** 按标题和类型检索会话引用。 */
  SEARCH_REFERENCES(AgentToolNames.SEARCH_REFERENCES, "检索本会话引用"),
  /**
   * 向用户发起结构化确认或补充信息请求。
   */
  ASK_USER(AgentToolNames.ASK_USER, "向用户确认"),

  /** 观察长期个人偏好。 */
  MEMORY_SAVE(AgentToolNames.MEMORY_SAVE, "记住个人偏好", AgentPrompt.LAYERED_MEMORY),

  /** 修正长期个人偏好。 */
  MEMORY_CORRECT(AgentToolNames.MEMORY_CORRECT, "修正个人偏好"),

  /** 撤回长期个人偏好。 */
  MEMORY_FORGET(AgentToolNames.MEMORY_FORGET, "忘记个人偏好"),

  /** 召回本人其他会话的任务经历。 */
  RECALL_EPISODES(AgentToolNames.RECALL_EPISODES, "回查以往任务");

  /**
   * 原有模型工具协议编码，复用能力端定义，不向SDK发送枚举名或序号。
   */
  private final String code;

  /**
   * 固定身份的中文含义；详细工具描述仍由所属能力维护。
   */
  private final String desc;

  /** 只有需要跨工具做选择时才向主角色贡献指引。 */
  private final AgentPrompt guidance;

  AgentTool(String code, String desc) {
    this(code, desc, null);
  }

  /**
   * 按稳定协议编码解析工具枚举，未匹配时按非法输入拒绝。
   *
   * @param code 工具协议编码
   * @return 对应工具枚举
   */
  public static AgentTool fromCode(String code) {
    return find(code).orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
  }

  /**
   * 边界查找；未知或空名称由任务ACL明确拒绝，绝不回退默认工具。
   */
  public static Optional<AgentTool> find(String code) {
    for (AgentTool tool : values()) {
      if (tool.code.equals(code)) {
        return Optional.of(tool);
      }
    }
    return Optional.empty();
  }
}
