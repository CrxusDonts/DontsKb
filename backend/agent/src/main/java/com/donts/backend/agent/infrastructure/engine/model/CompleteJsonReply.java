package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import java.util.Objects;

/** 无工具、纯 JSON 的单次模型响应；只有正常终止后才解析，不使用思考块或残缺文本。 */
public final class CompleteJsonReply {
  /** 限制累积的返回文本，防止异常提供方无限返回数据。 */
  private static final int MAX_CHARS = 16_384;

  /** 回复中用户可见的文本增量。 */
  private final StringBuilder text = new StringBuilder();

  /** 收到 Gemini 或 Responses 的完整终止标记。 */
  private boolean completed;

  public CompleteJsonReply append(ChatResponse response) {
    String finish = response.getFinishReason();
    if (completed && (finish != null || !response.getContent().isEmpty())) {
      throw new IllegalStateException("Unexpected data after complete JSON model reply");
    }
    if (finish != null) {
      if (!"completed".equals(finish) && !"STOP".equals(finish)) {
        throw new IllegalStateException("Incomplete JSON model reply");
      }
      completed = true;
    }
    for (ContentBlock block : response.getContent()) {
      if (block instanceof ToolUseBlock) {
        throw new IllegalStateException("Unexpected tool in JSON model reply");
      }
      if (block instanceof TextBlock delta) {
        String chunk = delta.getText();
        if (chunk.length() > MAX_CHARS - text.length()) {
          throw new IllegalStateException("JSON model reply exceeded the limit");
        }
        text.append(chunk);
      }
    }
    return this;
  }

  public <T> T value(Class<T> type) {
    if (!completed || text.isEmpty()) {
      throw new IllegalStateException("Missing complete JSON model reply");
    }
    return Objects.requireNonNull(JsonUtils.fromJson(text.toString(), type));
  }
}
