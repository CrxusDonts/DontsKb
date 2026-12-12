package com.donts.backend.agent.infrastructure.engine.prompt;

import java.util.Map;
import java.util.Set;
import lombok.Getter;

/** 固定产品提示词目录与具名参数；正文在同版本 Markdown 资源中维护。 */
@Getter
public enum AgentPrompt {
  /** 通用目标、授权与核验原则，独立于宿主和工具目录。 */
  CORE("core.md"),
  /** 会话中展示已核验结果与已读引用的产品协议。 */
  INTERACTION("interaction.md"),
  /** 在给定材料与检索之间选择阅读路径。 */
  KNOWLEDGE("capabilities/knowledge.md"),
  /** 文档新建和编辑之间的写入边界。 */
  DOCUMENT_WRITING("capabilities/document-writing.md"),
  /** 只读任务的执行边界。 */
  READ_ONLY("capabilities/read-only.md"),
  /** 核对单条用户原话与已有偏好。 */
  PREFERENCE_ANALYSIS("preference-analysis.md"),
  /** 只读生成博客发布资料。 */
  PUBLISHING_METADATA("publishing-metadata.md"),
  /** 收集卡片整理为可审阅的文章。 */
  CAPTURE_ARTICLE_DRAFT("workflow/capture-article-draft.md"),
  /** 专用整图替换流程的图源生成与渲染复核。 */
  ARTICLE_DIAGRAM_DRAFT("workflow/article-diagram-draft.md"),
  /** 根据实际渲染页检查可读性。 */
  ARTICLE_DIAGRAM_REVIEW("workflow/article-diagram-review.md"),
  /** 收集卡片理解及可选公开网页查询。 */
  CAPTURE_ENRICHMENT("capture-enrichment.md"),
  /** 卡片理解启用网页查询时追加的规则。 */
  CAPTURE_ENRICHMENT_WEB("capabilities/capture-enrichment-web.md"),
  /** 仅在公开检索与网页读取工具可用时说明调研方法。 */
  WEB_RESEARCH("capabilities/web-research.md"),
  /** 会话定时任务与时区解释（≤ 150 字）。 */
  SCHEDULE("capabilities/schedule.md", "device_zone"),
  /** 并行只读子 Agent 系统提示词。 */
  DELEGATED_TASK("capabilities/delegated-task.md"),
  /** 沙箱工作区与产物交付条件片段（≤ 150 字）。 */
  SANDBOX("sandbox.md"),
  /** Agent Skills 条件片段（≤ 150 字）。 */
  AGENT_SKILLS("capabilities/agent-skills.md"),
  /** Bypass 免审批模式条件片段（≤ 150 字）。 */
  APPROVAL_BYPASS("capabilities/approval-bypass.md"),
  /** 回复语言约束片段。 */
  RESPONSE_LANGUAGE("completion/response-language.md"),
  /** 任务内 L2 自动上下文压缩提示词。 */
  CONTEXT_COMPACTION("completion/context-compaction.md"),
  /** 手动会话级上下文压缩提示词。 */
  CONVERSATION_COMPACTION("completion/conversation-compaction.md"),
  /** 会话首轮完成后异步生成侧边栏标题提示词。 */
  CONVERSATION_TITLE("conversation-title.md"),
  /** context/previous-output.md。 */
  PREVIOUS_OUTPUT("context/previous-output.md", "previous_output"),
  /** context/materials.md。 */
  MATERIAL_CONTEXT("context/materials.md", "materials"),
  /** context/execution-inputs.md。 */
  EXECUTION_INPUTS("context/execution-inputs.md", "inputs"),
  /** context/pinned-skills.md。 */
  PINNED_SKILLS("context/pinned-skills.md", "pinned_skills"),
  /** 以已验证对象为准的交付清单。 */
  DELIVERY_TARGETS("context/delivery-targets.md", "delivery_targets"),
  /** context/history-recap.md。 */
  HISTORY_RECAP("context/history-recap.md", "history_recap"),
  /** 会话级压缩摘要注入模板。 */
  HISTORY_COMPACTION("context/history-compaction.md", "history_compaction"),
  /** context/working-set.md。 */
  WORKING_SET("context/working-set.md", "working_set"),
  /** context/personal-memory.md。 */
  PERSONAL_MEMORY("context/personal-memory.md", "memory");

  /** 相对 agent-prompts 的稳定资源路径。 */
  private final String path;

  /** 该模板接受的全部参数名。 */
  private final Set<String> parameters;

  AgentPrompt(String path, String... parameters) {
    this.path = path;
    this.parameters = Set.of(parameters);
  }

  /**
   * 渲染无参提示词正文。
   *
   * @return 提示词正文
   */
  public String text() {
    return render(Map.of());
  }

  /**
   * 按具名占位符渲染提示词正文。
   *
   * @param values 占位符参数表
   * @return 渲染后的提示词正文
   */
  public String render(Map<String, String> values) {
    return AgentPrompts.bundled().render(this, values);
  }
}
