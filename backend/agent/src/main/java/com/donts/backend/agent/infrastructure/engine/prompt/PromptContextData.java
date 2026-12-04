package com.donts.backend.agent.infrastructure.engine.prompt;

import com.donts.backend.common.json.JsonUtils;
import java.util.Map;
import java.util.Objects;

/** 为背景对象和字符串统一编码来源标记；用户内容只作为 JSON 数据，不解释为模板。 */
public final class PromptContextData {
  private PromptContextData() {}

  public static String render(AgentPrompt prompt, Object data) {
    String kind =
        switch (prompt) {
          case EDIT_CHECKPOINT -> "edit_checkpoint";
          case PREVIOUS_OUTPUT -> "previous_output";
          case MATERIAL_CONTEXT -> "materials";
          case EXECUTION_INPUTS -> "inputs";
          case PINNED_SKILLS -> "pinned_skills";
          case REQUESTED_OUTPUTS -> "requested_outputs";
          case WORKING_SET -> "working_set";
          case HISTORY_RECAP -> "history_recap";
          case HISTORY_COMPACTION -> "history_compaction";
          case PERSONAL_MEMORY -> "memory";
          default -> throw new IllegalArgumentException("Not a context template: " + prompt);
        };
    Map<String, Object> envelope =
        Map.of("contextKind", kind, "data", Objects.requireNonNull(data, "context data"));
    String encoded = JsonUtils.toJson(envelope);
    return prompt.render(Map.of(kind, encoded));
  }
}
