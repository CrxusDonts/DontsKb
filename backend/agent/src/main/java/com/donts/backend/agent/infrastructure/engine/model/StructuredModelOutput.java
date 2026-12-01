package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException.Reason;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.ChatUsage;
import java.util.function.Supplier;
import lombok.Getter;
import lombok.extern.slf4j.Slf4j;

/** 累积一次模型流的结构化调用；只接受完整结束的同一调用。 */
@Slf4j
public final class StructuredModelOutput {
  /** 只由本地工厂派发路径设置，不来自用户输入。 */
  public static final String MODEL_API_STYLE = "dontskb.model.api_style";

  /** AgentScope 2.0.5 ResponsesHelper 投影的提供方 incomplete_details.reason。 */
  private static final String RESPONSES_INCOMPLETE_REASON = "openai.response.incomplete_reason";

  /** 该步骤唯一可接受的结果名称。 */
  private final String name;

  /** 调用方的公开失败语义。 */
  private final Supplier<? extends RuntimeException> invalid;

  /** 首轮直接模型的协议；工作流使用请求级可信标记。 */
  private final boolean gemini;

  public StructuredModelOutput(String name, Supplier<? extends RuntimeException> invalid) {
    this(name, invalid, false);
  }

  public StructuredModelOutput(
      String name, Supplier<? extends RuntimeException> invalid, boolean gemini) {
    this.name = name;
    this.invalid = invalid;
    this.gemini = gemini;
  }

  /** 最后一次提供方用量回报。 */
  @Getter private ChatUsage usage;

  /** 已收到的参数片段。 */
  private final StringBuilder arguments = new StringBuilder();

  /** 首个结果身份。 */
  private String callId;

  /** 提供方最终响应状态。 */
  private String status;

  /** 最终响应的可信模型协议标记。 */
  private boolean terminalGemini;

  public static ChatResponse geminiResponse(ChatResponse response) {
    return geminiResponse(response, false);
  }

  static ChatResponse geminiResponse(ChatResponse response, boolean toolOutput) {
    String finish = response.getFinishReason();
    Reason failure = geminiFailure(finish);
    if (failure != null) {
      throw new IncompleteModelOutputException(failure, toolOutput);
    }
    java.util.Map<String, Object> metadata =
        response.getMetadata() == null
            ? new java.util.HashMap<>()
            : new java.util.HashMap<>(response.getMetadata());
    metadata.put(MODEL_API_STYLE, "gemini");
    return new ChatResponse(
        response.getId(), response.getContent(), response.getUsage(), metadata, finish);
  }

  /** STOP 和无结束码的中间包都没有终止错误，未知结束码一律拒绝派发。 */
  static Reason geminiFailure(String finish) {
    return switch (finish) {
      case null -> null;
      case "STOP" -> null;
      case "MAX_TOKENS" -> Reason.MAX_TOKENS;
      case "MALFORMED_FUNCTION_CALL" -> Reason.MALFORMED_FUNCTION_CALL;
      case "UNEXPECTED_TOOL_CALL" -> Reason.UNEXPECTED_TOOL_CALL;
      case "SAFETY",
          "RECITATION",
          "BLOCKLIST",
          "PROHIBITED_CONTENT",
          "SPII",
          "IMAGE_SAFETY",
          "IMAGE_PROHIBITED_CONTENT",
          "IMAGE_RECITATION" ->
          Reason.CONTENT_FILTERED;
      default -> Reason.PROVIDER_INCOMPLETE;
    };
  }

  static String responsesIncompleteReason(ChatResponse response) {
    if (response.getMetadata() == null) {
      return null;
    }
    return response.getMetadata().get(RESPONSES_INCOMPLETE_REASON) instanceof String reason
        ? reason
        : null;
  }

  static void validateResponsesFinish(ChatResponse response, boolean toolOutput) {
    String finish = response.getFinishReason();
    if (finish == null || "completed".equals(finish)) {
      return;
    }
    String details = responsesIncompleteReason(response);
    if ("incomplete".equals(finish) && "max_output_tokens".equals(details)) {
      throw new IncompleteModelOutputException(Reason.MAX_TOKENS, toolOutput);
    }
    if ("incomplete".equals(finish) && "content_filter".equals(details)) {
      throw new IncompleteModelOutputException(Reason.CONTENT_FILTERED);
    }
    throw new IncompleteModelOutputException(Reason.PROVIDER_INCOMPLETE);
  }

  public void accept(ChatResponse response) {
    if (response.getUsage() != null) {
      usage = response.getUsage();
    }
    for (ContentBlock block : response.getContent()) {
      if (block instanceof ToolUseBlock call) {
        if (!name.equals(call.getName())
            || call.getId() == null
            || call.getId().isBlank()
            || (callId != null && !callId.equals(call.getId()))
            || call.hasMalformedArguments()) {
          throw invalid.get();
        }
        callId = call.getId();
        if (call.getContent() != null) {
          arguments.append(call.getContent());
        } else if (!call.getInput().isEmpty()) {
          arguments.append(JsonUtils.toJson(call.getInput()));
        }
        if (arguments.length() > 1024 * 1024) {
          throw invalid.get();
        }
      }
    }
    if (response.getFinishReason() != null) {
      status = response.getFinishReason();
      terminalGemini =
          gemini
              || (response.getMetadata() != null
                  && "gemini".equals(response.getMetadata().get(MODEL_API_STYLE)));
    }
  }

  public <T> T value(Class<T> type) {
    boolean completed = terminalGemini ? "STOP".equals(status) : "completed".equals(status);
    if (!completed || callId == null || arguments.isEmpty()) {
      log.warn(
          "结构化模型回合未完整结束：tool={}, completed={}, hasCall={}, argsLength={}",
          name,
          completed,
          callId != null,
          arguments.length());
      throw invalid.get();
    }
    try {
      T value = JsonUtils.fromJson(arguments.toString(), type);
      if (value != null) {
        return value;
      }
    } catch (RuntimeException invalidShape) {
      log.warn("结构化模型回合参数不符合契约：tool={}, error={}", name, invalidShape.getClass().getSimpleName());
    }
    throw invalid.get();
  }
}
