package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Optional;
import lombok.AllArgsConstructor;
import lombok.Getter;

/** 引擎工具标识。能力工具负责 Schema 与执行，本枚举统一管理提示词挂载与协议查找。 */
@Getter
@AllArgsConstructor
public enum AgentTool {
  /** 读取知识文档。 */
  READ_DOC(AgentToolNames.READ_DOC, "读取知识文档"),
  /** 一步新建知识文档。 */
  WRITE_DOC(AgentToolNames.WRITE_DOC, "新建知识文档", AgentPrompt.DOCUMENT_WRITING),
  /** 局部编辑知识文档。 */
  EDIT_DOC(AgentToolNames.EDIT_DOC, "编辑知识文档"),
  /** 离线渲染图表并自检预览。 */
  RENDER_DIAGRAM(AgentToolNames.RENDER_DIAGRAM, "渲染图表"),
  /** 远端工作区读取。 */
  READ_FILE(AgentToolNames.READ_FILE, "读取沙箱文件"),
  /** 远端工作区写入。 */
  WRITE_FILE(AgentToolNames.WRITE_FILE, "写入沙箱文件"),
  /** 远端工作区局部编辑。 */
  EDIT_FILE(AgentToolNames.EDIT_FILE, "修正沙箱文件"),
  /** 明确授权的远端代码与命令执行。 */
  EXECUTE(AgentToolNames.EXECUTE, "执行沙箱代码"),
  /** 主动推送工作区文件至右侧工作台产物区。 */
  PUBLISH_OUTPUT(AgentToolNames.PUBLISH_OUTPUT, "发布工作区产物", AgentPrompt.SANDBOX),
  /** 统一检索知识、收集与会话引用。 */
  SEARCH(AgentToolNames.SEARCH, "检索知识与引用", AgentPrompt.KNOWLEDGE),
  /** 按短句柄、收集 ID 或文档 ID 分页读取引用材料。 */
  READ_REF(AgentToolNames.READ_REF, "读取引用材料"),
  /** 收集箱统一读写与治理。 */
  CAPTURE(AgentToolNames.CAPTURE, "管理收集箱", null, ToolExposure.deferred("inbox", "收集箱与卡片")),
  /** 文档结构、标签、版本与附件管理。 */
  MANAGE_DOC(
      AgentToolNames.MANAGE_DOC,
      "管理文档",
      null,
      ToolExposure.deferred("documents", "文档目录、标签、双链、版本、附件和回收站")),
  /** 博客文章与公开分享管理。 */
  MANAGE_BLOG(
      AgentToolNames.MANAGE_BLOG, "管理博客与分享", null, ToolExposure.deferred("publishing", "博客和公开分享")),
  /** 工作区状态、偏好与助手元信息管理。 */
  WORKSPACE(
      AgentToolNames.WORKSPACE,
      "管理工作区",
      null,
      ToolExposure.deferred("workspace", "工作区活动、设置、技能、会话和最近引用")),
  /** 公开互联网搜索。 */
  WEB_SEARCH(AgentToolNames.WEB_SEARCH, "搜索互联网", AgentPrompt.WEB_RESEARCH),
  /** 公开网页正文提取。 */
  WEB_FETCH(AgentToolNames.WEB_FETCH, "提取公开网页"),
  /** 向用户发起结构化确认或澄清。 */
  ASK_USER(AgentToolNames.ASK_USER, "向用户确认"),
  /** 按独立任务分工的单层只读子 Agent。 */
  DELEGATE_TASKS(AgentToolNames.DELEGATE_TASKS, "委派并行子任务"),
  /** 管理本会话的定时任务。 */
  MANAGE_SCHEDULE(
      AgentToolNames.MANAGE_SCHEDULE,
      "管理定时任务",
      AgentPrompt.SCHEDULE,
      ToolExposure.deferred("automation", "本会话定时任务和计划")),
  /** 按名称或意图发现当前任务可用工具。 */
  TOOL_SEARCH(AgentToolNames.TOOL_SEARCH, "发现工具"),
  /** 按需加载受信任个人技能及其附带文件。 */
  LOAD_SKILL(AgentToolNames.LOAD_SKILL, "加载可信技能", AgentPrompt.AGENT_SKILLS),
  /** 管理个人长期偏好与情景记忆。 */
  MEMORY(AgentToolNames.MEMORY, "管理个人记忆", null, ToolExposure.deferred("memory", "个人长期记忆与历史任务")),
  /** 执行外部服务只读查询、操作提案或权限申请。 */
  MCP_CALL(AgentToolNames.MCP_CALL, "调用外部服务");

  /** 原有模型工具协议编码，不向 SDK 发送枚举名或序号。 */
  private final String code;

  /** 固定身份的中文含义。 */
  private final String desc;

  /** 按需条件能力向系统提示词贡献精简规则片段。 */
  private final AgentPrompt guidance;

  /** 直接声明的工具共享同一策略。延迟声明的工具自行描述所属能力和用途。 */
  private final ToolExposure exposure;

  AgentTool(String code, String desc) {
    this(code, desc, null, ToolExposure.DIRECT);
  }

  AgentTool(String code, String desc, AgentPrompt guidance) {
    this(code, desc, guidance, ToolExposure.DIRECT);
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
   * 边界查找；未知或空名称由任务 ACL 明确拒绝，绝不回退默认工具。
   *
   * @param code 工具协议编码
   * @return 匹配到的工具枚举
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
