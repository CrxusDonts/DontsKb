package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.domain.task.model.AgentToolNames;
import io.agentscope.core.agent.Agent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.middleware.MiddlewareBase;
import io.agentscope.core.middleware.ReasoningInput;
import io.agentscope.core.model.ToolSchema;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.Function;
import reactor.core.publisher.Flux;

/** 将任务已有工具投影为顺序稳定的模型输入，不修改框架注册表或工具参数。 */
final class ModelToolCatalog implements MiddlewareBase {
  /** 在上下文压缩估算前只保留本轮可见的工具。 */
  @Override
  public int order() {
    return 4000;
  }

  @Override
  public Flux<AgentEvent> onReasoning(
      Agent agent,
      RuntimeContext context,
      ReasoningInput input,
      Function<ReasoningInput, Flux<AgentEvent>> next) {
    return next.apply(visible(input));
  }

  /** 仅识别工具成功回执中的内部元数据。断点恢复可重放，压缩丢弃回执后可重新加载。 */
  static ReasoningInput visible(ReasoningInput input) {
    if (input.tools() == null || input.tools().isEmpty()) {
      return input;
    }
    Set<String> hidden = new HashSet<>();
    for (ToolSchema tool : input.tools()) {
      AgentTool.find(tool.getName())
          .filter(t -> t.getExposure().deferred())
          .ifPresent(t -> hidden.add(t.getCode()));
    }
    if (hidden.isEmpty()) {
      return input;
    }
    for (Msg message : input.messages()) {
      if (message.getRole() != MsgRole.TOOL) {
        continue;
      }
      for (ToolResultBlock receipt : message.getContentBlocks(ToolResultBlock.class)) {
        if (AgentToolNames.TOOL_SEARCH.equals(receipt.getName())
            && receipt.getState() == ToolResultState.SUCCESS) {
          if (receipt.getMetadata().get(ToolSearch.LOADED) instanceof List<?> names) {
            hidden.removeAll(names);
          }
        }
      }
    }
    List<ToolSchema> tools =
        input.tools().stream().filter(tool -> !hidden.contains(tool.getName())).toList();
    return new ReasoningInput(input.messages(), tools, input.options());
  }

  static List<ToolSchema> schemas(List<ToolSchema> tools) {
    if (tools == null || tools.isEmpty()) {
      return tools;
    }
    return tools.stream()
        .sorted(Comparator.comparing(ToolSchema::getName))
        .map(ModelToolCatalog::ordered)
        .toList();
  }

  private static ToolSchema ordered(ToolSchema tool) {
    return ToolSchema.builder()
        .name(tool.getName())
        .description(tool.getDescription())
        .strict(tool.getStrict())
        .parameters(orderedFields(tool.getParameters()))
        .outputSchema(tool.getOutputSchema() == null ? null : orderedFields(tool.getOutputSchema()))
        .build();
  }

  private static Map<String, Object> orderedFields(Map<?, ?> fields) {
    Map<String, Object> sorted = new TreeMap<>();
    fields.forEach((key, value) -> sorted.put((String) key, orderedValue(value)));
    return sorted;
  }

  private static Object orderedValue(Object value) {
    // 数组保留作者声明的顺序，尤其是 anyOf、enum 与 required。
    return switch (value) {
      case Map<?, ?> fields -> orderedFields(fields);
      case List<?> items -> items.stream().map(ModelToolCatalog::orderedValue).toList();
      case null, default -> value;
    };
  }
}
