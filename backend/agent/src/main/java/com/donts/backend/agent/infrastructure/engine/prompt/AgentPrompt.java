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
  /** 按实际目录装配的跨工具指导。 */
  KNOWLEDGE("capabilities/knowledge.md"),
  /** capabilities/document.md。 */
  DOCUMENT("capabilities/document.md"),
  /** capabilities/document-artifact.md。 */
  DOCUMENT_ARTIFACT("capabilities/document-artifact.md", "artifact_kinds"),
  /** capabilities/document-artifact-html.md。 */
  DOCUMENT_ARTIFACT_HTML("capabilities/document-artifact-html.md"),
  /** capabilities/document-artifact-visual.md。 */
  DOCUMENT_ARTIFACT_VISUAL("capabilities/document-artifact-visual.md", "graphic_kinds"),
  /** capabilities/capture.md。 */
  CAPTURE_CAPABILITY("capabilities/capture.md"),
  /** 会话定时任务与日期解释。 */
  SCHEDULE("capabilities/schedule.md", "device_zone"),
  /** capabilities/delegation.md。 */
  DELEGATION("capabilities/delegation.md"),
  /** capabilities/delegated-task.md。 */
  DELEGATED_TASK("capabilities/delegated-task.md"),
  /** capabilities/connection-access.md。 */
  CONNECTION_ACCESS("capabilities/connection-access.md"),
  /** capabilities/connection-read.md。 */
  CONNECTION_READ("capabilities/connection-read.md"),
  /** capabilities/connection-write.md。 */
  CONNECTION_WRITE("capabilities/connection-write.md"),
  /** capabilities/tavily.md。 */
  TAVILY("capabilities/tavily.md"),
  /** capabilities/agent-skills.md。 */
  AGENT_SKILLS("capabilities/agent-skills.md"),
  /** capabilities/result-recovery.md。 */
  RESULT_RECOVERY("capabilities/result-recovery.md"),
  /** capabilities/memory.md。 */
  LAYERED_MEMORY("capabilities/memory.md"),
  /** capabilities/user-input.md。 */
  USER_INPUT("capabilities/user-input.md"),
  /** completion/settlement-feedback.md。 */
  SETTLEMENT_FEEDBACK("completion/settlement-feedback.md"),
  /** 工具参数输出达到上限后的单次改策指令。 */
  TRUNCATED_TOOL_RECOVERY("completion/truncated-tool-recovery.md"),
  /** 恢复时修改已读取的沙箱文件。 */
  TRUNCATED_FILE_EDIT_RECOVERY("completion/truncated-file-edit-recovery.md"),
  /** 恢复时复用已读取的受控作品源码。 */
  TRUNCATED_ARTIFACT_EDIT_RECOVERY("completion/truncated-artifact-edit-recovery.md"),
  /** 文字答复输出达到上限后的单次改策指令。 */
  TRUNCATED_ANSWER_RECOVERY("completion/truncated-answer-recovery.md"),
  /** completion/response-language.md。 */
  RESPONSE_LANGUAGE("completion/response-language.md"),
  /** sandbox.md。 */
  SANDBOX("sandbox.md"),
  /** context/previous-output.md。 */
  PREVIOUS_OUTPUT("context/previous-output.md", "previous_output"),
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
