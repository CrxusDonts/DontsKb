package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.ChatUsage;
import java.util.function.Supplier;
import lombok.Getter;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

/** 累积一次 Responses 流的结构化调用；只接受完整结束的同一调用。 */
@Slf4j
@RequiredArgsConstructor
public final class StructuredModelOutput {
  /** 该步骤唯一可接受的结果名称。 */
  private final String name;

  /** 调用方的公开失败语义。 */
  private final Supplier<? extends RuntimeException> invalid;

  /** 最后一次提供方用量回报。 */
  @Getter private ChatUsage usage;

  /** 已收到的参数片段。 */
  private final StringBuilder arguments = new StringBuilder();

  /** 首个结果身份。 */
  private String callId;

  /** 提供方最终响应状态。 */
  private String status;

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
    }
  }

  public <T> T value(Class<T> type) {
    if (!"completed".equals(status) || callId == null || arguments.isEmpty()) {
      log.warn(
          "结构化模型回合未完整结束：tool={}, completed={}, hasCall={}, argsLength={}",
          name,
          "completed".equals(status),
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
