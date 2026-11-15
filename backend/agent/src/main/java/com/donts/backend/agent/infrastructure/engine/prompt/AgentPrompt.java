package com.donts.backend.agent.infrastructure.engine.prompt;

import java.util.Map;
import java.util.Set;
import lombok.Getter;

/** 固定产品提示词目录与具名参数；正文在同版本 Markdown 资源中维护。 */
@Getter
public enum AgentPrompt {
  /** answer.md。 */
  ANSWER("answer.md"),
  /** personal-agent-v2.md。 */
  PERSONAL_AGENT_V2("personal-agent-v2.md"),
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
  /** capabilities/connection-read.md。 */
  CONNECTION_READ("capabilities/connection-read.md"),
  /** capabilities/connection-write.md。 */
  CONNECTION_WRITE("capabilities/connection-write.md"),
  /** capabilities/tavily.md。 */
  TAVILY("capabilities/tavily.md"),
  /** capabilities/sandbox-skills.md。 */
  SANDBOX_SKILLS("capabilities/sandbox-skills.md"),
  /** capabilities/result-recovery.md。 */
  RESULT_RECOVERY("capabilities/result-recovery.md"),
  /** completion/settlement-feedback.md。 */
  SETTLEMENT_FEEDBACK("completion/settlement-feedback.md"),
  /** completion/response-language.md。 */
  RESPONSE_LANGUAGE("completion/response-language.md"),
  /** sandbox.md。 */
  SANDBOX("sandbox.md"),
  /** research.md。 */
  RESEARCH("research.md"),
  /** document-edit.md。 */
  DOCUMENT_EDIT("document-edit.md"),
  /** capture.md。 */
  CAPTURE("capture.md"),
  /** mcp-action.md。 */
  MCP_ACTION("mcp-action.md"),
  /** completion/review.md。 */
  COMPLETION_REVIEW("completion/review.md", "scope", "criteria"),
  /** completion/scope-edit.md。 */
  COMPLETION_SCOPE_EDIT("completion/scope-edit.md"),
  /** completion/scope-capture.md。 */
  COMPLETION_SCOPE_CAPTURE("completion/scope-capture.md"),
  /** completion/scope-action.md。 */
  COMPLETION_SCOPE_ACTION("completion/scope-action.md"),
  /** completion/scope-research.md。 */
  COMPLETION_SCOPE_RESEARCH("completion/scope-research.md"),
  /** completion/write-criteria.md。 */
  COMPLETION_WRITE_CRITERIA("completion/write-criteria.md"),
  /** completion/research-criteria.md。 */
  COMPLETION_RESEARCH_CRITERIA("completion/research-criteria.md"),
  /** code-artifact-correction.md。 */
  CODE_ARTIFACT_CORRECTION("code-artifact-correction.md"),
  /** completion/correction.md。 */
  COMPLETION_CORRECTION("completion/correction.md", "check"),
  /** context/previous-output.md。 */
  PREVIOUS_OUTPUT("context/previous-output.md", "previous_output"),
  /** context/materials.md。 */
  MATERIAL_CONTEXT("context/materials.md", "materials"),
  /** context/execution-inputs.md。 */
  EXECUTION_INPUTS("context/execution-inputs.md", "inputs"),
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
