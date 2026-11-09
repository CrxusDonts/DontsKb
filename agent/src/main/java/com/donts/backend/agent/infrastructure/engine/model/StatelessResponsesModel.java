package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import java.util.*;
import lombok.RequiredArgsConstructor;
import reactor.core.publisher.Flux;

/** 把官方 Responses 的工具参数片段与终止状态转换为应用共用模型契约，不改变预算与业务事件。 */
@RequiredArgsConstructor
public class StatelessResponsesModel implements Model {
  /** 实际使用受控客户端的官方 OpenAIResponsesChatModel。 */
  private final Model delegate;

  @Override
  public String getModelName() {
    return delegate.getModelName();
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
                              !e.getKey().equals("store") || !Boolean.FALSE.equals(e.getValue()))) {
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
              return delegate.stream(messages, tools, effective)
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
      } else if (block instanceof ThinkingBlock thinking) {
        // 官方映射器只接受可重放的加密思考；普通摘要不是用户上下文，不能伪造为消息。
        if (thinking.getMetadata() != null
            && thinking.getMetadata().get("openai.reasoning.encrypted_content")
                instanceof String encrypted
            && !encrypted.isBlank()) {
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
        Map<String, Object> input = JsonUtils.fromJson(json, Map.class);
        ToolUseBlock call =
            ToolUseBlock.builder()
                .id(first.getId())
                .name(first.getName())
                .input(input)
                .content(json)
                .build();
        content.add(call);
      }
      finish = fragments.isEmpty() ? "stop" : "tool_calls";
    }
    return ChatResponse.builder()
        .id(response.getId())
        .content(content)
        .usage(response.getUsage())
        .finishReason(finish)
        .build();
  }
}
