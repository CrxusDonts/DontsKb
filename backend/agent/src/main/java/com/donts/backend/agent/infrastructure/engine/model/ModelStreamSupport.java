package com.donts.backend.agent.infrastructure.engine.model;

import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.ThinkingBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import java.util.ArrayList;
import java.util.List;
import org.springframework.util.CollectionUtils;
import reactor.core.publisher.Flux;

/** 模型流适配共享辅助：Gemini 响应包装与 OpenAI 私有加密推理块过滤。 */
public final class ModelStreamSupport {
  /** OpenAI Responses API 加密推理元数据键名。 */
  public static final String MD_REASONING_ENCRYPTED_CONTENT = "openai.reasoning.encrypted_content";

  private ModelStreamSupport() {}

  /** 包装 Gemini 模型流，将结构化 JSON 块或完成态统一规范化。 */
  public static Model wrapGeminiCompletion(Model delegate) {
    return new Model() {
      @Override
      public Flux<ChatResponse> stream(
          List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
        return delegate.stream(messages, tools, options).map(StructuredModelOutput::geminiResponse);
      }

      @Override
      public String getModelName() {
        return delegate.getModelName();
      }

      @Override
      public boolean supportsNativeStructuredOutput() {
        return delegate.supportsNativeStructuredOutput();
      }

      @Override
      public boolean supportsNativeStructuredOutputWithTools() {
        return delegate.supportsNativeStructuredOutputWithTools();
      }

      @Override
      public int getContextWindowSize() {
        return delegate.getContextWindowSize();
      }

      @Override
      public boolean supportsToolChoiceSpecific() {
        return delegate.supportsToolChoiceSpecific();
      }
    };
  }

  /** 判断思考块是否携带可安全回放的加密推理签名。 */
  public static boolean isReplayableThinking(ThinkingBlock block) {
    return block != null
        && block.getMetadata() != null
        && block.getMetadata().get(MD_REASONING_ENCRYPTED_CONTENT) instanceof String encrypted
        && !encrypted.isBlank();
  }

  /** 剥离不可回放的思考块，避免跨请求/跨模型触发提供商校验错误。 */
  public static List<Msg> stripUnreplayableThinking(List<Msg> messages) {
    if (CollectionUtils.isEmpty(messages)) {
      return List.of();
    }
    List<Msg> filteredMessages = new ArrayList<>(messages.size());
    for (Msg message : messages) {
      if (message == null || message.getContent() == null) {
        continue;
      }
      List<ContentBlock> kept = new ArrayList<>(message.getContent().size());
      boolean changed = false;
      for (ContentBlock block : message.getContent()) {
        if (block instanceof ThinkingBlock thinking && !isReplayableThinking(thinking)) {
          changed = true;
          continue;
        }
        kept.add(block);
      }
      if (!kept.isEmpty()) {
        filteredMessages.add(changed ? message.withContent(kept) : message);
      }
    }
    return filteredMessages;
  }
}
