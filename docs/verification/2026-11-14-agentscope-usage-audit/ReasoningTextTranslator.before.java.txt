package com.donts.backend.agent.infrastructure.engine.model;

import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.ThinkingBlock;
import io.agentscope.core.model.ChatResponse;
import java.util.ArrayList;
import java.util.List;

/**
 * 官方 Responses 适配器把 reasoning_text 增量只累积进终止事件的元数据，不产生思考文本，
 * 因此思考过程无法流式展示。这里把元数据里的增量还原为普通思考块，供引擎按思考事件推送。
 * 已带文本的思考块原样保留，避免重复。
 */
public final class ReasoningTextTranslator {
  private ReasoningTextTranslator() {}

  public static ChatResponse translate(ChatResponse response) {
    List<ContentBlock> content = new ArrayList<>(response.getContent().size());
    boolean changed = false;
    for (ContentBlock block : response.getContent()) {
      if (block instanceof ThinkingBlock thinking && blank(thinking.getThinking())) {
        Object text =
            thinking.getMetadata() == null
                ? null
                : thinking.getMetadata().get("openai.reasoning.text");
        if (text instanceof String reasoning && !reasoning.isBlank()) {
          content.add(
              ThinkingBlock.builder().thinking(reasoning).metadata(thinking.getMetadata()).build());
          changed = true;
          continue;
        }
      }
      content.add(block);
    }
    return changed
        ? ChatResponse.builder()
            .id(response.getId())
            .content(content)
            .usage(response.getUsage())
            .metadata(response.getMetadata())
            .finishReason(response.getFinishReason())
            .build()
        : response;
  }

  private static boolean blank(String text) {
    return text == null || text.isBlank();
  }
}
