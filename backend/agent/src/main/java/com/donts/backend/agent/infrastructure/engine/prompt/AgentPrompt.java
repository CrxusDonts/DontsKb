package com.donts.backend.agent.infrastructure.engine.prompt;

import java.util.Map;
import java.util.Set;
import lombok.Getter;

/** 固定产品提示词目录与具名参数；正文在同版本 Markdown 资源中维护。 */
@Getter
public enum AgentPrompt {
  /** personal-agent-v2.md。 */
  PERSONAL_AGENT_V2("personal-agent-v2.md"),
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
  /** 按实际目录装配的跨工具指导。 */
  KNOWLEDGE("capabilities/knowledge.md"),
  /** capabilities/document.md。 */
  DOCUMENT("capabilities/document.md"),
  /** 按需查询的聊天与文档富文本格式。 */
  RICH_BLOCK_FORMATS("reference/rich-blocks.md"),
  /** capabilities/document-artifact.md。 */
  DOCUMENT_ARTIFACT("capabilities/document-artifact.md"),
  /** 会话定时任务与日期解释。 */
  SCHEDULE("capabilities/schedule.md", "device_zone"),
  /** 父 Agent 何时以及如何并行委派子任务。 */
  DELEGATE_TASKS("capabilities/delegate-tasks.md"),
  /** capabilities/delegated-task.md。 */
  DELEGATED_TASK("capabilities/delegated-task.md"),
  /** capabilities/tavily.md。 */
  TAVILY("capabilities/tavily.md"),
  /** 独立文件的生成、检查与交付。 */
  SANDBOX("sandbox.md"),
  /** capabilities/agent-skills.md。 */
  AGENT_SKILLS("capabilities/agent-skills.md"),
  /** capabilities/memory.md。 */
  LAYERED_MEMORY("capabilities/memory.md"),
  /** capabilities/approval-bypass.md。 */
  APPROVAL_BYPASS("capabilities/approval-bypass.md"),
  /** completion/settlement-feedback.md。 */
  SETTLEMENT_FEEDBACK("completion/settlement-feedback.md"),
  /** 工具参数输出达到上限后的单次改策指令。 */
  TRUNCATED_TOOL_RECOVERY("completion/truncated-tool-recovery.md"),
  /** 尚未形成完整工具调用或答复时，从已确认边界推进一个步骤。 */
  TRUNCATED_STEP_RECOVERY("completion/truncated-step-recovery.md"),
  /** 恢复时修改已读取的沙箱文件。 */
  TRUNCATED_FILE_EDIT_RECOVERY("completion/truncated-file-edit-recovery.md"),
  /** 恢复时复用已读取的受控作品源码。 */
  TRUNCATED_ARTIFACT_EDIT_RECOVERY("completion/truncated-artifact-edit-recovery.md"),
  /** completion/response-language.md。 */
  RESPONSE_LANGUAGE("completion/response-language.md"),
  /** 任务内 L2 自动上下文压缩提示词。 */
  CONTEXT_COMPACTION("completion/context-compaction.md"),
  /** 手动会话级上下文压缩提示词。 */
  CONVERSATION_COMPACTION("completion/conversation-compaction.md"),
  /** context/previous-output.md。 */
  PREVIOUS_OUTPUT("context/previous-output.md", "previous_output"),
  /** 正式编辑回执和可接续的候选引用。 */
  EDIT_CHECKPOINT("context/edit-checkpoint.md", "edit_checkpoint"),
  /** context/materials.md。 */
  MATERIAL_CONTEXT("context/materials.md", "materials"),
  /** context/execution-inputs.md。 */
  EXECUTION_INPUTS("context/execution-inputs.md", "inputs"),
  /** context/pinned-skills.md。 */
  PINNED_SKILLS("context/pinned-skills.md", "pinned_skills"),
  /** context/requested-outputs.md。 */
  REQUESTED_OUTPUTS("context/requested-outputs.md", "requested_outputs"),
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

  public String text() {
    return render(Map.of());
  }

  public String render(Map<String, String> values) {
    return AgentPrompts.bundled().render(this, values);
  }
}
