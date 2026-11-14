package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import java.util.*;
import lombok.RequiredArgsConstructor;
import reactor.core.publisher.Flux;

/**
 * 把官方 Responses 的工具参数片段与终止状态转换为应用共用模型契约，不改变预算与业务事件。
 */
@RequiredArgsConstructor
public class StatelessResponsesModel implements Model {
  /**
   * 实际使用受控客户端的官方 OpenAIResponsesChatModel。
   */
  private final Model delegate;

  private static boolean blank(String text) {
    return text == null || text.isBlank();
  }

  @Override
  public String getModelName() {
    return delegate.getModelName();
  }

  @Override
  public int getContextWindowSize() {
    return delegate.getContextWindowSize();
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
  public Flux<ChatResponse> stream(
      List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
    return Flux.defer(
            () -> {
              // 禁止逐请求覆盖存储、连接上下文或注入托管工具；业务工具只由 ToolSchema 提供。
              if (options != null
                  && options.getAdditionalBodyParams() != null
                  && options.getAdditionalBodyParams().entrySet().stream()
                      .anyMatch(
                          e ->
                              !(e.getKey().equals("store") && Boolean.FALSE.equals(e.getValue()))
                                  && !(e.getKey().equals("reasoning.summary")
                                      && Set.of("auto", "concise", "detailed")
                                          .contains(e.getValue())))) {
                return Flux.error(
                    new IllegalArgumentException(
                        "Responses requires stateless function-only requests"));
              }
              GenerateOptions policy =
                  GenerateOptions.builder().stream(true)
                      .additionalBodyParams(Map.of("store", false))
                      .build();
              GenerateOptions effective = GenerateOptions.mergeOptions(policy, options);
              Map<String, List<ToolUseBlock>> fragments = new LinkedHashMap<>();
              // 官方映射器拒绝没有加密内容的思考块，重放前必须去掉不可重放的思考。
              return delegate.stream(replayable(messages), tools, effective)
                  .map(response -> normalize(response, fragments));
            })
        .onErrorMap(error -> new IllegalStateException("Agent model request failed"));
  }

  private ChatResponse normalize(ChatResponse response, Map<String, List<ToolUseBlock>> fragments) {
    List<ContentBlock> content = new ArrayList<>();
    for (ContentBlock block : response.getContent()) {
      if (block instanceof ToolUseBlock call) {
        if (call.getId() == null
            || call.getId().isBlank()
            || call.getName().equals("__fragment__")) {
          throw new IllegalArgumentException("Invalid Responses tool fragment");
        }
        fragments.computeIfAbsent(call.getId(), ignored -> new ArrayList<>()).add(call);
        // 原生片段立即交给框架累加并产生 ToolCall 事件；参数尚未完整时不会进入 acting。
        content.add(call);
      } else if (block instanceof ThinkingBlock thinking) {
        // 带文本的思考要流式展示；可重放的加密思考原样保留。空白思考块丢弃。
        if (!blank(thinking.getThinking()) || replayable(thinking)) {
          content.add(block);
        }
      } else {
        content.add(block);
      }
    }
    String finish = response.getFinishReason();
    if ("completed".equals(finish)) {
      for (List<ToolUseBlock> parts : fragments.values()) {
        ToolUseBlock first = parts.getFirst();
        if (parts.stream().anyMatch(p -> !first.getName().equals(p.getName()))) {
          throw new IllegalArgumentException("Conflicting Responses tool fragments");
        }
        String json = parts.stream().map(ToolUseBlock::getContent).reduce("", String::concat);
        // 框架累加器会为损坏参数回退到空对象；这里仍严格校验原始 JSON，禁止误派发。
        if (JsonUtils.fromJson(json, Map.class) == null) {
          throw new IllegalArgumentException("Responses tool arguments must be an object");
        }
      }
      finish = fragments.isEmpty() ? "stop" : "tool_calls";
    }
    return ChatResponse.builder()
        .id(response.getId())
        .content(content)
        .usage(response.getUsage())
        .metadata(response.getMetadata())
        .finishReason(finish)
        .build();
  }

  /**
   * 官方映射器遇到没有加密内容的思考块会抛错，重放前去掉这类块，其余内容原样保留。
   */
  private List<Msg> replayable(List<Msg> messages) {
    return messages.stream().map(this::replayable).toList();
  }

  private Msg replayable(Msg message) {
    if (message.getContent().stream()
        .noneMatch(b -> b instanceof ThinkingBlock t && !replayable(t))) {
      return message;
    }
    List<ContentBlock> kept =
        message.getContent().stream()
            .filter(b -> !(b instanceof ThinkingBlock t) || replayable(t))
            .toList();
    return message.withContent(kept);
  }

  private boolean replayable(ThinkingBlock thinking) {
    return thinking.getMetadata() != null
        && thinking.getMetadata().get("openai.reasoning.encrypted_content")
            instanceof String encrypted
        && !encrypted.isBlank();
  }
}
