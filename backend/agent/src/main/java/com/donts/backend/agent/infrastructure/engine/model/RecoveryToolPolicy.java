package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException.Reason;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import io.agentscope.core.agent.accumulator.ToolCallsAccumulator;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.ToolChoice;
import io.agentscope.core.model.ToolSchema;
import java.util.List;
import java.util.Map;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

/**
 * 对已确认检查点的下一次恢复请求声明并验证临时工具范围。
 *
 * @param preferredTool 已绑定目标时使用的局部编辑工具
 * @param target 已绑定的源码材料 ID 或工作区路径
 * @param kind 作品回执标明的可编辑类型
 */
public record RecoveryToolPolicy(String preferredTool, String target, String kind) {
  public List<ToolSchema> schemas(List<ToolSchema> original) {
    List<ToolSchema> available = original == null ? List.of() : original;
    List<ToolSchema> local = available.stream().filter(this::isPreferred).toList();
    if (target != null) {
      if (local.size() != 1) {
        throw new IncompleteModelOutputException(Reason.UNEXPECTED_TOOL_CALL);
      }
      return local;
    }
    if (local.isEmpty()) {
      return available;
    }
    return available.stream()
        .filter(tool -> !AgentToolNames.WRITE_FILE.equals(tool.getName()))
        .toList();
  }

  private boolean isPreferred(ToolSchema schema) {
    if (!schema.getName().equals(preferredTool)) {
      return false;
    }
    return !AgentToolNames.PREPARE_DOCUMENT_ARTIFACT.equals(preferredTool)
        || (schema.getParameters() != null
            && schema.getParameters().get("properties") instanceof Map<?, ?> properties
            && properties.containsKey("edits"));
  }

  public ToolChoice toolChoice(List<ToolSchema> schemas) {
    return bound(schemas) ? new ToolChoice.Specific(preferredTool) : new ToolChoice.Auto();
  }

  private boolean bound(List<ToolSchema> schemas) {
    return target != null && schemas.size() == 1 && isPreferred(schemas.getFirst());
  }

  public Flux<ChatResponse> validate(Flux<ChatResponse> provider, List<ToolSchema> schemas) {
    boolean local = bound(schemas);
    ToolCallsAccumulator calls = new ToolCallsAccumulator();
    return provider
        .doOnNext(
            part -> {
              if (part.getContent() != null) {
                for (ContentBlock block : part.getContent()) {
                  if (block instanceof ToolUseBlock call) {
                    calls.add(call);
                  }
                }
              }
            })
        .concatWith(
            Mono.fromRunnable(
                () -> {
                  List<ToolUseBlock> completed = calls.buildAllToolCalls();
                  if (local && completed.isEmpty()) {
                    throw new IncompleteModelOutputException(Reason.UNEXPECTED_TOOL_CALL);
                  }
                  for (ToolUseBlock call : completed) {
                    if (schemas.stream()
                            .noneMatch(schema -> schema.getName().equals(call.getName()))
                        || (local && !targetsBoundSource(call))) {
                      throw new IncompleteModelOutputException(Reason.UNEXPECTED_TOOL_CALL, true);
                    }
                  }
                }));
  }

  private boolean targetsBoundSource(ToolUseBlock call) {
    Map<String, Object> input = call.getInput();
    if (call.hasMalformedArguments() || input == null) {
      return false;
    }
    if (AgentToolNames.PREPARE_DOCUMENT_ARTIFACT.equals(preferredTool)) {
      return target.equals(input.get("sourceMaterialId"))
          && kind.equals(input.get("kind"))
          && input.get("edits") instanceof List<?> edits
          && !edits.isEmpty()
          && !input.containsKey("source")
          && !input.containsKey("sandboxPath");
    }
    return input.get("path") instanceof String path && target.equals(editablePath(path));
  }

  public static String editablePath(String path) {
    if (path == null) {
      return null;
    }
    try {
      String relative = WorkspacePaths.relative(path);
      if (relative.equals("inputs")
          || relative.startsWith("inputs/")
          || relative.equals("skills")
          || relative.startsWith("skills/")) {
        return null;
      }
      return relative;
    } catch (SandboxFailure invalid) {
      return null;
    }
  }
}
