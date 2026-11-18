package com.donts.backend.agent.infrastructure.engine.workflow;

import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.ToolChoice;
import io.agentscope.core.model.ToolSchema;
import java.util.List;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** Reads a complete shaped model response without dispatching a model-supplied action. */
@Component
@RequiredArgsConstructor
public class WorkflowModel {
  /** 派发时取用户最新确认的模型。 */
  private final TaskModelSelections selections;

  /** 按固定配置构造模型。 */
  private final AgentModelFactory models;

  /** 限制同时进行的模型请求。 */
  private final AgentModelGate gate;

  public <T> T generate(
      ExecutionLease lease,
      List<Msg> messages,
      ToolSchema schema,
      Class<T> resultType,
      BooleanSupplier active) {
    SelectedTaskModel model = new SelectedTaskModel(selections, models, lease);
    model.setModelGate(gate);
    GenerateOptions options =
        GenerateOptions.builder().toolChoice(new ToolChoice.Specific(schema.getName())).build();
    Output output =
        model.stream(messages, List.of(schema), options)
            .reduce(
                new Output(schema.getName()),
                (result, response) -> {
                  if (!active.getAsBoolean()) {
                    throw new CancellationException();
                  }
                  result.accept(response);
                  return result;
                })
            .block();
    return output.value(resultType);
  }

  static final class Output {
    /** 该步骤唯一可接受的结果名称。 */
    private final String name;

    /** 已收到的参数片段。 */
    private final StringBuilder arguments = new StringBuilder();

    /** 首个结果身份。 */
    private String callId;

    /** 提供方最终响应状态。 */
    private String status;

    Output(String name) {
      this.name = name;
    }

    void accept(ChatResponse response) {
      for (ContentBlock block : response.getContent()) {
        if (block instanceof ToolUseBlock call) {
          if (!name.equals(call.getName())
              || call.getId() == null
              || call.getId().isBlank()
              || (callId != null && !callId.equals(call.getId()))
              || call.hasMalformedArguments()) {
            throw invalid();
          }
          callId = call.getId();
          if (call.getContent() != null) {
            arguments.append(call.getContent());
          } else if (!call.getInput().isEmpty()) {
            arguments.append(JsonUtils.toJson(call.getInput()));
          }
          if (arguments.length() > 1024 * 1024) {
            throw invalid();
          }
        }
      }
      if (response.getFinishReason() != null) {
        status = response.getFinishReason();
      }
    }

    <T> T value(Class<T> type) {
      if (!"completed".equals(status) || callId == null || arguments.isEmpty()) {
        throw invalid();
      }
      try {
        T value = JsonUtils.fromJson(arguments.toString(), type);
        if (value != null) {
          return value;
        }
      } catch (RuntimeException ignored) {
        // Return a stable, private-data-free diagnostic to the workflow.
      }
      throw invalid();
    }

    private static WorkflowBlocked invalid() {
      return new WorkflowBlocked(TaskBlockerCode.MODEL_OUTPUT_INCOMPLETE.getCode());
    }
  }
}
